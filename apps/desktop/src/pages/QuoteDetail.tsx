import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  calculateDocumentTotals,
  collectRecipientEmails,
  formatCentsAsAud,
  renderTemplate,
  type Agency,
  type ApprovalStatus,
  type Client,
  type ClientContact,
  type ClientSite,
  type EmailAttachment,
  type FinePrintTemplate,
  type LineItemFormInput,
  headlineOption,
  orderForSave,
  type QuoteOption,
  type QuoteOptionInput,
  type PlaceholderContext,
  type Quote,
  type QuoteStatus,
  type QuoteLostReason,
  QUOTE_LOST_REASONS,
  QUOTE_LOST_REASON_LABELS,
  type ReferralPartner,
  type Tenant,
} from "@jmssaas/shared";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth-context";
import { getErrorMessage } from "../lib/errors";
import { queueAndSendEmail } from "../lib/send-email";
import { startChannelConversation } from "../lib/channels";
import { blobToDataUrl, buildQuotePdfBytes, downloadBlob } from "../lib/quote-invoice-pdf-bytes";
import { QuoteOptionsEditor } from "../components/QuoteOptionsEditor";
import { ThemedModal } from "../components/theme/ThemedModal";
import { ThemedButton } from "../components/theme/ThemedButton";
import { PaymentsPanel, QuoteDepositControl } from "../components/PaymentsPanel";
import { EmailComposeModal } from "../components/EmailComposeModal";
import { QuoteProfitBoard } from "../components/QuoteProfitBoard";
import { SendSmsModal, type PhoneOption } from "../components/channels/SendSmsModal";
import { RealEstateAssignmentModal } from "../components/RealEstateAssignmentModal";
import { WorkOrderNumberModal } from "../components/WorkOrderNumberModal";
import { ReferralPartnerModal, referralPartnerLabel } from "../components/ReferralPartnerModal";
import { PurchaseOrderNumberModal } from "../components/PurchaseOrderNumberModal";

// Deliberately plain, hardcoded text (not looked up from communication_
// templates - see openSendSms's own comment) - just a sensible default the
// admin can edit freely in SendSmsModal before sending, same token set as
// the email flow's own renderContext below (packages/shared/src/
// placeholders.ts's renderTemplate).
const QUOTE_SMS_TEMPLATE =
  "Hi {client_first_name}, here's your quote from {company_name}: {quote_approval_link}. Reply if you have any questions.";

function formatSiteAddress(site: Pick<ClientSite, "address_line1" | "address_line2" | "suburb" | "state" | "postcode">): string {
  return [site.address_line1, site.address_line2, [site.suburb, site.state, site.postcode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
}

const STATUSES: QuoteStatus[] = ["draft", "sent", "accepted", "declined", "expired"];
const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Expired",
};
const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  sent: "Link sent - awaiting response",
  viewed: "Viewed by client - awaiting response",
  accepted: "Accepted by client",
  declined: "Declined by client",
};

type QuoteJobCard = {
  id: string;
  title: string;
  is_real_estate_job: boolean;
  agency_id: string | null;
  property_manager_id: string | null;
  property_id: string | null;
  work_order_number: string | null;
  nte_limit_cents: number | null;
};
type QuoteRow = Quote & { clients: Client | null; job_cards: QuoteJobCard | null };

// crew/materials live in their own child tables (line_item_rework_schema
// migration), embedded here via PostgREST's nested-resource select rather
// than a separate fetch (unlike Job Costing/Analytics, which cost many
// line items across many quotes/invoices at once and group by id - a
// single quote's own line items are cheap enough to embed directly). The
// embedded keys come back named after the child table, so they're
// remapped to crew/materials below to match what LineItemEditor expects.
type QuoteLineItemRow = LineItemFormInput & {
  quote_line_item_crew?: LineItemFormInput["crew"];
  quote_line_item_materials?: LineItemFormInput["materials"];
};

async function fetchQuote(id: string): Promise<{ quote: QuoteRow; items: LineItemFormInput[]; options: QuoteOption[] }> {
  const [{ data: quote, error: quoteError }, { data: items, error: itemsError }, { data: options, error: optionsError }] = await Promise.all([
    supabase
      .from("quotes")
      .select(
        "*, clients(*), job_cards!quotes_job_card_id_fkey(id, title, is_real_estate_job, agency_id, property_manager_id, property_id, work_order_number, nte_limit_cents)"
      )
      .eq("id", id)
      .single(),
    supabase
      .from("quote_line_items")
      .select("*, quote_line_item_crew(*), quote_line_item_materials(*)")
      .eq("quote_id", id)
      .order("sort_order"),
    supabase.from("quote_options").select("*").eq("quote_id", id).order("sort_order"),
  ]);
  if (quoteError) throw quoteError;
  if (itemsError) throw itemsError;
  if (optionsError) throw optionsError;
  const mappedItems = ((items ?? []) as QuoteLineItemRow[]).map(({ quote_line_item_crew, quote_line_item_materials, ...item }) => ({
    ...item,
    crew: quote_line_item_crew ?? [],
    materials: quote_line_item_materials ?? [],
  }));
  return { quote: quote as QuoteRow, items: mappedItems, options: (options ?? []) as QuoteOption[] };
}

function toOptionInputs(options: QuoteOption[]): QuoteOptionInput[] {
  return options.map((o) => ({ id: o.id, name: o.name, description: o.description ?? "", is_recommended: o.is_recommended, sort_order: o.sort_order }));
}

