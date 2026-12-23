import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import {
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
  type Invoice,
  type InvoiceStatus,
  type LineItemFormInput,
  type PlaceholderContext,
  type Property,
  type ReferralPartner,
  type Tenant,
} from "@jmssaas/shared";
import { supabase } from "../lib/supabase";
import { fetchInstalledAssetsForJob } from "../lib/assets-data";
import { useAuth } from "../lib/auth-context";
import { getErrorMessage } from "../lib/errors";
import { queueAndSendEmail } from "../lib/send-email";
import { startChannelConversation } from "../lib/channels";
import { blobToDataUrl, buildInvoicePdfBytes, downloadBlob } from "../lib/quote-invoice-pdf-bytes";
import { LineItemEditor, LineItemSummary } from "../components/LineItemEditor";
import { ThemedModal } from "../components/theme/ThemedModal";
import { ThemedButton } from "../components/theme/ThemedButton";
import { PaymentsPanel } from "../components/PaymentsPanel";
import { EmailComposeModal } from "../components/EmailComposeModal";
import { SendSmsModal, type PhoneOption } from "../components/channels/SendSmsModal";
import { RealEstateAssignmentModal } from "../components/RealEstateAssignmentModal";
import { WorkOrderNumberModal } from "../components/WorkOrderNumberModal";
import { ReferralPartnerModal, referralPartnerLabel } from "../components/ReferralPartnerModal";
import { PurchaseOrderNumberModal } from "../components/PurchaseOrderNumberModal";

// Same idea as QuoteDetail.tsx's QUOTE_SMS_TEMPLATE - a sensible hardcoded
// fallback, only ever used when the tenant hasn't set an is_invoice_default
// channel_message_templates row yet (see openSendSms below).
const INVOICE_SMS_TEMPLATE =
  "Hi {client_first_name}, here's your invoice from {company_name}: {invoice_payment_link}. Reply if you have any questions.";

function formatSiteAddress(site: Pick<ClientSite, "address_line1" | "address_line2" | "suburb" | "state" | "postcode">): string {
  return [site.address_line1, site.address_line2, [site.suburb, site.state, site.postcode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
}

const STATUSES: InvoiceStatus[] = ["draft", "sent", "paid", "overdue", "void"];
const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  paid: "Paid",
  overdue: "Overdue",
  void: "Void",
};
const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  sent: "Link sent - awaiting response",
  viewed: "Viewed by client - awaiting response",
  accepted: "Accepted by client",
  declined: "Declined by client",
};

type InvoiceJobCard = {
  id: string;
  title: string;
  is_real_estate_job: boolean;
  agency_id: string | null;
  property_manager_id: string | null;
  property_id: string | null;
  work_order_number: string | null;
  nte_limit_cents: number | null;
  referral_partner_id: string | null;
};
type InvoiceRow = Invoice & { clients: Client | null; job_cards: InvoiceJobCard | null };

// crew/materials live in their own child tables (line_item_rework_schema
// migration), embedded here via PostgREST's nested-resource select - see
// QuoteDetail.tsx's matching comment for why (and why this is safe to
// just spread straight back into replace_invoice_line_items on save).
type InvoiceLineItemRow = LineItemFormInput & {
  invoice_line_item_crew?: LineItemFormInput["crew"];
  invoice_line_item_materials?: LineItemFormInput["materials"];
};