async function fetchTenant(tenantId: string): Promise<Tenant> {
  const { data, error } = await supabase.from("tenants").select("*").eq("id", tenantId).single();
  if (error) throw error;
  return data as Tenant;
}

async function fetchAgency(agencyId: string): Promise<Agency> {
  const { data, error } = await supabase.from("agencies").select("*").eq("id", agencyId).single();
  if (error) throw error;
  return data as Agency;
}

async function fetchClientSites(clientId: string): Promise<ClientSite[]> {
  const { data, error } = await supabase
    .from("client_sites")
    .select("*")
    .eq("client_id", clientId)
    .order("is_primary", { ascending: false })
    .order("label");
  if (error) throw error;
  return data as ClientSite[];
}

async function fetchClientContacts(clientId: string): Promise<ClientContact[]> {
  const { data, error } = await supabase.from("client_contacts").select("*").eq("client_id", clientId);
  if (error) throw error;
  return data as ClientContact[];
}

async function fetchJobNoteBodies(jobCardId: string): Promise<string[]> {
  const { data, error } = await supabase.from("job_notes").select("body").eq("job_card_id", jobCardId);
  if (error) throw error;
  return (data ?? []).map((n) => n.body as string);
}

async function fetchReferralPartner(id: string): Promise<ReferralPartner> {
  const { data, error } = await supabase.from("referral_partners").select("*").eq("id", id).single();
  if (error) throw error;
  return data as ReferralPartner;
}

async function fetchFinePrintTemplates(): Promise<FinePrintTemplate[]> {
  const { data, error } = await supabase.from("fine_print_templates").select("*").order("sort_order").order("name");
  if (error) throw error;
  return data as FinePrintTemplate[];
}