async function fetchInvoice(id: string): Promise<{ invoice: InvoiceRow; items: LineItemFormInput[] }> {
  const [{ data: invoice, error: invoiceError }, { data: items, error: itemsError }] = await Promise.all([
    supabase
      .from("invoices")
      .select(
        "*, clients(*), job_cards!invoices_job_card_id_fkey(id, title, is_real_estate_job, agency_id, property_manager_id, property_id, work_order_number, nte_limit_cents, referral_partner_id)"
      )
      .eq("id", id)
      .single(),
    supabase
      .from("invoice_line_items")
      .select("*, invoice_line_item_crew(*), invoice_line_item_materials(*)")
      .eq("invoice_id", id)
      .order("sort_order"),
  ]);
  if (invoiceError) throw invoiceError;
  if (itemsError) throw itemsError;
  const mappedItems = ((items ?? []) as InvoiceLineItemRow[]).map(
    ({ invoice_line_item_crew, invoice_line_item_materials, ...item }) => ({
      ...item,
      crew: invoice_line_item_crew ?? [],
      materials: invoice_line_item_materials ?? [],
    })
  );
  return { invoice: invoice as InvoiceRow, items: mappedItems };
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

async function fetchProperty(propertyId: string): Promise<Property> {
  const { data, error } = await supabase.from("properties").select("*").eq("id", propertyId).single();
  if (error) throw error;
  return data as Property;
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

export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useAuth();
  const queryClient = useQueryClient();

  const { data, isLoading, refetch } = useQuery({ queryKey: ["invoice", id], queryFn: () => fetchInvoice(id!), enabled: !!id });
  const { data: tenant } = useQuery({
    queryKey: ["tenant", profile?.tenant_id],
    queryFn: () => fetchTenant(profile!.tenant_id),
    enabled: !!profile,
  });
  const jobCard = data?.invoice.job_cards;
  const { data: agency } = useQuery({
    queryKey: ["agency", jobCard?.agency_id],
    queryFn: () => fetchAgency(jobCard!.agency_id!),
    enabled: !!jobCard?.agency_id,
  });
  const { data: property } = useQuery({
    queryKey: ["property", jobCard?.property_id],
    queryFn: () => fetchProperty(jobCard!.property_id!),
    enabled: !!jobCard?.property_id,
  });
  const { data: clientSites } = useQuery({
    queryKey: ["client-sites", data?.invoice.client_id],
    queryFn: () => fetchClientSites(data!.invoice.client_id),
    enabled: !!data,
  });
  const { data: clientContacts } = useQuery({
    queryKey: ["client-contacts", data?.invoice.client_id],
    queryFn: () => fetchClientContacts(data!.invoice.client_id),
    enabled: !!data,
  });
  const { data: jobNoteBodies } = useQuery({
    queryKey: ["job-notes-text", data?.invoice.job_card_id],
    queryFn: () => fetchJobNoteBodies(data!.invoice.job_card_id!),
    enabled: !!data?.invoice.job_card_id,
  });
  const { data: referralPartner } = useQuery({
    queryKey: ["referral-partner", jobCard?.referral_partner_id],
    queryFn: () => fetchReferralPartner(jobCard!.referral_partner_id!),
    enabled: !!jobCard?.referral_partner_id,
  });
  const { data: finePrintTemplates } = useQuery({ queryKey: ["fine-print-templates"], queryFn: fetchFinePrintTemplates });

  // Workflow 4 of the Real Estate & Strata spec: an agency that requires a
  // work order number on every invoice should never actually receive one
  // without it - enforced here, at the point an invoice actually goes out
  // (email, approval link, or PDF), not at invoice creation time, since the
  // work order number may legitimately still be pending entry until then.
  const agencyComplianceError =
    jobCard?.is_real_estate_job && agency?.require_work_order_num && !jobCard.work_order_number
      ? `${agency.name} requires a work order number on every invoice - add one on the job before sending this invoice.`
      : null;

  const [lineItems, setLineItems] = useState<LineItemFormInput[]>([]);
  const [notes, setNotes] = useState("");
  const [finePrintText, setFinePrintText] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [sendEmailError, setSendEmailError] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<string | null>(null);

  const isLocked = data?.invoice.approval_status === "accepted" || data?.invoice.approval_status === "declined";

  useEffect(() => {
    if (data) {
      setLineItems(data.items);
      setNotes(data.invoice.notes ?? "");
      setFinePrintText(data.invoice.fine_print_text ?? "");
      setDueDate(data.invoice.due_date ?? "");
    }
  }, [data]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["invoice", id] });
    queryClient.invalidateQueries({ queryKey: ["invoices"] });
  };

  const changeStatus = useMutation({
    mutationFn: async (status: InvoiceStatus) => {
      const { error } = await supabase.from("invoices").update({ status }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const save = useMutation({
    mutationFn: async () => {
      const { error: updateError } = await supabase
        .from("invoices")
        .update({ notes: notes || null, fine_print_text: finePrintText || null, due_date: dueDate || null })
        .eq("id", id);
      if (updateError) throw updateError;

      const { error: rpcError } = await supabase.rpc("replace_invoice_line_items", { p_invoice_id: id, p_items: lineItems });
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

  // Export PDF, Send by email/SMS and the approval link all use the saved
  // invoice, so any unsaved edits on screen (a changed quantity, say) are
  // saved first. Returns the invoice as it now stands in the database.
  const saveEditsFirst = async () => {
    if (!data) throw new Error("The invoice hasn't loaded yet");
    const unsaved =
      !isLocked &&
      (JSON.stringify(lineItems) !== JSON.stringify(data.items) ||
        notes !== (data.invoice.notes ?? "") ||
        finePrintText !== (data.invoice.fine_print_text ?? "") ||
        dueDate !== (data.invoice.due_date ?? ""));
    if (!unsaved) return data;
    await save.mutateAsync();
    const fresh = await refetch();
    if (!fresh.data) throw new Error("Saved your changes, but couldn't reload the invoice. Try again.");
    return fresh.data;
  };

  const generateLink = useMutation({
    mutationFn: async () => {
      if (agencyComplianceError) throw new Error(agencyComplianceError);
      const approvalPageUrl = import.meta.env.VITE_APPROVAL_PAGE_URL;
      if (!approvalPageUrl) {
        throw new Error("Approval page URL not configured - set VITE_APPROVAL_PAGE_URL in .env (see docs/SETUP.md)");
      }
      // The client sees the saved invoice, so save edits first.
      await saveEditsFirst();
      const { data: token, error } = await supabase.rpc("generate_invoice_approval_link", { p_invoice_id: id });
      if (error) throw error;
      const url = `${approvalPageUrl}?type=invoice&token=${token}`;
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

  // "Send Invoice via Email" pops the editable EmailComposeModal instead of
  // firing the template straight off - see QuoteDetail.tsx's identical
  // split into openSendEmail (prefill) + handleSendEmail (actual send via
  // queueAndSendEmail) for the full reasoning.
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailDefaults, setEmailDefaults] = useState({ subject: "", body: "" });
  const [emailDefaultAttachments, setEmailDefaultAttachments] = useState<EmailAttachment[]>([]);
  const [openingEmail, setOpeningEmail] = useState(false);

  const openSendEmail = async () => {
    if (!data || !profile || !tenant || !data.invoice.clients) return;
    if (agencyComplianceError) {
      setSendEmailError(agencyComplianceError);
      return;
    }
    // No longer hard-blocked on invoiceRecipientEmail being blank - see
    // QuoteDetail.tsx's identical fix. recipientOptions (below) already
    // merges client email + contacts + landlord/tenant emails + job-note
    // scraped addresses, and EmailComposeModal's "To" field is freely
    // editable regardless of what's prefilled.
    setOpeningEmail(true);
    setSendEmailError(null);
    try {
      // The email quotes the total and attaches the PDF, so save edits first.
      const current = await saveEditsFirst();
      const { data: rule } = await supabase
        .from("communication_rules")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .eq("trigger_key", "invoice_sent")
        .maybeSingle();
      if (!rule || !rule.is_enabled) {
        throw new Error("The 'Invoice Delivery' email is turned off in Settings > Automation & Messaging");
      }
      const { data: templates } = await supabase
        .from("communication_templates")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .eq("trigger_key", "invoice_sent")
        .eq("is_active", true);
      const template = (templates ?? []).find((t) => rule.channel === "both" || rule.channel === t.type);
      if (!template) throw new Error("No active 'Invoice Delivery' email template found");

      // Render tags against this specific client/invoice before showing the
      // composer - see QuoteDetail.tsx's identical fix for the full
      // reasoning. Same approval-link construction generateLink's own
      // mutation uses, so {invoice_payment_link} in the preview is a real,
      // clickable link too.
      const approvalPageUrl = import.meta.env.VITE_APPROVAL_PAGE_URL;
      let approvalLink: string | null = null;
      if (approvalPageUrl) {
        const { data: token } = await supabase.rpc("generate_invoice_approval_link", { p_invoice_id: id });
        if (token) approvalLink = `${approvalPageUrl}?type=invoice&token=${token}`;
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
        client: {
          name: current.invoice.clients?.name ?? "",
          first_name: current.invoice.clients?.first_name ?? null,
          phone: current.invoice.clients?.phone ?? null,
          email: current.invoice.clients?.email ?? null,
        },
        invoice: {
          invoice_number: current.invoice.invoice_number,
          total_cents: current.invoice.total_cents,
          due_date: current.invoice.due_date,
          payment_link: approvalLink,
        },
      };
      setEmailDefaults({
        subject: template.subject ? renderTemplate(template.subject, renderContext) : "",
        body: renderTemplate(template.body, renderContext),
      });
      // Best-effort, same as QuoteDetail.tsx - a PDF generation failure
      // falls back to no attachment rather than blocking the send.
      try {
        const agencyBilling =
          jobCard?.is_real_estate_job && agency
            ? {
                ownerLandlordName: property?.owner_landlord_name ?? null,
                agencyName: agency.name,
                billToLandlord: current.invoice.bill_to_landlord,
                ownerLandlordPhone: property?.owner_landlord_phone ?? null,
                ownerLandlordEmail: property?.owner_landlord_email ?? null,
              }
            : undefined;
        const pdfBlob = await buildInvoicePdfBytes({ tenant, invoice: current.invoice, client: data.invoice.clients, lineItems: current.items, agencyBilling, site: currentSite, workOrderNumber: jobCard?.work_order_number, installedAssets: await fetchInstalledAssetsForJob(current.invoice.job_card_id) });
        const pdfDataUrl = await blobToDataUrl(pdfBlob);
        setEmailDefaultAttachments([{ filename: `Invoice ${current.invoice.invoice_number}.pdf`, content: pdfDataUrl }]);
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
      entityType: "invoice",
      entityId: id!,
      triggerKey: "invoice_sent",
      ...payload,
    });
    const { error } = await supabase.from("invoices").update({ status: "sent" }).eq("id", id);
    if (error) throw error;
    invalidate();
    setSendEmailError(null);
    setSendResult(wasSent ? "The invoice email has been sent." : "The invoice is marked sent and the email is queued.");
    setTimeout(() => setSendResult(null), 5000);
  };

  // Real-estate jobs: the landlord/tenant on file for the property are
  // always offered as recipient chips (even when "Bill to" below is still
  // pointed at the agency) so redirecting a one-off send to them doesn't
  // require flipping the persistent toggle first.
  const recipientOptions = collectRecipientEmails({
    clientEmail: data?.invoice.clients?.email,
    contactEmails: [...(clientContacts ?? []).map((c) => c.email), property?.owner_landlord_email ?? null, property?.tenant_email ?? null],
    freeText: jobNoteBodies ?? [],
  });

  // "Send Invoice via SMS" - mirrors QuoteDetail.tsx's own openSendSms/
  // handleSendSms exactly (same Channels/Twilio send path via
  // startChannelConversation, same tenant.sms_phone_number precheck), just
  // sourced from is_invoice_default instead of is_quote_default and the
  // invoice's own approval/payment link.
  const [smsModalOpen, setSmsModalOpen] = useState(false);
  const [smsDefaultBody, setSmsDefaultBody] = useState("");
  const [smsRenderContext, setSmsRenderContext] = useState<PlaceholderContext>({});
  const [openingSms, setOpeningSms] = useState(false);
  const [sendSmsError, setSendSmsError] = useState<string | null>(null);
  const [sendSmsResult, setSendSmsResult] = useState<string | null>(null);

  const openSendSms = async () => {
    if (!data || !profile || !tenant || !data.invoice.clients) return;
    setSendSmsError(null);
    if (!tenant.sms_phone_number) {
      setSendSmsError("Set up your SMS number in Settings > Company Settings before sending SMS");
      return;
    }
    setOpeningSms(true);
    try {
      // The text quotes the total and links to the saved invoice, so save edits first.
      const current = await saveEditsFirst();
      const approvalPageUrl = import.meta.env.VITE_APPROVAL_PAGE_URL;
      let approvalLink: string | null = null;
      if (approvalPageUrl) {
        const { data: token } = await supabase.rpc("generate_invoice_approval_link", { p_invoice_id: id });
        if (token) approvalLink = `${approvalPageUrl}?type=invoice&token=${token}`;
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
        client: {
          name: current.invoice.clients?.name ?? "",
          first_name: current.invoice.clients?.first_name ?? null,
          phone: current.invoice.clients?.phone ?? null,
          email: current.invoice.clients?.email ?? null,
        },
        invoice: {
          invoice_number: current.invoice.invoice_number,
          total_cents: current.invoice.total_cents,
          due_date: current.invoice.due_date,
          payment_link: approvalLink,
        },
      };
      setSmsRenderContext(renderContext);
      const { data: defaultTemplate } = await supabase
        .from("channel_message_templates")
        .select("body")
        .eq("tenant_id", profile.tenant_id)
        .eq("is_invoice_default", true)
        .maybeSingle();
      setSmsDefaultBody(renderTemplate(defaultTemplate?.body ?? INVOICE_SMS_TEMPLATE, renderContext));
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
    const { error } = await supabase.from("invoices").update({ status: "sent" }).eq("id", id);
    if (error) throw error;
    invalidate();
    setSendSmsResult("The invoice SMS has been sent.");
    setTimeout(() => setSendSmsResult(null), 5000);
  };

  // Primary phone first, then any client_contacts row with a phone - same
  // idea as QuoteDetail.tsx's own smsPhoneOptions.
  const smsPhoneOptions: PhoneOption[] = (clientContacts ?? [])
    .filter((c) => !!c.phone)
    .map((c) => ({ label: `${c.name} (${c.phone})`, value: c.phone as string }));

  // Who this invoice is actually billed to - the agency/PM `clients` row
  // the job was created against (the default, unchanged from before this
  // feature existed) or, once bill_to_landlord is set, the property's own
  // owner_landlord_email. Falls back to the client's email if the toggle
  // is on but no landlord email is on file, rather than silently going
  // nowhere.
  const invoiceRecipientEmail =
    data?.invoice.bill_to_landlord && property?.owner_landlord_email ? property.owner_landlord_email : (data?.invoice.clients?.email ?? "");

  const [realEstateModalOpen, setRealEstateModalOpen] = useState(false);
  const [workOrderModalOpen, setWorkOrderModalOpen] = useState(false);
  const [referralModalOpen, setReferralModalOpen] = useState(false);
  const [poModalOpen, setPoModalOpen] = useState(false);

  const [billToModalOpen, setBillToModalOpen] = useState(false);
  const [billToError, setBillToError] = useState<string | null>(null);
  const updateBillTo = useMutation({
    mutationFn: async (billToLandlord: boolean) => {
      const { error } = await supabase.from("invoices").update({ bill_to_landlord: billToLandlord }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidate();
      setBillToModalOpen(false);
    },
    onError: (e) => setBillToError(getErrorMessage(e, "Failed to update billing recipient")),
  });

  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [addressSiteChoice, setAddressSiteChoice] = useState("");
  const [addressError, setAddressError] = useState<string | null>(null);

  const updateSite = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("invoices").update({ site_id: addressSiteChoice || null }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidate();
      setAddressModalOpen(false);
    },
    onError: (e) => setAddressError(getErrorMessage(e, "Failed to update address")),
  });

  const currentSite = (clientSites ?? []).find((s) => s.id === data?.invoice.site_id) ?? null;

  // Stripe Checkout link - regenerated by the same "approve" Edge Function
  // that serves the public approval page, so the link stays valid against
  // whatever Stripe secret is configured server-side (see docs/SETUP.md).
  const [paymentLinkError, setPaymentLinkError] = useState<string | null>(null);
  const generatePaymentLink = useMutation({
    mutationFn: async () => {
      const approvalPageUrl = import.meta.env.VITE_APPROVAL_PAGE_URL;
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      if (!supabaseUrl) throw new Error("Supabase URL not configured");
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Not signed in");
      const res = await fetch(`${supabaseUrl}/functions/v1/approve`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "invoice", action: "create_payment_link", invoice_id: id, approval_page_url: approvalPageUrl }),
      });
      const body = await res.json();
      if (!res.ok || body.error) {
        const message =
          body.error === "stripe_not_configured"
            ? "Stripe isn't set up yet - see docs/SETUP.md"
            : body.detail || body.error || "Failed to create payment link";
        throw new Error(message);
      }
      return body.checkout_url as string;
    },
    onSuccess: () => invalidate(),
    onError: (e) => setPaymentLinkError(getErrorMessage(e, "Failed to create payment link")),
  });

  // Xero sync - pushes this invoice (and any payments on it) to Xero now.
  // Invoices also go automatically once sent, and payments both ways, on
  // the 10-minute sync (see the xero-sync Edge Function).
  const [xeroSyncError, setXeroSyncError] = useState<string | null>(null);
  const syncToXero = useMutation({
    mutationFn: async () => {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      if (!supabaseUrl) throw new Error("Supabase URL not configured");
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      if (!token) throw new Error("Not signed in");
      const res = await fetch(`${supabaseUrl}/functions/v1/xero-sync`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ invoice_id: id }),
      });
      const body = await res.json();
      if (!res.ok || body.error) {
        const message =
          body.error === "xero_not_configured"
            ? "Xero isn't set up yet - see docs/SETUP.md"
            : body.error === "xero_not_connected"
              ? "Connect Xero first in Settings"
              : body.error === "xero_reauth_required"
                ? "Xero connection expired - reconnect it in Settings"
                : body.error || "Failed to sync to Xero";
        throw new Error(message);
      }
      return body as { xero_invoice_id: string; xero_view_url: string };
    },
    onSuccess: () => {
      invalidate();
      setXeroSyncError(null);
    },
    onError: (e) => setXeroSyncError(getErrorMessage(e, "Failed to sync to Xero")),
  });

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Downloads the jsPDF-generated Blob directly rather than opening the
  // browser's print dialog - that dialog stamps its own "Headers and
  // footers" (title/URL, page number/date) onto the output with no way to
  // suppress it from the page itself.
  const handleExportPdf = async () => {
    if (!data || !tenant || !data.invoice.clients) return;
    if (agencyComplianceError) {
      setExportError(agencyComplianceError);
      return;
    }
    setExporting(true);
    setExportError(null);
    try {
      // Build the PDF from what's on screen: save any edits first.
      const current = await saveEditsFirst();
      const agencyBilling =
        jobCard?.is_real_estate_job && agency
          ? {
              ownerLandlordName: property?.owner_landlord_name ?? null,
              agencyName: agency.name,
              billToLandlord: current.invoice.bill_to_landlord,
              ownerLandlordPhone: property?.owner_landlord_phone ?? null,
              ownerLandlordEmail: property?.owner_landlord_email ?? null,
            }
          : undefined;
      const pdfBlob = await buildInvoicePdfBytes({ tenant, invoice: current.invoice, client: data.invoice.clients, lineItems: current.items, agencyBilling, site: currentSite, workOrderNumber: jobCard?.work_order_number, installedAssets: await fetchInstalledAssetsForJob(current.invoice.job_card_id) });
      downloadBlob(pdfBlob, `Invoice ${current.invoice.invoice_number}.pdf`);
    } catch (e) {
      setExportError(getErrorMessage(e, "Failed to export PDF"));
    } finally {
      setExporting(false);
    }
  };

  if (isLoading || !data) {
    return (
      <div className="p-8" style={{ color: "var(--jms-text-muted)", fontFamily: "var(--jms-font)", fontSize: "var(--jms-font-body)" }}>
        Loading...
      </div>
    );
  }

  const approvalColor =
    data.invoice.approval_status === "accepted"
      ? "var(--jms-accent)"
      : data.invoice.approval_status === "declined"
        ? "var(--jms-danger)"
        : "var(--jms-warning)";

  return (
    <div className="mx-auto max-w-3xl p-8" style={{ fontFamily: "var(--jms-font)" }}>
      <Link to="/invoices" className="mb-4 inline-block hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
        &larr; Back to Invoices
      </Link>

      <h1 className="uppercase tracking-widest" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-title)" }}>
        {data.invoice.invoice_number}
      </h1>
      <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>{data.invoice.clients?.name ?? "Unknown client"}</p>
      {data.invoice.job_cards ? (
        <Link to={`/jobs/${data.invoice.job_card_id}`} className="hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
          Job: {data.invoice.job_cards.title}
        </Link>
      ) : null}
      <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
        {currentSite ? `${currentSite.label ? `${currentSite.label}: ` : ""}${formatSiteAddress(currentSite)}` : "Client's main address"}{" "}
        <button
          onClick={() => {
            setAddressSiteChoice(data.invoice.site_id ?? "");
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

      {jobCard?.is_real_estate_job && agency ? (
        <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
          Billed to: {data.invoice.bill_to_landlord ? (property?.owner_landlord_name ?? "Landlord (name not on file)") : `${agency.name}${data.invoice.clients ? ` (${data.invoice.clients.name})` : ""}`}{" "}
          <button
            onClick={() => {
              setBillToError(null);
              setBillToModalOpen(true);
            }}
            className="font-semibold hover:underline"
            style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
          >
            Change
          </button>
        </p>
      ) : null}

      {jobCard?.is_real_estate_job ? (
        <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
          Work order #: {jobCard.work_order_number ?? "Not set"}{" "}
          <button onClick={() => setWorkOrderModalOpen(true)} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
            {jobCard.work_order_number ? "Edit" : "+ Add"}
          </button>
        </p>
      ) : null}

      {jobCard ? (
        <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
          Referral source: {referralPartner ? referralPartnerLabel(referralPartner) : "None"}{" "}
          <button onClick={() => setReferralModalOpen(true)} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
            {jobCard.referral_partner_id ? "Edit" : "+ Add"}
          </button>
        </p>
      ) : null}

      <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
        PO number: {data.invoice.po_number ?? "Not set"}{" "}
        <button onClick={() => setPoModalOpen(true)} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
          {data.invoice.po_number ? "Edit" : "+ Add"}
        </button>
      </p>

      {agencyComplianceError ? (
        <p
          className="mt-2 rounded px-3 py-2 font-semibold"
          style={{ border: "1px solid var(--jms-danger)", backgroundColor: "var(--jms-surface)", color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}
        >
          {agencyComplianceError}{" "}
          <button onClick={() => setWorkOrderModalOpen(true)} className="font-bold underline">
            Add it now
          </button>
        </p>
      ) : null}

      {data.invoice.approval_status ? (
        <div
          className="mt-2 inline-block rounded-full border px-3 py-1 font-bold"
          style={{ borderColor: approvalColor, color: approvalColor, fontSize: "var(--jms-font-label)" }}
        >
          {APPROVAL_STATUS_LABELS[data.invoice.approval_status]}
        </div>
      ) : null}
      {data.invoice.approval_status === "declined" && data.invoice.decline_reason ? (
        <p className="mt-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
          Reason: {data.invoice.decline_reason}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-3">
        <ThemedButton onClick={() => openSendEmail()} disabled={openingEmail}>
          {openingEmail ? "Preparing..." : "Send Invoice via Email"}
        </ThemedButton>
        <ThemedButton variant="secondary" onClick={() => openSendSms()} disabled={openingSms}>
          {openingSms ? "Preparing..." : "Send Invoice via SMS"}
        </ThemedButton>
        <ThemedButton variant="secondary" onClick={() => generateLink.mutate()} disabled={generateLink.isPending}>
          {generateLink.isPending
            ? "Generating..."
            : linkCopied
              ? "Link copied!"
              : data.invoice.access_token
                ? "Copy approval link"
                : "Generate approval link"}
        </ThemedButton>
        <ThemedButton variant="secondary" onClick={handleExportPdf} disabled={exporting || !tenant}>
          {exporting ? "Preparing PDF..." : "Export PDF"}
        </ThemedButton>
      </div>
      {data.invoice.access_token ? (
        <p className="mt-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
          {data.invoice.token_expires_at && new Date(data.invoice.token_expires_at) < new Date()
            ? "The approval link has expired - click \"Copy approval link\" above to re-activate it for another 30 days (the \"Due date\" field below is separate - it's just a note on the invoice itself, not the link)."
            : data.invoice.token_expires_at
              ? `Approval link active until ${new Date(data.invoice.token_expires_at).toLocaleDateString("en-AU")}.`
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

      <PaymentsPanel target={{ kind: "invoice", invoice: data.invoice }} onChanged={invalidate} />

      {data.invoice.approval_status === "accepted" && data.invoice.status !== "paid" ? (
        <div className="mt-3 rounded p-3" style={{ border: "1px solid var(--jms-accent)", backgroundColor: "var(--jms-surface)" }}>
          <p className="mb-1 font-bold uppercase tracking-wide" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
            Stripe payment link
          </p>
          <p className="mb-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            Charges the balance owing ({formatCentsAsAud(Math.max(data.invoice.total_cents - data.invoice.amount_paid_cents, 0))}). Once accepted,
            the invoice's own link (the one already emailed to the client) takes them straight here instead of back to the acceptance page.
          </p>
          {data.invoice.stripe_checkout_url ? (
            <div className="flex items-center gap-2">
              <a
                href={data.invoice.stripe_checkout_url}
                target="_blank"
                rel="noreferrer"
                className="font-semibold hover:underline"
                style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}
              >
                Open payment page &rarr;
              </a>
              <button
                onClick={() => navigator.clipboard.writeText(data.invoice.stripe_checkout_url!)}
                className="font-semibold hover:underline"
                style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}
              >
                Copy link
              </button>
            </div>
          ) : (
            <ThemedButton onClick={() => generatePaymentLink.mutate()} disabled={generatePaymentLink.isPending} style={{ paddingBlock: 6, paddingInline: 12 }}>
              {generatePaymentLink.isPending ? "Creating..." : "Create Stripe payment link"}
            </ThemedButton>
          )}
          {paymentLinkError ? (
            <p className="mt-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
              {paymentLinkError}
            </p>
          ) : null}
        </div>
      ) : null}

      {data.invoice.status !== "draft" ? (
        <div className="mt-3 rounded p-3" style={{ border: "1px solid var(--jms-border)", backgroundColor: "var(--jms-surface)" }}>
          <p className="mb-1 font-bold uppercase tracking-wide" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
            Xero
          </p>
          {data.invoice.xero_synced_at ? (
            <p className="mb-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
              Last synced {new Date(data.invoice.xero_synced_at).toLocaleString("en-AU")}
              {data.invoice.xero_invoice_id ? (
                <>
                  {" - "}
                  <a
                    href={`https://go.xero.com/AccountsReceivable/View.aspx?InvoiceID=${data.invoice.xero_invoice_id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold hover:underline"
                    style={{ color: "var(--jms-accent)" }}
                  >
                    View in Xero &rarr;
                  </a>
                </>
              ) : null}
            </p>
          ) : (
            <p className="mb-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
              Not synced to Xero yet.
            </p>
          )}
          {data.invoice.xero_status ? (
            <p className="mb-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
              In Xero: {data.invoice.xero_status === "AUTHORISED" ? "awaiting payment" : data.invoice.xero_status.toLowerCase()}
              {data.invoice.xero_total_cents != null && data.invoice.xero_total_cents !== data.invoice.total_cents ? (
                <span style={{ color: "var(--jms-danger)" }}>
                  {" "}
                  - Xero's total is {formatCentsAsAud(data.invoice.xero_total_cents)}, not {formatCentsAsAud(data.invoice.total_cents)}
                </span>
              ) : null}
            </p>
          ) : null}
          {data.invoice.xero_needs_sync && !data.invoice.xero_sync_error ? (
            <p className="mb-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
              Waiting to go to Xero - happens within 10 minutes, or click below to send it now.
            </p>
          ) : null}
          <ThemedButton onClick={() => syncToXero.mutate()} disabled={syncToXero.isPending} style={{ paddingBlock: 6, paddingInline: 12 }}>
            {syncToXero.isPending ? "Syncing..." : data.invoice.xero_synced_at ? "Re-sync to Xero" : "Sync to Xero"}
          </ThemedButton>
          {(xeroSyncError || data.invoice.xero_sync_error) ? (
            <p className="mt-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
              {xeroSyncError || data.invoice.xero_sync_error}
            </p>
          ) : null}
        </div>
      ) : null}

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
              data.invoice.status === status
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
          Due date
        </label>
        <input
          type="date"
          value={dueDate}
          disabled={isLocked}
          onChange={(e) => setDueDate(e.target.value)}
          className="w-full rounded border px-3 py-2 disabled:opacity-50"
          style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
        />
      </div>

      <h2 className="mb-2 mt-6 uppercase tracking-wide" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)", letterSpacing: "0.1em" }}>
        Line items
      </h2>
      {isLocked ? (
        <p className="mb-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
          This invoice has been {data.invoice.approval_status} by the client and its line items are now read-only.
        </p>
      ) : null}
      {!isLocked ? (
        <LineItemEditor
          items={lineItems}
          onChange={setLineItems}
          membershipDiscountCents={data.invoice.membership_discount_cents}
          tenantId={profile?.tenant_id ?? ""}
        />
      ) : (
        <LineItemSummary items={lineItems} membershipDiscountCents={data.invoice.membership_discount_cents} />
      )}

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

      {!isLocked ? (
        <div className="mt-4">
          <ThemedButton onClick={() => save.mutate()} disabled={save.isPending} style={{ paddingBlock: 12, paddingInline: 24 }}>
            {save.isPending ? "Saving..." : "Save changes"}
          </ThemedButton>
        </div>
      ) : null}

      <ThemedModal open={addressModalOpen} onClose={() => setAddressModalOpen(false)} title="Edit invoice address">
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

      {jobCard?.is_real_estate_job && agency ? (
        <ThemedModal open={billToModalOpen} onClose={() => setBillToModalOpen(false)} title="Who is this invoice billed to?">
          <div className="mb-4 space-y-2">
            <button
              onClick={() => updateBillTo.mutate(false)}
              disabled={updateBillTo.isPending}
              className="w-full rounded border p-3 text-left"
              style={
                !data.invoice.bill_to_landlord
                  ? { borderColor: "var(--jms-accent)", backgroundColor: "var(--jms-accent-glow)" }
                  : { borderColor: "var(--jms-border)" }
              }
            >
              <p className="font-semibold" style={{ color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}>
                Agency / Property Manager
              </p>
              <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
                {agency.name}
                {data.invoice.clients ? ` - ${data.invoice.clients.name}` : ""}
              </p>
            </button>
            <button
              onClick={() => updateBillTo.mutate(true)}
              disabled={updateBillTo.isPending}
              className="w-full rounded border p-3 text-left"
              style={
                data.invoice.bill_to_landlord
                  ? { borderColor: "var(--jms-accent)", backgroundColor: "var(--jms-accent-glow)" }
                  : { borderColor: "var(--jms-border)" }
              }
            >
              <p className="font-semibold" style={{ color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}>
                Landlord / Owner
              </p>
              {property?.owner_landlord_name || property?.owner_landlord_email ? (
                <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
                  {property.owner_landlord_name}
                  {property.owner_landlord_email ? ` - ${property.owner_landlord_email}` : ""}
                </p>
              ) : (
                <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
                  No landlord contact on file yet - add one on the property's Access &amp; Contacts tab first.
                </p>
              )}
            </button>
          </div>
          {billToError ? (
            <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
              {billToError}
            </p>
          ) : null}
          <div className="flex justify-end">
            <button onClick={() => setBillToModalOpen(false)} className="px-4 py-2 font-semibold" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
              Close
            </button>
          </div>
        </ThemedModal>
      ) : null}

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
          invalidateKeys={[["invoice", id]]}
        />
      ) : null}

      {jobCard ? (
        <WorkOrderNumberModal
          open={workOrderModalOpen}
          onClose={() => setWorkOrderModalOpen(false)}
          jobCardId={jobCard.id}
          currentValue={jobCard.work_order_number}
          invalidateKeys={[["invoice", id]]}
        />
      ) : null}

      {jobCard ? (
        <ReferralPartnerModal
          open={referralModalOpen}
          onClose={() => setReferralModalOpen(false)}
          table="job_cards"
          recordId={jobCard.id}
          currentValue={jobCard.referral_partner_id}
          invalidateKeys={[["invoice", id]]}
        />
      ) : null}

      <PurchaseOrderNumberModal
        open={poModalOpen}
        onClose={() => setPoModalOpen(false)}
        table="invoices"
        recordId={id!}
        currentValue={data.invoice.po_number}
      />

      <EmailComposeModal
        open={emailModalOpen}
        onClose={() => setEmailModalOpen(false)}
        title="Send invoice"
        defaultTo={invoiceRecipientEmail || recipientOptions[0] || ""}
        defaultSubject={emailDefaults.subject}
        defaultBody={emailDefaults.body}
        defaultAttachments={emailDefaultAttachments}
        recipientOptions={recipientOptions}
        onSend={handleSendEmail}
        sendLabel="Send invoice"
      />

      <SendSmsModal
        open={smsModalOpen}
        onClose={() => setSmsModalOpen(false)}
        title="Send invoice via SMS"
        sendLabel="Send SMS"
        mode="fixed"
        fixedPhone={data.invoice.clients?.phone ?? ""}
        fixedClientId={data.invoice.clients?.id}
        fixedContactName={data.invoice.clients?.name}
        fixedPhoneOptions={smsPhoneOptions}
        defaultBody={smsDefaultBody}
        renderContextBase={smsRenderContext}
        onSend={handleSendSms}
      />
    </div>
  );
}