export default function QuoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile, isAdmin } = useAuth();
  const queryClient = useQueryClient();

  const { data, isLoading, error: loadError, refetch } = useQuery({ queryKey: ["quote", id], queryFn: () => fetchQuote(id!), enabled: !!id });
  const { data: tenant } = useQuery({
    queryKey: ["tenant", profile?.tenant_id],
    queryFn: () => fetchTenant(profile!.tenant_id),
    enabled: !!profile,
  });
  const jobCard = data?.quote.job_cards;
  const { data: agency } = useQuery({
    queryKey: ["agency", jobCard?.agency_id],
    queryFn: () => fetchAgency(jobCard!.agency_id!),
    enabled: !!jobCard?.agency_id,
  });
  const { data: clientSites } = useQuery({
    queryKey: ["client-sites", data?.quote.client_id],
    queryFn: () => fetchClientSites(data!.quote.client_id),
    enabled: !!data,
  });
  const { data: clientContacts } = useQuery({
    queryKey: ["client-contacts", data?.quote.client_id],
    queryFn: () => fetchClientContacts(data!.quote.client_id),
    enabled: !!data,
  });
  const { data: jobNoteBodies } = useQuery({
    queryKey: ["job-notes-text", data?.quote.job_card_id],
    queryFn: () => fetchJobNoteBodies(data!.quote.job_card_id!),
    enabled: !!data?.quote.job_card_id,
  });
  const { data: referralPartner } = useQuery({
    queryKey: ["referral-partner", data?.quote.referral_partner_id],
    queryFn: () => fetchReferralPartner(data!.quote.referral_partner_id!),
    enabled: !!data?.quote.referral_partner_id,
  });
  const { data: finePrintTemplates } = useQuery({ queryKey: ["fine-print-templates"], queryFn: fetchFinePrintTemplates });

  const [lineItems, setLineItems] = useState<LineItemFormInput[]>([]);
  const [options, setOptions] = useState<QuoteOptionInput[]>([]);
  const [notes, setNotes] = useState("");
  const [finePrintText, setFinePrintText] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [sendEmailError, setSendEmailError] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<string | null>(null);
  const [convertOpen, setConvertOpen] = useState(false);
  const [dueDate, setDueDate] = useState("");
  const [convertError, setConvertError] = useState<string | null>(null);

  const isLocked = data?.quote.approval_status === "accepted" || data?.quote.approval_status === "declined";

  useEffect(() => {
    if (data) {
      setLineItems(data.items);
      setOptions(toOptionInputs(data.options));
      setNotes(data.quote.notes ?? "");
      setFinePrintText(data.quote.fine_print_text ?? "");
      setExpiryDate(data.quote.expiry_date ?? "");
    }
  }, [data]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["quote", id] });
    queryClient.invalidateQueries({ queryKey: ["quotes"] });
  };

  const changeStatus = useMutation({
    mutationFn: async (status: QuoteStatus) => {
      const { error } = await supabase.from("quotes").update({ status }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  // Why a declined/expired quote was lost, from a fixed list so Analytics
  // can count by reason (Jobs > Win / Lose Rate).
  const setLostReason = useMutation({
    mutationFn: async (reason: QuoteLostReason | null) => {
      const { error } = await supabase.from("quotes").update({ lost_reason_category: reason }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
    },
  });

  // Same atomic RPC apps/mobile uses (replace_quote_line_items) - deletes +
  // reinserts the set and recomputes subtotal/gst/total in one transaction.
  const save = useMutation({
    mutationFn: async () => {
      const { error: updateError } = await supabase
        .from("quotes")
        .update({ notes: notes || null, fine_print_text: finePrintText || null, expiry_date: expiryDate || null })
        .eq("id", id);
      if (updateError) throw updateError;

      const { error: rpcError } = await supabase.rpc("replace_quote_line_items", {
        p_quote_id: id,
        p_items: orderForSave(lineItems, options),
        p_options: options,
      });
      if (rpcError) throw rpcError;
    },
    onSuccess: () => {
      invalidate();
      setSaveError(null);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    },
    onError: (e) => setSaveError(getErrorMessage(e, "Failed to save")),
  });

  // Export PDF and Send by email build the PDF from the saved quote, so any
  // unsaved edits on screen (a changed quantity, say) are saved first.
  // Otherwise the PDF shows the old quantities and prices. Returns the
  // quote as it now stands in the database.
  const saveEditsFirst = async () => {
    if (!data) throw new Error("The quote hasn't loaded yet");
    const unsaved =
      !isLocked &&
      (JSON.stringify(lineItems) !== JSON.stringify(data.items) ||
        JSON.stringify(options) !== JSON.stringify(toOptionInputs(data.options)) ||
        notes !== (data.quote.notes ?? "") ||
        finePrintText !== (data.quote.fine_print_text ?? "") ||
        expiryDate !== (data.quote.expiry_date ?? ""));
    if (!unsaved) return data;
    await save.mutateAsync();
    const fresh = await refetch();
    if (!fresh.data) throw new Error("Saved your changes, but couldn't reload the quote. Try again.");
    return fresh.data;
  };

  // The office recording which option the client went with (accepted by
  // phone/in person). Saves pending edits first so the choice is made
  // against what's on screen.
  const chooseOption = useMutation({
    mutationFn: async (optionId: string | null) => {
      const { error: rpcError } = await supabase.rpc("replace_quote_line_items", {
        p_quote_id: id,
        p_items: orderForSave(lineItems, options),
        p_options: options,
      });
      if (rpcError) throw rpcError;
      const { error } = await supabase.rpc("choose_quote_option", { p_quote_id: id, p_option_id: optionId });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidate();
      setSaveError(null);
    },
    onError: (e) => setSaveError(getErrorMessage(e, "Couldn't record the choice")),
  });

  const convert = useMutation({
    mutationFn: async () => {
      // Persist any pending edits first (see save's own comment) - the
      // convert_quote_to_invoice RPC reads quote_line_items as persisted.
      // Skipped once the quote is locked (accepted/declined): the line
      // items table is already read-only in that state (the Save button
      // above is hidden too, per the same isLocked check) so there's
      // nothing pending to write - re-submitting the exact same rows
      // through replace_quote_line_items would trip
      // quote_line_items_enforce_accepted_lock for no reason. That trigger
      // exists to stop a genuine edit after the client has accepted, not
      // to block converting the quote they accepted into an invoice.
      const { error: updateError } = await supabase
        .from("quotes")
        .update({ notes: notes || null, fine_print_text: finePrintText || null, expiry_date: expiryDate || null })
        .eq("id", id);
      if (updateError) throw updateError;
      if (!isLocked) {
        const { error: rpcError } = await supabase.rpc("replace_quote_line_items", {
        p_quote_id: id,
        p_items: orderForSave(lineItems, options),
        p_options: options,
      });
        if (rpcError) throw rpcError;
      }

      const { data: invoiceId, error } = await supabase.rpc("convert_quote_to_invoice", {
        p_quote_id: id,
        p_due_date: dueDate || null,
      });
      if (error) throw error;
      return invoiceId as string;
    },
    onSuccess: (invoiceId) => {
      setConvertOpen(false);
      navigate(`/invoices/${invoiceId}`);
    },
    onError: (e) => setConvertError(getErrorMessage(e, "Failed to convert to invoice")),
  });

  // Generates the token if one doesn't exist yet (idempotent), copies the
  // link to the clipboard - desktop's equivalent of mobile's native Share
  // sheet handoff. handleSendEmail below is the real "send it" action.
  const generateLink = useMutation({
    mutationFn: async () => {
      const approvalPageUrl = import.meta.env.VITE_APPROVAL_PAGE_URL;
      if (!approvalPageUrl) {
        throw new Error("Approval page URL not configured - set VITE_APPROVAL_PAGE_URL in .env (see docs/SETUP.md)");
      }
      // The client sees the saved quote, so save edits first.
      await saveEditsFirst();
      const { data: token, error } = await supabase.rpc("generate_quote_approval_link", { p_quote_id: id });
      if (error) throw error;
      const url = `${approvalPageUrl}?type=quote&token=${token}`;
      await navigator.clipboard.writeText(url);
      return url;
    },
    onSuccess: () => {
      invalidate();
      setLinkError(null);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 3000);
    },
    onError: (e) => setLinkError(getErrorMessage(e, "Failed to generate approval link")),
  });

  // "Send Quote via Email" now pops the editable EmailComposeModal instead
  // of firing the template straight off - openSendEmail below still looks
  // up the tenant's quote_sent rule/template exactly as before, just to
  // prefill the modal rather than to send immediately. The actual send
  // (handleSendEmail) queues+dispatches via queueAndSendEmail and sets
  // status to 'sent' in the same action (that transition is what starts
  // the reminder ladder), same as the old direct-send mutation did.
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailDefaults, setEmailDefaults] = useState({ subject: "", body: "" });
  const [emailDefaultAttachments, setEmailDefaultAttachments] = useState<EmailAttachment[]>([]);
  const [openingEmail, setOpeningEmail] = useState(false);

  // No longer hard-blocked on the client's own primary email - a real-estate
  // client often has that field blank (agency name as primary contact, no
  // email) with the real address living on a client_contacts row instead, or
  // the sender may just want to type an ad-hoc address on the spot.
  // recipientOptions (below) already merges client email + contact emails +
  // job-note-scraped addresses, and EmailComposeModal's own "To" field is a
  // plain editable input regardless of what's prefilled, so there's nothing
  // left to gate on here.
  const openSendEmail = async () => {
    if (!data || !profile || !tenant || !data.quote.clients) return;
    setOpeningEmail(true);
    setSendEmailError(null);
    try {
      // The email quotes the total and attaches the PDF, so save edits first.
      const current = await saveEditsFirst();
      const { data: rule } = await supabase
        .from("communication_rules")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .eq("trigger_key", "quote_sent")
        .maybeSingle();
      if (!rule || !rule.is_enabled) {
        throw new Error("The 'Quote Delivery' email is turned off in Settings > Automation & Messaging");
      }
      const { data: templates } = await supabase
        .from("communication_templates")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .eq("trigger_key", "quote_sent")
        .eq("is_active", true);
      const template = (templates ?? []).find((t) => rule.channel === "both" || rule.channel === t.type);
      if (!template) throw new Error("No active 'Quote Delivery' email template found");

      // Render tags against this specific client/quote before showing the
      // composer - previously it showed the raw template ({client_full_name},
      // {company_name}, ...) verbatim, which the dispatcher (process-
      // scheduled-comms) always re-renders correctly at actual send time
      // regardless, but left the *editable preview* looking wrong and made
      // it awkward to tell what still needed editing. Same approval-link
      // construction generateLink's own mutation uses, so {quote_accept_link}/
      // {quote_decline_link} in the preview are real, clickable links too.
      const approvalPageUrl = import.meta.env.VITE_APPROVAL_PAGE_URL;
      let approvalLink: string | null = null;
      if (approvalPageUrl) {
        const { data: token } = await supabase.rpc("generate_quote_approval_link", { p_quote_id: id });
        if (token) approvalLink = `${approvalPageUrl}?type=quote&token=${token}`;
      }
      const renderContext = {
        company: {
          name: tenant.name,
          phone: tenant.phone,
          email: tenant.email,
          bank_account_name: tenant.bank_account_name,
          bank_bsb: tenant.bank_bsb,
          bank_account_number: tenant.bank_account_number,
          google_review_link: tenant.google_review_link,
        },
        client: { name: current.quote.clients?.name ?? "", first_name: current.quote.clients?.first_name ?? null, phone: current.quote.clients?.phone ?? null, email: current.quote.clients?.email ?? null },
        quote: {
          quote_number: current.quote.quote_number,
          total_cents: current.quote.total_cents,
          issue_date: current.quote.issue_date,
          expiry_date: current.quote.expiry_date,
          approval_link: approvalLink,
          accept_link: approvalLink ? `${approvalLink}&action=accept` : null,
          decline_link: approvalLink ? `${approvalLink}&action=decline` : null,
        },
      };
      setEmailDefaults({
        subject: template.subject ? renderTemplate(template.subject, renderContext) : "",
        body: renderTemplate(template.body, renderContext),
      });
      // Best-effort - if PDF generation fails for any reason, the email
      // still sends with just the view-online link, same as before this
      // feature existed, rather than blocking the send entirely.
      try {
        const pdfBlob = await buildQuotePdfBytes({ tenant, quote: current.quote, client: data.quote.clients, lineItems: current.items, site: currentSite, options: current.options });
        const pdfDataUrl = await blobToDataUrl(pdfBlob);
        setEmailDefaultAttachments([{ filename: `Quote ${current.quote.quote_number}.pdf`, content: pdfDataUrl }]);
      } catch {
        setEmailDefaultAttachments([]);
      }
      setEmailModalOpen(true);
    } catch (e) {
      setSendEmailError(getErrorMessage(e, "Failed to prepare email"));
    } finally {
      setOpeningEmail(false);
    }
  };

  const handleSendEmail = async (payload: { to: string; cc: string; bcc: string; subject: string; body: string; attachments: EmailAttachment[] }) => {
    if (!profile) throw new Error("Not signed in");
    const wasSent = await queueAndSendEmail({
      tenantId: profile.tenant_id,
      entityType: "quote",
      entityId: id!,
      triggerKey: "quote_sent",
      ...payload,
    });
    const { error } = await supabase.from("quotes").update({ status: "sent" }).eq("id", id);
    if (error) throw error;
    invalidate();
    setSendEmailError(null);
    setSendResult(wasSent ? "The quote email has been sent." : "The quote is marked sent and the email is queued.");
    setTimeout(() => setSendResult(null), 5000);
  };

  const recipientOptions = collectRecipientEmails({
    clientEmail: data?.quote.clients?.email,
    contactEmails: (clientContacts ?? []).map((c) => c.email),
    freeText: jobNoteBodies ?? [],
  });

  // "Send Quote via SMS" - same approval-link generation as openSendEmail
  // above, but there's no communication_rules/communication_templates
  // lookup here: that engine's SMS branch is deliberately disabled (see
  // channel-send-message's own comment), so this always goes through
  // Channels' own working Twilio send path via startChannelConversation.
  // The default body comes from whichever channel_message_templates row
  // has is_quote_default = true (editable in SendSmsModal's own "Insert
  // template" panel or mobile Settings > SMS Templates) - QUOTE_SMS_TEMPLATE
  // above is only the fallback for a tenant that hasn't set one, so sending
  // never blocks on this being configured.
  const [smsModalOpen, setSmsModalOpen] = useState(false);
  const [smsDefaultBody, setSmsDefaultBody] = useState("");
  const [smsRenderContext, setSmsRenderContext] = useState<PlaceholderContext>({});
  const [openingSms, setOpeningSms] = useState(false);
  const [sendSmsError, setSendSmsError] = useState<string | null>(null);
  const [sendSmsResult, setSendSmsResult] = useState<string | null>(null);

  const openSendSms = async () => {
    if (!data || !profile || !tenant || !data.quote.clients) return;
    setSendSmsError(null);
    // Checked before ever opening the modal, not left to fail at send
    // time - channel-send-message would reject the send anyway (no
    // tenant Twilio number to send from), but a clear message here saves
    // the admin from filling out a whole compose form first.
    if (!tenant.sms_phone_number) {
      setSendSmsError("Set up your SMS number in Settings > Company Settings before sending SMS");
      return;
    }
    setOpeningSms(true);
    try {
      // The text quotes the total and links to the saved quote, so save edits first.
      const current = await saveEditsFirst();
      const approvalPageUrl = import.meta.env.VITE_APPROVAL_PAGE_URL;
      let approvalLink: string | null = null;
      if (approvalPageUrl) {
        const { data: token } = await supabase.rpc("generate_quote_approval_link", { p_quote_id: id });
        if (token) approvalLink = `${approvalPageUrl}?type=quote&token=${token}`;
      }
      const renderContext: PlaceholderContext = {
        company: {
          name: tenant.name,
          phone: tenant.phone,
          email: tenant.email,
          bank_account_name: tenant.bank_account_name,
          bank_bsb: tenant.bank_bsb,
          bank_account_number: tenant.bank_account_number,
          google_review_link: tenant.google_review_link,
        },
        client: { name: current.quote.clients?.name ?? "", first_name: current.quote.clients?.first_name ?? null, phone: current.quote.clients?.phone ?? null, email: current.quote.clients?.email ?? null },
        quote: {
          quote_number: current.quote.quote_number,
          total_cents: current.quote.total_cents,
          issue_date: current.quote.issue_date,
          expiry_date: current.quote.expiry_date,
          approval_link: approvalLink,
          accept_link: approvalLink ? `${approvalLink}&action=accept` : null,
          decline_link: approvalLink ? `${approvalLink}&action=decline` : null,
        },
      };
      setSmsRenderContext(renderContext);
      const { data: defaultTemplate } = await supabase
        .from("channel_message_templates")
        .select("body")
        .eq("tenant_id", profile.tenant_id)
        .eq("is_quote_default", true)
        .maybeSingle();
      setSmsDefaultBody(renderTemplate(defaultTemplate?.body ?? QUOTE_SMS_TEMPLATE, renderContext));
      setSmsModalOpen(true);
    } catch (e) {
      setSendSmsError(getErrorMessage(e, "Failed to prepare SMS"));
    } finally {
      setOpeningSms(false);
    }
  };

  const handleSendSms = async (payload: { phone: string; body: string; clientId?: string; contactName?: string }) => {
    await startChannelConversation({
      channelType: "sms",
      toPhone: payload.phone,
      body: payload.body,
      clientId: payload.clientId,
      contactName: payload.contactName,
    });
    const { error } = await supabase.from("quotes").update({ status: "sent" }).eq("id", id);
    if (error) throw error;
    invalidate();
    setSendSmsResult("The quote SMS has been sent.");
    setTimeout(() => setSendSmsResult(null), 5000);
  };

  // Primary phone first, then any client_contacts row with a phone - same
  // "prefer primary, fall back to a contact" idea SendSmsModal's own
  // picker mode uses for an existing client picked from Channels.
  const smsPhoneOptions: PhoneOption[] = (clientContacts ?? [])
    .filter((c) => !!c.phone)
    .map((c) => ({ label: `${c.name} (${c.phone})`, value: c.phone as string }));

  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [addressSiteChoice, setAddressSiteChoice] = useState("");
  const [addressError, setAddressError] = useState<string | null>(null);
  const [realEstateModalOpen, setRealEstateModalOpen] = useState(false);
  const [workOrderModalOpen, setWorkOrderModalOpen] = useState(false);
  const [referralModalOpen, setReferralModalOpen] = useState(false);
  const [poModalOpen, setPoModalOpen] = useState(false);

  const updateSite = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("quotes").update({ site_id: addressSiteChoice || null }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidate();
      setAddressModalOpen(false);
    },
    onError: (e) => setAddressError(getErrorMessage(e, "Failed to update address")),
  });

  const currentSite = (clientSites ?? []).find((s) => s.id === data?.quote.site_id) ?? null;

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Same on-device-generation approach as apps/mobile's own Export PDF
  // button (see docs/SETUP.md's Phase 5 known-gaps note for why this isn't
  // a server-side/Edge Function render). Downloads the jsPDF-generated
  // Blob directly rather than opening the browser's print dialog - that
  // dialog stamps its own "Headers and footers" (title/URL, page number/
  // date) onto the output with no way to suppress it from the page, which
  // is exactly the stray text at the top/bottom of exported quotes. Unsaved
  // edits are saved first (saveEditsFirst), so the PDF matches the screen.
  const handleExportPdf = async () => {
    if (!data || !tenant || !data.quote.clients) return;
    setExporting(true);
    setExportError(null);
    try {
      const current = await saveEditsFirst();
      if (!current.quote.clients) throw new Error("This quote has no client on file");
      const pdfBlob = await buildQuotePdfBytes({ tenant, quote: current.quote, client: current.quote.clients, lineItems: current.items, site: currentSite, options: current.options });
      downloadBlob(pdfBlob, `Quote ${current.quote.quote_number}.pdf`);
    } catch (e) {
      setExportError(getErrorMessage(e, "Failed to export PDF"));
    } finally {
      setExporting(false);
    }
  };

  // Show a failed load instead of "Loading..." forever (e.g. a database
  // update not applied yet).
  if (loadError && !data) {
    return (
      <div className="p-8" style={{ fontFamily: "var(--jms-font)", fontSize: "var(--jms-font-body)" }}>
        <p style={{ color: "var(--jms-danger)" }}>Couldn't load this quote: {getErrorMessage(loadError, "unknown error")}</p>
        <button onClick={() => refetch()} className="mt-3 font-semibold hover:underline" style={{ color: "var(--jms-accent)" }}>
          Try again
        </button>
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className="p-8" style={{ color: "var(--jms-text-muted)", fontFamily: "var(--jms-font)", fontSize: "var(--jms-font-body)" }}>
        Loading...
      </div>
    );
  }

  const approvalColor =
    data.quote.approval_status === "accepted"
      ? "var(--jms-accent)"
      : data.quote.approval_status === "declined"
        ? "var(--jms-danger)"
        : "var(--jms-warning)";

  return (
    <div className="mx-auto max-w-3xl p-8" style={{ fontFamily: "var(--jms-font)" }}>
      <Link to="/quotes" className="mb-4 inline-block hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
        &larr; Back to Quotes
      </Link>

      <h1 className="uppercase tracking-widest" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-title)" }}>
        {data.quote.quote_number}
      </h1>
      <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>{data.quote.clients?.name ?? "Unknown client"}</p>
      {data.quote.job_cards ? (
        <Link to={`/jobs/${data.quote.job_card_id}`} className="hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
          Job: {data.quote.job_cards.title}
        </Link>
      ) : null}
      <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
        {currentSite ? `${currentSite.label ? `${currentSite.label}: ` : ""}${formatSiteAddress(currentSite)}` : "Client's main address"}{" "}
        <button
          onClick={() => {
            setAddressSiteChoice(data.quote.site_id ?? "");
            setAddressError(null);
            setAddressModalOpen(true);
          }}
          className="font-semibold hover:underline"
          style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
        >
          Edit address
        </button>
      </p>

      {jobCard ? (
        jobCard.is_real_estate_job ? (
          <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            Real estate / strata job{agency ? ` - ${agency.name}` : ""}{" "}
            <button onClick={() => setRealEstateModalOpen(true)} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
              Edit
            </button>
          </p>
        ) : (
          <button
            onClick={() => setRealEstateModalOpen(true)}
            className="mt-1 font-semibold hover:underline"
            style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
          >
            Mark as real estate / strata job
          </button>
        )
      ) : null}

      {jobCard?.is_real_estate_job ? (
        <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
          Work order #: {jobCard.work_order_number ?? "Not set"}{" "}
          <button onClick={() => setWorkOrderModalOpen(true)} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
            {jobCard.work_order_number ? "Edit" : "+ Add"}
          </button>
        </p>
      ) : null}

      <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
        Referral source: {referralPartner ? referralPartnerLabel(referralPartner) : "None"}{" "}
        <button onClick={() => setReferralModalOpen(true)} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
          {data.quote.referral_partner_id ? "Edit" : "+ Add"}
        </button>
      </p>

      <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
        PO number: {data.quote.po_number ?? "Not set"}{" "}
        <button onClick={() => setPoModalOpen(true)} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
          {data.quote.po_number ? "Edit" : "+ Add"}
        </button>
      </p>

      {data.quote.approval_status ? (
        <div
          className="mt-2 inline-block rounded-full border px-3 py-1 font-bold"
          style={{ borderColor: approvalColor, color: approvalColor, fontSize: "var(--jms-font-label)" }}
        >
          {APPROVAL_STATUS_LABELS[data.quote.approval_status]}
        </div>
      ) : null}
      {data.quote.approval_status === "declined" && data.quote.decline_reason ? (
        <p className="mt-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
          Reason: {data.quote.decline_reason}
        </p>
      ) : null}
      {data.quote.status === "declined" || data.quote.status === "expired" ? (
        <label className="mt-2 flex items-center gap-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
          Lost reason:
          <select
            value={data.quote.lost_reason_category ?? ""}
            onChange={(e) => setLostReason.mutate((e.target.value || null) as QuoteLostReason | null)}
            disabled={setLostReason.isPending}
            className="rounded-md px-2 py-1"
            style={{ border: "1px solid var(--jms-border)", backgroundColor: "var(--jms-bg)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
          >
            <option value="">Not recorded</option>
            {QUOTE_LOST_REASONS.map((reason) => (
              <option key={reason} value={reason}>
                {QUOTE_LOST_REASON_LABELS[reason]}
              </option>
            ))}
          </select>
          {setLostReason.isError ? <span style={{ color: "var(--jms-danger)" }}>{getErrorMessage(setLostReason.error, "Failed to save")}</span> : null}
        </label>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-3">
        <ThemedButton onClick={() => openSendEmail()} disabled={openingEmail}>
          {openingEmail ? "Preparing..." : "Send Quote via Email"}
        </ThemedButton>
        <ThemedButton variant="secondary" onClick={() => openSendSms()} disabled={openingSms}>
          {openingSms ? "Preparing..." : "Send Quote via SMS"}
        </ThemedButton>
        <ThemedButton variant="secondary" onClick={() => generateLink.mutate()} disabled={generateLink.isPending}>
          {generateLink.isPending
            ? "Generating..."
            : linkCopied
              ? "Link copied!"
              : data.quote.access_token
                ? "Copy approval link"
                : "Generate approval link"}
        </ThemedButton>
        <ThemedButton variant="secondary" onClick={handleExportPdf} disabled={exporting || !tenant}>
          {exporting ? "Preparing PDF..." : "Export PDF"}
        </ThemedButton>
      </div>
      {data.quote.access_token ? (
        <p className="mt-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
          {data.quote.token_expires_at && new Date(data.quote.token_expires_at) < new Date()
            ? "The approval link has expired - click \"Copy approval link\" above to re-activate it for another 30 days (the \"Expiry date\" field below is separate - it's just a note on the quote itself, not the link)."
            : data.quote.token_expires_at
              ? `Approval link active until ${new Date(data.quote.token_expires_at).toLocaleDateString("en-AU")}.`
              : null}
        </p>
      ) : null}
      {exportError ? (
        <p className="mt-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
          {exportError}
        </p>
      ) : null}
      {sendEmailError ? (
        <p className="mt-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
          {sendEmailError}
        </p>
      ) : null}
      {sendResult ? (
        <p className="mt-2" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
          {sendResult}
        </p>
      ) : null}
      {sendSmsError ? (
        <p className="mt-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
          {sendSmsError}
        </p>
      ) : null}
      {sendSmsResult ? (
        <p className="mt-2" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
          {sendSmsResult}
        </p>
      ) : null}
      {linkError ? (
        <p className="mt-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
          {linkError}
        </p>
      ) : null}

      <QuoteDepositControl quote={data.quote} onChanged={invalidate} />
      <PaymentsPanel target={{ kind: "quote", quote: data.quote }} onChanged={invalidate} />

      <h2 className="mb-2 mt-6 uppercase tracking-wide" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)", letterSpacing: "0.1em" }}>
        Status
      </h2>
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((status) => (
          <button
            key={status}
            onClick={() => changeStatus.mutate(status)}
            className="rounded-full border px-3 py-1.5 font-semibold"
            style={
              data.quote.status === status
                ? { backgroundColor: "var(--jms-accent-glow)", borderColor: "var(--jms-accent)", color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }
                : { backgroundColor: "transparent", borderColor: "var(--jms-border)", color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }
            }
          >
            {STATUS_LABELS[status]}
          </button>
        ))}
      </div>

      <div className="mt-4">
        <label className="mb-1 block font-semibold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
          Expiry date
        </label>
        <input
          type="date"
          value={expiryDate}
          disabled={isLocked}
          onChange={(e) => setExpiryDate(e.target.value)}
          className="w-full rounded border px-3 py-2 disabled:opacity-50"
          style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
        />
      </div>

      <h2 className="mb-2 mt-6 uppercase tracking-wide" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)", letterSpacing: "0.1em" }}>
        Line items
      </h2>
      {isLocked ? (
        <p className="mb-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
          This quote has been {data.quote.approval_status} by the client and its line items are now read-only.
        </p>
      ) : null}
      <QuoteOptionsEditor
        options={options}
        onOptionsChange={setOptions}
        lineItems={lineItems}
        onLineItemsChange={setLineItems}
        savedOptions={data.options}
        chosenOptionId={data.quote.chosen_option_id}
        isLocked={isLocked}
        canChoose={isAdmin && data.quote.approval_status !== "accepted" && data.quote.approval_status !== "declined"}
        onChoose={(optionId) => chooseOption.mutate(optionId)}
        choosing={chooseOption.isPending}
        membershipDiscountCents={data.quote.membership_discount_cents}
        tenantId={profile?.tenant_id ?? ""}
      />

      {isAdmin ? (
        <QuoteProfitBoard
          items={lineItems}
          options={options}
          initialOptionId={data.quote.chosen_option_id ?? headlineOption(data.options, data.quote.chosen_option_id)?.id ?? null}
          membershipDiscountCents={data.quote.membership_discount_cents}
        />
      ) : null}

      <div className="mt-4">
        <label className="mb-1 block font-semibold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
          Notes
        </label>
        <textarea
          rows={3}
          disabled={isLocked}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full rounded border px-3 py-2 disabled:opacity-50"
          style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
        />
      </div>

      <div className="mt-4">
        <div className="mb-1 flex items-center justify-between">
          <label className="block font-semibold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            Fine print
          </label>
          {!isLocked && finePrintTemplates && finePrintTemplates.length > 0 ? (
            <select
              value=""
              disabled={isLocked}
              onChange={(e) => {
                const template = finePrintTemplates.find((t) => t.id === e.target.value);
                if (template) setFinePrintText(template.body);
              }}
              className="rounded border px-2 py-1 focus:outline-none"
              style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-label)" }}
            >
              <option value="">Insert template...</option>
              {finePrintTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <textarea
          rows={3}
          disabled={isLocked}
          value={finePrintText}
          onChange={(e) => setFinePrintText(e.target.value)}
          placeholder="Picking a template above fills this in - edit freely afterward, it won't change if the template is edited later."
          className="w-full rounded border px-3 py-2 disabled:opacity-50"
          style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
        />
      </div>

      {saveError ? (
        <p className="mt-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
          {saveError}
        </p>
      ) : null}
      {saved ? (
        <p className="mt-2" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
          Saved.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        {!isLocked ? (
          <div className="mt-4">
            <ThemedButton onClick={() => save.mutate()} disabled={save.isPending} style={{ paddingBlock: 12, paddingInline: 24 }}>
              {save.isPending ? "Saving..." : "Save changes"}
            </ThemedButton>
          </div>
        ) : null}

        <div className="mt-4">
          <ThemedButton variant="secondary" onClick={() => setConvertOpen(true)} style={{ paddingBlock: 12, paddingInline: 24 }}>
            Convert to invoice
          </ThemedButton>
        </div>
      </div>

      <ThemedModal open={convertOpen} onClose={() => setConvertOpen(false)} title="Convert to invoice">
        <p className="mb-4 text-2xl font-extrabold" style={{ color: "var(--jms-text)" }}>
          {formatCentsAsAud(
            data.options.length ? data.quote.total_cents : calculateDocumentTotals(lineItems).total_cents - data.quote.membership_discount_cents
          )}
        </p>
        <div className="mb-4">
          <label className="mb-1 block font-semibold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            Due date (optional)
          </label>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="w-full rounded border px-3 py-2"
            style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
          />
        </div>
        {convertError ? (
          <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {convertError}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <button onClick={() => setConvertOpen(false)} className="px-4 py-2 font-semibold" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            Cancel
          </button>
          <ThemedButton onClick={() => convert.mutate()} disabled={convert.isPending}>
            {convert.isPending ? "Converting..." : "Create invoice"}
          </ThemedButton>
        </div>
      </ThemedModal>

      <ThemedModal open={addressModalOpen} onClose={() => setAddressModalOpen(false)} title="Edit quote address">
        <div className="mb-4">
          <label className="mb-1 block font-semibold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            Address
          </label>
          <select
            value={addressSiteChoice}
            onChange={(e) => setAddressSiteChoice(e.target.value)}
            className="w-full rounded border px-3 py-2 focus:outline-none"
            style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
          >
            <option value="">Client's main address</option>
            {(clientSites ?? []).map((site) => (
              <option key={site.id} value={site.id}>
                {site.label || "Site"} - {formatSiteAddress(site)}
              </option>
            ))}
          </select>
          <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            To add a brand new address, add it on the client's card first (Clients &rarr; this client &rarr; Addresses).
          </p>
        </div>
        {addressError ? (
          <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {addressError}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <button onClick={() => setAddressModalOpen(false)} className="px-4 py-2 font-semibold" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            Cancel
          </button>
          <ThemedButton onClick={() => updateSite.mutate()} disabled={updateSite.isPending}>
            {updateSite.isPending ? "Saving..." : "Save"}
          </ThemedButton>
        </div>
      </ThemedModal>

      {jobCard ? (
        <RealEstateAssignmentModal
          open={realEstateModalOpen}
          onClose={() => setRealEstateModalOpen(false)}
          jobCardId={jobCard.id}
          initial={{
            is_real_estate_job: jobCard.is_real_estate_job,
            agency_id: jobCard.agency_id,
            property_manager_id: jobCard.property_manager_id,
            property_id: jobCard.property_id,
            work_order_number: jobCard.work_order_number,
            nte_limit_cents: jobCard.nte_limit_cents,
          }}
          invalidateKeys={[["quote", id]]}
        />
      ) : null}

      {jobCard ? (
        <WorkOrderNumberModal
          open={workOrderModalOpen}
          onClose={() => setWorkOrderModalOpen(false)}
          jobCardId={jobCard.id}
          currentValue={jobCard.work_order_number}
          invalidateKeys={[["quote", id]]}
        />
      ) : null}

      <ReferralPartnerModal
        open={referralModalOpen}
        onClose={() => setReferralModalOpen(false)}
        table="quotes"
        recordId={id!}
        currentValue={data.quote.referral_partner_id}
      />

      <PurchaseOrderNumberModal
        open={poModalOpen}
        onClose={() => setPoModalOpen(false)}
        table="quotes"
        recordId={id!}
        currentValue={data.quote.po_number}
      />

      <EmailComposeModal
        open={emailModalOpen}
        onClose={() => setEmailModalOpen(false)}
        title="Send quote"
        defaultTo={data.quote.clients?.email || recipientOptions[0] || ""}
        defaultSubject={emailDefaults.subject}
        defaultBody={emailDefaults.body}
        defaultAttachments={emailDefaultAttachments}
        recipientOptions={recipientOptions}
        onSend={handleSendEmail}
        sendLabel="Send quote"
      />

      <SendSmsModal
        open={smsModalOpen}
        onClose={() => setSmsModalOpen(false)}
        title="Send quote via SMS"
        sendLabel="Send SMS"
        mode="fixed"
        fixedPhone={data.quote.clients?.phone ?? ""}
        fixedClientId={data.quote.clients?.id}
        fixedContactName={data.quote.clients?.name}
        fixedPhoneOptions={smsPhoneOptions}
        defaultBody={smsDefaultBody}
        renderContextBase={smsRenderContext}
        onSend={handleSendSms}
      />
    </div>
  );
}
