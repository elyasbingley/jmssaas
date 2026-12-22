import { CaseStudy } from "../components/CaseStudy";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  averageLabourCostPerHourCents,
  calculateLabour,
  collectRecipientEmails,
  createClientContactSchema,
  createClientSiteSchema,
  createJobCardSchema,
  createJobNoteSchema,
  createTaskSchema,
  formatCentsAsAud,
  lineItemLabourCostCents,
  lineItemMaterialCostCents,
  taskQuadrant,
  type Agency,
  type CalendarEvent,
  type Client,
  type ClientContact,
  type ClientSite,
  type CostOfOpsSettings,
  type EmailAttachment,
  type Invoice,
  type InvoiceLineItem,
  type JobCard,
  type JobFile,
  type JobLifecycleStage,
  type JobNote,
  type LabourCostEntry,
  type LeadSource,
  type LineItemCrewInput,
  type LineItemMaterialInput,
  type Profile,
  type Property,
  type PropertyManager,
  type Quote,
  type QuoteLineItem,
  type PurchaseOrder,
  type ReferralPartner,
  type ReportInstance,
  type ReportTemplate,
  type ServiceCategory,
  type SubcontractorCompany,
  type SubcontractorTrade,
  type Task,
  type TaskQuadrant,
  type TaskStatus,
  type Tenant,
  type PlaceholderContext,
} from "@jmssaas/shared";
import { supabase } from "../lib/supabase";
import { QuadrantBadge } from "../components/tasks/QuadrantBadge";
import { MOVE_TARGETS, patchForQuadrant } from "../components/tasks/matrixHelpers";
import { useAuth } from "../lib/auth-context";
import { flagPhotoForMarketing, unflagPhotoForMarketing } from "../lib/marketing-photo";
import { getErrorMessage } from "../lib/errors";
import { triggerImmediateDispatch } from "../lib/dispatch-now";
import { queueAndSendEmail } from "../lib/send-email";
import { startChannelConversation } from "../lib/channels";
import { formatClientAddress } from "../lib/format";
import { uploadJobPhoto } from "../lib/uploads";
import { pushCalendarEventUpsert } from "../lib/google-calendar-sync";
import { ThemedModal } from "../components/theme/ThemedModal";
import { ThemedFormField, ThemedTextAreaField } from "../components/theme/ThemedFormField";
import { ThemedButton } from "../components/theme/ThemedButton";
import { DeleteJobButton } from "../components/DeleteJobButton";
import { ThemedPanel } from "../components/theme/ThemedPanel";
import { JobSupplierBills } from "../components/JobSupplierBills";
import { ThemedBadge } from "../components/theme/ThemedBadge";
import { CommunicationLog } from "../components/CommunicationLog";
import { EmailComposeModal, type EmailTemplateOption } from "../components/EmailComposeModal";
import { SendSmsModal, type PhoneOption } from "../components/channels/SendSmsModal";
import { QuoteToolsSection } from "../components/quote-tools/QuoteToolsSection";
import { JobMembershipBenefitSection } from "../components/JobMembershipBenefitSection";
import { AssetsSection } from "../components/AssetsSection";
import { RecurringServicesSection } from "../components/RecurringServicesSection";
import { RealEstateAssignmentModal } from "../components/RealEstateAssignmentModal";
import { WorkOrderNumberModal } from "../components/WorkOrderNumberModal";
import { referralPartnerLabel } from "../components/ReferralPartnerModal";
import { LeadSourceModal } from "../components/LeadSourceModal";
import { CallbackJobControl } from "../components/CallbackJobControl";
import { JobTimerButton } from "../components/TimesheetClock";
import { TRADE_LABELS, TIER_LABELS } from "./Subcontractors";

// Same labels/cycle order as mobile's jobs/[id].tsx and desktop's own
// ListView.tsx (Tasks board) - a job-embedded task list stays intentionally
// minimal (title + one-tap status cycle, plus a quadrant badge and a single
// classification select - no due date/priority inline, no drag-and-drop),
// so this doesn't reuse Tasks.tsx's fuller create/edit mutations or the
// Matrix view's own drag/Move-to menu. Quick-add stays unclassified by
// default (the insert below never sets is_urgent/is_important).
const TASK_STATUS_LABELS: Record<TaskStatus, string> = { todo: "To do", in_progress: "In progress", done: "Done" };
const NEXT_TASK_STATUS: Record<TaskStatus, TaskStatus> = { todo: "in_progress", in_progress: "done", done: "todo" };
const TASK_STATUS_COLOR_VAR: Record<TaskStatus, string> = {
  todo: "var(--jms-text-muted)",
  in_progress: "var(--jms-warning)",
  done: "var(--jms-accent)",
};

async function fetchJob(id: string): Promise<JobCard> {
  const { data, error } = await supabase.from("job_cards").select("*").eq("id", id).single();
  if (error) throw error;
  return data as JobCard;
}

// Only for SMS template placeholder rendering ({company_name} etc, same
// as QuoteDetail/InvoiceDetail's own SMS compose) - nothing else on this
// page needed tenant data before now.
async function fetchTenant(tenantId: string): Promise<Tenant> {
  const { data, error } = await supabase.from("tenants").select("*").eq("id", tenantId).single();
  if (error) throw error;
  return data as Tenant;
}

async function fetchClient(clientId: string): Promise<Client> {
  const { data, error } = await supabase.from("clients").select("*").eq("id", clientId).single();
  if (error) throw error;
  return data as Client;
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

function formatSiteAddress(site: Pick<ClientSite, "address_line1" | "address_line2" | "suburb" | "state" | "postcode">): string {
  return [site.address_line1, site.address_line2, [site.suburb, site.state, site.postcode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
}

async function fetchClientContacts(clientId: string): Promise<ClientContact[]> {
  const { data, error } = await supabase.from("client_contacts").select("*").eq("client_id", clientId);
  if (error) throw error;
  return data as ClientContact[];
}

// Every active email template, any trigger - the free-form job email is a
// "pick a starting point or write from scratch" tool, not scoped to one
// automation trigger the way the quote/invoice send buttons are.
async function fetchEmailTemplates(tenantId: string): Promise<EmailTemplateOption[]> {
  const { data, error } = await supabase
    .from("communication_templates")
    .select("id, name, subject, body")
    .eq("tenant_id", tenantId)
    .eq("type", "email")
    .eq("is_active", true)
    .order("name");
  if (error) throw error;
  return (data ?? []).map((t) => ({ id: t.id as string, name: t.name as string, subject: (t.subject as string | null) ?? "", body: t.body as string }));
}

async function fetchAgency(agencyId: string): Promise<Agency> {
  const { data, error } = await supabase.from("agencies").select("*").eq("id", agencyId).single();
  if (error) throw error;
  return data as Agency;
}
async function fetchPropertyManager(id: string): Promise<PropertyManager> {
  const { data, error } = await supabase.from("property_managers").select("*").eq("id", id).single();
  if (error) throw error;
  return data as PropertyManager;
}
async function fetchProperty(id: string): Promise<Property> {
  const { data, error } = await supabase.from("properties").select("*").eq("id", id).single();
  if (error) throw error;
  return data as Property;
}
async function fetchReferralPartner(id: string): Promise<ReferralPartner> {
  const { data, error } = await supabase.from("referral_partners").select("*").eq("id", id).single();
  if (error) throw error;
  return data as ReferralPartner;
}
async function fetchLeadSource(id: string): Promise<LeadSource> {
  const { data, error } = await supabase.from("lead_sources").select("*").eq("id", id).single();
  if (error) throw error;
  return data as LeadSource;
}

async function fetchCategories(): Promise<ServiceCategory[]> {
  const { data, error } = await supabase.from("service_categories").select("*").order("name");
  if (error) throw error;
  return data as ServiceCategory[];
}

async function fetchStages(): Promise<JobLifecycleStage[]> {
  const { data, error } = await supabase.from("job_lifecycle_stages").select("*").order("position");
  if (error) throw error;
  return data as JobLifecycleStage[];
}

// Any profile can be assigned a job - not just role='technician' - so an
// admin who also does field work (common in a small team) can assign
// jobs to themselves too, not only to technician accounts.
async function fetchTechnicians(): Promise<Profile[]> {
  const { data, error } = await supabase.from("profiles").select("*").order("full_name");
  if (error) throw error;
  return data as Profile[];
}

async function fetchNotes(jobId: string): Promise<JobNote[]> {
  const { data, error } = await supabase
    .from("job_notes")
    .select("*")
    .eq("job_card_id", jobId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as JobNote[];
}

async function fetchLinkedQuotes(jobId: string): Promise<Quote[]> {
  const { data, error } = await supabase.from("quotes").select("*").eq("job_card_id", jobId);
  if (error) throw error;
  return data as Quote[];
}

async function fetchLinkedInvoices(jobId: string): Promise<Invoice[]> {
  const { data, error } = await supabase.from("invoices").select("*").eq("job_card_id", jobId);
  if (error) throw error;
  return data as Invoice[];
}

async function fetchQuoteLineItems(quoteIds: string[]): Promise<QuoteLineItem[]> {
  if (quoteIds.length === 0) return [];
  const { data, error } = await supabase.from("quote_line_items").select("*").in("quote_id", quoteIds).eq("in_quote_total", true);
  if (error) throw error;
  return data as QuoteLineItem[];
}

async function fetchInvoiceLineItems(invoiceIds: string[]): Promise<InvoiceLineItem[]> {
  if (invoiceIds.length === 0) return [];
  const { data, error } = await supabase.from("invoice_line_items").select("*").in("invoice_id", invoiceIds);
  if (error) throw error;
  return data as InvoiceLineItem[];
}
// crew/materials live in their own child tables (line_item_rework_schema
// migration) rather than as columns on quote_line_items/invoice_line_items
// itself - see desktop JobCosting.tsx's identical fetch functions for why.
async function fetchQuoteLineItemCrew(lineItemIds: string[]): Promise<(LineItemCrewInput & { quote_line_item_id: string })[]> {
  if (lineItemIds.length === 0) return [];
  const { data, error } = await supabase.from("quote_line_item_crew").select("*").in("quote_line_item_id", lineItemIds);
  if (error) throw error;
  return data as (LineItemCrewInput & { quote_line_item_id: string })[];
}
async function fetchQuoteLineItemMaterials(lineItemIds: string[]): Promise<(LineItemMaterialInput & { quote_line_item_id: string })[]> {
  if (lineItemIds.length === 0) return [];
  const { data, error } = await supabase.from("quote_line_item_materials").select("*").in("quote_line_item_id", lineItemIds);
  if (error) throw error;
  return data as (LineItemMaterialInput & { quote_line_item_id: string })[];
}
async function fetchInvoiceLineItemCrew(lineItemIds: string[]): Promise<(LineItemCrewInput & { invoice_line_item_id: string })[]> {
  if (lineItemIds.length === 0) return [];
  const { data, error } = await supabase.from("invoice_line_item_crew").select("*").in("invoice_line_item_id", lineItemIds);
  if (error) throw error;
  return data as (LineItemCrewInput & { invoice_line_item_id: string })[];
}
async function fetchInvoiceLineItemMaterials(
  lineItemIds: string[]
): Promise<(LineItemMaterialInput & { invoice_line_item_id: string })[]> {
  if (lineItemIds.length === 0) return [];
  const { data, error } = await supabase.from("invoice_line_item_materials").select("*").in("invoice_line_item_id", lineItemIds);
  if (error) throw error;
  return data as (LineItemMaterialInput & { invoice_line_item_id: string })[];
}
async function fetchCostOfOpsSettings(): Promise<CostOfOpsSettings | null> {
  const { data, error } = await supabase.from("cost_of_ops_settings").select("*").maybeSingle();
  if (error) throw error;
  return data as CostOfOpsSettings | null;
}
async function fetchLabourCostEntries(): Promise<LabourCostEntry[]> {
  const { data, error } = await supabase.from("labour_cost_entries").select("*");
  if (error) throw error;
  return data as LabourCostEntry[];
}
function groupById<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!map.has(id)) map.set(id, []);
    map.get(id)!.push(row);
  }
  return map;
}

async function fetchFiles(jobId: string): Promise<JobFile[]> {
  const { data, error } = await supabase
    .from("job_files")
    .select("*")
    .eq("job_card_id", jobId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as JobFile[];
}

// Bucket is private (see supabase/migrations/20260720000300_storage.sql) -
// a short-lived signed URL is the correct way to view an already-uploaded
// photo here, not a public URL. Desktop only ever views these - capturing
// new ones from a webcam isn't in scope (see docs/SETUP.md).
async function fetchFileUrls(files: JobFile[]): Promise<Record<string, string>> {
  const entries = await Promise.all(
    files.map(async (f) => {
      const { data } = await supabase.storage.from("job-files").createSignedUrl(f.storage_path, 3600);
      return [f.id, data?.signedUrl ?? ""] as const;
    })
  );
  return Object.fromEntries(entries);
}

async function fetchLinkedReports(jobId: string): Promise<ReportInstance[]> {
  const { data, error } = await supabase
    .from("report_instances")
    .select("*")
    .eq("job_card_id", jobId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as ReportInstance[];
}
async function fetchUnlinkedReports(): Promise<ReportInstance[]> {
  const { data, error } = await supabase.from("report_instances").select("*").is("job_card_id", null).order("created_at", { ascending: false });
  if (error) throw error;
  return data as ReportInstance[];
}
async function fetchActiveReportTemplates(): Promise<ReportTemplate[]> {
  const { data, error } = await supabase.from("report_templates").select("*").eq("is_active", true).order("title");
  if (error) throw error;
  return data as ReportTemplate[];
}
async function fetchAllReportTemplates(): Promise<ReportTemplate[]> {
  const { data, error } = await supabase.from("report_templates").select("*");
  if (error) throw error;
  return data as ReportTemplate[];
}

async function fetchJobTasks(jobId: string): Promise<Task[]> {
  const { data, error } = await supabase
    .from("tasks")
    .select("*")
    .eq("job_card_id", jobId)
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as Task[];
}

// Only events still in the future (end_at hasn't passed) - a job that's
// been scheduled and completed already doesn't need its past bookings
// cluttering this list, same filter as mobile's own upcomingBookings query.
async function fetchUpcomingBookings(jobId: string): Promise<CalendarEvent[]> {
  const { data, error } = await supabase
    .from("calendar_events")
    .select("*")
    .eq("job_card_id", jobId)
    .gte("end_at", new Date().toISOString())
    .order("start_at", { ascending: true });
  if (error) throw error;
  return data as CalendarEvent[];
}

async function fetchLinkedPurchaseOrders(jobId: string): Promise<PurchaseOrder[]> {
  const { data, error } = await supabase.from("purchase_orders").select("*").eq("job_card_id", jobId).order("created_at", { ascending: false });
  if (error) throw error;
  return data as PurchaseOrder[];
}
async function fetchSubcontractors(): Promise<SubcontractorCompany[]> {
  const { data, error } = await supabase.from("subcontractor_companies").select("*").order("preference_tier").order("company_name");
  if (error) throw error;
  return data as SubcontractorCompany[];
}

export default function JobDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile, isAdmin } = useAuth();
  const queryClient = useQueryClient();

  const { data: job } = useQuery({ queryKey: ["job", id], queryFn: () => fetchJob(id!), enabled: !!id });
  const { data: tenant } = useQuery({
    queryKey: ["tenant", profile?.tenant_id],
    queryFn: () => fetchTenant(profile!.tenant_id),
    enabled: !!profile,
  });
  const { data: client } = useQuery({
    queryKey: ["client", job?.client_id],
    queryFn: () => fetchClient(job!.client_id),
    enabled: !!job,
  });
  const { data: clientSites, isFetching: clientSitesFetching } = useQuery({
    queryKey: ["client-sites", job?.client_id],
    queryFn: () => fetchClientSites(job!.client_id),
    enabled: !!job,
  });
  const { data: clientContacts } = useQuery({
    queryKey: ["client-contacts", job?.client_id],
    queryFn: () => fetchClientContacts(job!.client_id),
    enabled: !!job,
  });

  // A second contact on this job's client (a second homeowner, tenant,
  // foreman...) - same client_contacts table the Client Detail page's own
  // Contacts section uses. Add-only from here (no inline edit), same as
  // mobile - open the client for the full edit/primary flow.
  const [contactName, setContactName] = useState("");
  const [contactRole, setContactRole] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactError, setContactError] = useState<string | null>(null);

  const addContact = useMutation({
    mutationFn: async () => {
      const result = createClientContactSchema.safeParse({
        client_id: job?.client_id,
        name: contactName,
        role: contactRole,
        email: contactEmail,
        phone: contactPhone,
        is_primary: false,
      });
      if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid contact");
      if (!profile) throw new Error("Not signed in");
      const { error } = await supabase.from("client_contacts").insert({
        tenant_id: profile.tenant_id,
        client_id: result.data.client_id,
        name: result.data.name,
        role: result.data.role || null,
        email: result.data.email || null,
        phone: result.data.phone || null,
        is_primary: false,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["client-contacts", job?.client_id] });
      setContactName("");
      setContactRole("");
      setContactPhone("");
      setContactEmail("");
      setContactError(null);
    },
    onError: (e) => setContactError(getErrorMessage(e, "Failed to add contact")),
  });

  const removeContact = useMutation({
    mutationFn: async (contactId: string) => {
      const { error } = await supabase.from("client_contacts").delete().eq("id", contactId);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["client-contacts", job?.client_id] }),
  });
  const { data: emailTemplates } = useQuery({
    queryKey: ["email-templates", profile?.tenant_id],
    queryFn: () => fetchEmailTemplates(profile!.tenant_id),
    enabled: !!profile,
  });
  const { data: agency } = useQuery({
    queryKey: ["agency", job?.agency_id],
    queryFn: () => fetchAgency(job!.agency_id!),
    enabled: !!job?.agency_id,
  });
  const { data: propertyManager } = useQuery({
    queryKey: ["property-manager", job?.property_manager_id],
    queryFn: () => fetchPropertyManager(job!.property_manager_id!),
    enabled: !!job?.property_manager_id,
  });
  const { data: property } = useQuery({
    queryKey: ["property", job?.property_id],
    queryFn: () => fetchProperty(job!.property_id!),
    enabled: !!job?.property_id,
  });
  const { data: referralPartner } = useQuery({
    queryKey: ["referral-partner", job?.referral_partner_id],
    queryFn: () => fetchReferralPartner(job!.referral_partner_id!),
    enabled: !!job?.referral_partner_id,
  });
  const { data: leadSource } = useQuery({
    queryKey: ["lead-source", job?.lead_source_id],
    queryFn: () => fetchLeadSource(job!.lead_source_id!),
    enabled: !!job?.lead_source_id,
  });
  const { data: categories } = useQuery({ queryKey: ["service-categories"], queryFn: fetchCategories });
  const { data: stages } = useQuery({ queryKey: ["job-lifecycle-stages"], queryFn: fetchStages });
  const { data: technicians } = useQuery({ queryKey: ["technicians"], queryFn: fetchTechnicians });
  const notesQuery = useQuery({
    queryKey: ["job-notes", id],
    queryFn: () => fetchNotes(id!),
    enabled: !!id,
    refetchInterval: 30_000,
  });
  const notes = notesQuery.data;
  const { data: linkedQuotes } = useQuery({
    queryKey: ["job-quotes", id],
    queryFn: () => fetchLinkedQuotes(id!),
    enabled: !!id,
  });
  const { data: linkedInvoices } = useQuery({
    queryKey: ["job-invoices", id],
    queryFn: () => fetchLinkedInvoices(id!),
    enabled: !!id,
  });
  const quoteIds = (linkedQuotes ?? []).map((q) => q.id);
  const invoiceIds = (linkedInvoices ?? []).map((inv) => inv.id);
  const { data: quoteLineItems } = useQuery({
    queryKey: ["job-quote-line-items", quoteIds.join(",")],
    queryFn: () => fetchQuoteLineItems(quoteIds),
    enabled: !!linkedQuotes,
  });
  const { data: invoiceLineItems } = useQuery({
    queryKey: ["job-invoice-line-items", invoiceIds.join(",")],
    queryFn: () => fetchInvoiceLineItems(invoiceIds),
    enabled: !!linkedInvoices,
  });
  const quoteLineItemIds = (quoteLineItems ?? []).map((i) => i.id);
  const invoiceLineItemIds = (invoiceLineItems ?? []).map((i) => i.id);
  const { data: quoteLineItemCrew } = useQuery({
    queryKey: ["job-quote-line-item-crew", quoteLineItemIds.join(",")],
    queryFn: () => fetchQuoteLineItemCrew(quoteLineItemIds),
    enabled: !!quoteLineItems,
  });
  const { data: quoteLineItemMaterials } = useQuery({
    queryKey: ["job-quote-line-item-materials", quoteLineItemIds.join(",")],
    queryFn: () => fetchQuoteLineItemMaterials(quoteLineItemIds),
    enabled: !!quoteLineItems,
  });
  const { data: invoiceLineItemCrew } = useQuery({
    queryKey: ["job-invoice-line-item-crew", invoiceLineItemIds.join(",")],
    queryFn: () => fetchInvoiceLineItemCrew(invoiceLineItemIds),
    enabled: !!invoiceLineItems,
  });
  const { data: invoiceLineItemMaterials } = useQuery({
    queryKey: ["job-invoice-line-item-materials", invoiceLineItemIds.join(",")],
    queryFn: () => fetchInvoiceLineItemMaterials(invoiceLineItemIds),
    enabled: !!invoiceLineItems,
  });
  const { data: costOfOpsSettings } = useQuery({ queryKey: ["job-cost-of-ops-settings"], queryFn: fetchCostOfOpsSettings });
  const { data: labourCostEntries } = useQuery({ queryKey: ["job-labour-cost-entries"], queryFn: fetchLabourCostEntries });
  // Tenant's own true labour cost ($/hr, from Cost of Ops' Labour roster),
  // not whatever rate a legacy line was priced at - same reasoning as
  // JobCosting.tsx's identical trueLabourRateCents. This per-job costing
  // section never got that fix when JobCosting.tsx did (PR #22) - it was
  // still costing every legacy line at its own quoted rate, same bug the
  // cross-job report originally had.
  const trueLabourRateCents = useMemo(() => {
    if (!costOfOpsSettings || !labourCostEntries) return 0;
    return averageLabourCostPerHourCents(calculateLabour(labourCostEntries, costOfOpsSettings));
  }, [costOfOpsSettings, labourCostEntries]);
  const filesQuery = useQuery({
    queryKey: ["job-files", id],
    queryFn: () => fetchFiles(id!),
    enabled: !!id,
    refetchInterval: 30_000,
  });
  const files = filesQuery.data;
  const urlsQuery = useQuery({
    queryKey: ["job-file-urls", id, files?.map((f) => f.id).join(",")],
    queryFn: () => fetchFileUrls(files!),
    enabled: !!files && files.length > 0,
    // Storage can finish after the database row arrives. Links expire after an hour.
    refetchInterval: ({ state }) =>
      state.error || Object.values(state.data ?? {}).some(url => !url) ? 30_000 : 50 * 60_000,
  });
  const fileUrls = urlsQuery.data;

  const { data: jobTasks } = useQuery({ queryKey: ["job-tasks", id], queryFn: () => fetchJobTasks(id!), enabled: !!id });
  const [taskTitle, setTaskTitle] = useState("");
  const [taskError, setTaskError] = useState<string | null>(null);

  const addTask = useMutation({
    mutationFn: async () => {
      const result = createTaskSchema.safeParse({ title: taskTitle, job_card_id: id });
      if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid task");
      if (!profile) throw new Error("Not signed in");
      const { error } = await supabase.from("tasks").insert({
        tenant_id: profile.tenant_id,
        job_card_id: id,
        title: result.data.title,
        status: "todo",
        created_by: profile.id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job-tasks", id] });
      setTaskTitle("");
      setTaskError(null);
    },
    onError: (e) => setTaskError(getErrorMessage(e, "Failed to add task")),
  });

  const cycleTaskStatus = useMutation({
    mutationFn: async (task: Task) => {
      const { error } = await supabase.from("tasks").update({ status: NEXT_TASK_STATUS[task.status] }).eq("id", task.id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["job-tasks", id] }),
  });

  const updateTaskQuadrant = useMutation({
    mutationFn: async ({ taskId, quadrant }: { taskId: string; quadrant: TaskQuadrant }) => {
      const { error } = await supabase.from("tasks").update(patchForQuadrant(quadrant)).eq("id", taskId);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["job-tasks", id] }),
  });

  const { data: upcomingBookings } = useQuery({
    queryKey: ["job-upcoming-bookings", id],
    queryFn: () => fetchUpcomingBookings(id!),
    enabled: !!id,
  });

  const updateJob = useMutation({
    mutationFn: async (patch: Partial<JobCard>) => {
      const { error } = await supabase.from("job_cards").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job", id] });
      queryClient.invalidateQueries({ queryKey: ["jobs"] });
    },
  });

  // "+ Add to calendar" - previously the only way to get a job onto the
  // calendar was dragging its Dispatch board card onto a technician's
  // timeline slot (see Dispatch.tsx's own scheduleJob mutation, which
  // this mirrors); there was no way to do it from the job's own page at
  // all. Deliberately a minimal date/time/technician form rather than
  // reusing the full CalendarEventEditor (recurrence, guests, category
  // override) - "quickly schedule this job" doesn't need any of
  // that, and this job already has its own separate Category/Stage/
  // Technician card above for everything else.
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleStartTime, setScheduleStartTime] = useState("09:00");
  const [scheduleEndTime, setScheduleEndTime] = useState("10:00");
  const [scheduleTechnicianId, setScheduleTechnicianId] = useState("");
  // null = untouched, so the booking follows the job card's own address
  // (including one still loading when the form opens); a string = typed over.
  const [scheduleLocation, setScheduleLocation] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  const openScheduleModal = () => {
    const today = new Date();
    setScheduleDate(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`);
    setScheduleStartTime("09:00");
    setScheduleEndTime("10:00");
    setScheduleTechnicianId(job?.assigned_technician_id ?? "");
    setScheduleLocation(null);
    setScheduleError(null);
    setScheduleModalOpen(true);
  };

  const scheduleToCalendar = useMutation({
    mutationFn: async (location: string) => {
      if (!job || !profile) throw new Error("Not signed in");
      if (!scheduleDate || !scheduleStartTime || !scheduleEndTime) throw new Error("Pick a date and time");
      const start = new Date(`${scheduleDate}T${scheduleStartTime}:00`);
      const end = new Date(`${scheduleDate}T${scheduleEndTime}:00`);
      if (end <= start) throw new Error("End time must be after start time");

      const { data: insertedEvent, error: eventError } = await supabase
        .from("calendar_events")
        .insert({
          tenant_id: job.tenant_id,
          title: job.title,
          location: location.trim() || null,
          start_at: start.toISOString(),
          end_at: end.toISOString(),
          all_day: false,
          job_card_id: job.id,
          created_by: profile.id,
        })
        .select("id")
        .single();
      if (eventError) throw eventError;

      if (scheduleTechnicianId && scheduleTechnicianId !== job.assigned_technician_id) {
        const { error: jobError } = await supabase.from("job_cards").update({ assigned_technician_id: scheduleTechnicianId }).eq("id", job.id);
        if (jobError) throw jobError;
      }

      // Must come after the job_cards write above lands, same ordering
      // Dispatch.tsx's own scheduleJob mutation relies on, so the push
      // resolves the assignee's fresh (not stale) technician.
      await pushCalendarEventUpsert(insertedEvent.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job", id] });
      queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
      queryClient.invalidateQueries({ queryKey: ["job-upcoming-bookings", id] });
      setScheduleModalOpen(false);
    },
    onError: (e) => setScheduleError(getErrorMessage(e, "Failed to add to calendar")),
  });

  const [reviewRequestResult, setReviewRequestResult] = useState<string | null>(null);
  const [reviewRequestError, setReviewRequestError] = useState<string | null>(null);

  // Manual only, by a plain button below - this used to auto-prompt on
  // entering a closed lifecycle stage (same moment apps/mobile jobs/[id].tsx
  // used to as well), but that auto-send behaviour is being reworked, so
  // both platforms now leave it entirely up to the user to tap Send. No
  // {tech_first_name}/{eta_minutes} placeholder rendering needed here
  // (unlike an On The Way message) - job_review_request has no schedule
  // context, so the template body/subject go through as-is for the
  // dispatcher to resolve the rest of its tokens server-side.
  const queueReviewRequest = useMutation({
    mutationFn: async () => {
      if (!profile || !client) throw new Error("Not signed in");
      const { data: rule } = await supabase
        .from("communication_rules")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .eq("trigger_key", "job_review_request")
        .maybeSingle();
      if (!rule || !rule.is_enabled) {
        throw new Error("The 'Review request' message is turned off in Settings > Automation & Messaging");
      }

      const { data: templates } = await supabase
        .from("communication_templates")
        .select("*")
        .eq("tenant_id", profile.tenant_id)
        .eq("trigger_key", "job_review_request")
        .eq("is_active", true);
      const matching = (templates ?? []).filter((t) => rule.channel === "both" || rule.channel === t.type);
      if (matching.length === 0) throw new Error("No active 'Review request' message template found");

      let anySent = false;
      for (const template of matching) {
        const recipient = template.type === "sms" ? (client.phone ?? "") : (client.email ?? "");
        const { data: row, error } = await supabase
          .from("scheduled_communications")
          .insert({
            tenant_id: profile.tenant_id,
            entity_type: "job",
            entity_id: id,
            trigger_key: "job_review_request",
            template_id: template.id,
            channel: template.type,
            recipient_phone_or_email: recipient,
            rendered_subject: template.subject,
            rendered_body: template.body,
            scheduled_for: new Date().toISOString(),
            status: "pending",
          })
          .select("id")
          .single();
        if (error) throw error;
        if (await triggerImmediateDispatch(row.id)) anySent = true;
      }
      return anySent;
    },
    onSuccess: (anySent) => {
      queryClient.invalidateQueries({ queryKey: ["communication-log"] });
      setReviewRequestError(null);
      setReviewRequestResult(anySent ? "The review request has been sent." : "The review request is queued and will send shortly.");
      setTimeout(() => setReviewRequestResult(null), 5000);
    },
    onError: (e) => setReviewRequestError(getErrorMessage(e, "Failed to queue review request")),
  });

  const handleStageChange = (nextStageId: string) => {
    updateJob.mutate({ lifecycle_stage_id: nextStageId || null });
  };

  const { data: linkedReports } = useQuery({
    queryKey: ["job-reports", id],
    queryFn: () => fetchLinkedReports(id!),
    enabled: !!id,
  });
  const { data: activeReportTemplates } = useQuery({ queryKey: ["report-templates", "active"], queryFn: fetchActiveReportTemplates });
  const { data: allReportTemplates } = useQuery({ queryKey: ["report-templates", "all"], queryFn: fetchAllReportTemplates });

  const { data: linkedPurchaseOrders } = useQuery({
    queryKey: ["job-purchase-orders", id],
    queryFn: () => fetchLinkedPurchaseOrders(id!),
    enabled: !!id,
  });
  const { data: allSubcontractors } = useQuery({ queryKey: ["subcontractors"], queryFn: fetchSubcontractors });
  const [assignSubModalOpen, setAssignSubModalOpen] = useState(false);
  const [assignSubTradeFilter, setAssignSubTradeFilter] = useState<SubcontractorTrade | "">("");

  const [createReportModalOpen, setCreateReportModalOpen] = useState(false);
  const [createReportSearch, setCreateReportSearch] = useState("");
  const [createReportError, setCreateReportError] = useState<string | null>(null);

  const startReportForJob = async (templateId: string) => {
    if (!profile || !job) return;
    setCreateReportError(null);
    const { data, error } = await supabase
      .from("report_instances")
      .insert({
        tenant_id: profile.tenant_id,
        template_id: templateId,
        job_card_id: job.id,
        client_id: job.client_id,
        created_by: profile.id,
        status: "draft",
      })
      .select("id")
      .single();
    if (error) {
      setCreateReportError(getErrorMessage(error, "Failed to start report"));
      return;
    }
    navigate(`/reports/instances/${data.id}`);
  };

  const [linkReportModalOpen, setLinkReportModalOpen] = useState(false);
  const { data: unlinkedReports } = useQuery({
    queryKey: ["report-instances", "unlinked"],
    queryFn: fetchUnlinkedReports,
    enabled: linkReportModalOpen,
  });
  const [linkReportError, setLinkReportError] = useState<string | null>(null);

  const linkExistingReport = useMutation({
    mutationFn: async (reportId: string) => {
      if (!job) throw new Error("Job not loaded");
      const { error } = await supabase.from("report_instances").update({ job_card_id: job.id, client_id: job.client_id }).eq("id", reportId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job-reports", id] });
      queryClient.invalidateQueries({ queryKey: ["report-instances", "unlinked"] });
      setLinkReportModalOpen(false);
    },
    onError: (e) => setLinkReportError(getErrorMessage(e, "Failed to link report")),
  });

  const [photoError, setPhotoError] = useState<string | null>(null);

  // Despite the name (kept for the storage_path convention/RLS policies -
  // see uploadJobPhoto's own comment), this has never actually been
  // restricted to images at the storage/DB layer - job_files has always
  // stored mime_type/size_bytes generically. The upload input below used
  // to hardcode accept="image/*" though, which was the entire "no way to
  // upload files" gap - fixed by dropping that restriction and rendering
  // non-image files as a name+icon tile instead of an <img> below.
  const uploadFiles = useMutation({
    mutationFn: async (fileList: FileList) => {
      if (!profile) throw new Error("Not signed in");
      // Sequential, not Promise.all - keeps upload order predictable and
      // avoids hammering Storage with a burst of concurrent PUTs for a
      // multi-select of, say, 20 files.
      for (const file of Array.from(fileList)) {
        await uploadJobPhoto({ tenantId: profile.tenant_id, jobCardId: id!, uploadedBy: profile.id, file });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job-files", id] });
      setPhotoError(null);
    },
    onError: (e) => setPhotoError(getErrorMessage(e, "Failed to upload file")),
  });

  // Admin-only, matching the RLS delete policies on both the storage
  // object ("job-files: admin deletes") and the job_files row ("job_files:
  // admin deletes") - a non-admin's delete would just fail RLS, so the
  // button itself is admin-gated below rather than showing a control that
  // silently errors for everyone else.
  const deleteFile = useMutation({
    mutationFn: async (file: JobFile) => {
      const { error: storageError } = await supabase.storage.from("job-files").remove([file.storage_path]);
      if (storageError) throw storageError;
      const { error: rowError } = await supabase.from("job_files").delete().eq("id", file.id);
      if (rowError) throw rowError;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job-files", id] });
      setPhotoError(null);
    },
    onError: (e) => setPhotoError(getErrorMessage(e, "Failed to delete file")),
  });

  // "OK for marketing" (Google Business Profile posting): makes the
  // stripped public copy and flags the photo, or undoes it.
  const toggleMarketing = useMutation({
    mutationFn: async (file: JobFile) => {
      if (!profile) throw new Error("Not signed in");
      if (file.marketing_ok) await unflagPhotoForMarketing({ tenantId: profile.tenant_id, jobFileId: file.id, usedInPost: !!file.used_in_post_id });
      else await flagPhotoForMarketing({ tenantId: profile.tenant_id, jobFileId: file.id, storagePath: file.storage_path });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job-files", id] });
      setPhotoError(null);
    },
    onError: (e) => setPhotoError(getErrorMessage(e, "Couldn't change the marketing setting")),
  });

  // "Mark all for marketing": flags every photo on the job that isn't
  // already, one at a time, so the ones not wanted can be unticked after.
  const [markAllProgress, setMarkAllProgress] = useState<string | null>(null);
  const unflaggedPhotos = (files ?? []).filter((f) => !f.marketing_ok && isPhotoFile(f));
  const markAllMarketing = useMutation({
    mutationFn: async () => {
      if (!profile) throw new Error("Not signed in");
      const todo = unflaggedPhotos;
      let failed = 0;
      for (let i = 0; i < todo.length; i++) {
        setMarkAllProgress(`${i + 1} of ${todo.length}`);
        try {
          await flagPhotoForMarketing({ tenantId: profile.tenant_id, jobFileId: todo[i]!.id, storagePath: todo[i]!.storage_path });
        } catch {
          failed++;
        }
        void queryClient.invalidateQueries({ queryKey: ["job-files", id] });
      }
      if (failed) throw new Error(`${failed} of ${todo.length} photo${todo.length === 1 ? "" : "s"} couldn't be marked. Try them one at a time.`);
    },
    onSuccess: () => setPhotoError(null),
    onError: (e) => setPhotoError(getErrorMessage(e, "Couldn't mark the photos")),
    onSettled: () => {
      setMarkAllProgress(null);
      void queryClient.invalidateQueries({ queryKey: ["job-files", id] });
    },
  });

  const [noteBody, setNoteBody] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);

  const addNote = useMutation({
    mutationFn: async () => {
      const result = createJobNoteSchema.safeParse({ job_card_id: id, body: noteBody });
      if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid note");
      if (!profile) throw new Error("Not signed in");

      const { error } = await supabase.from("job_notes").insert({
        tenant_id: profile.tenant_id,
        job_card_id: id,
        author_id: profile.id,
        body: result.data.body,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job-notes", id] });
      setNoteBody("");
      setNoteError(null);
    },
    onError: (e) => setNoteError(getErrorMessage(e, "Failed to add note")),
  });

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteBody, setEditingNoteBody] = useState("");
  const [editNoteError, setEditNoteError] = useState<string | null>(null);

  const startEditNote = (note: JobNote) => {
    setEditingNoteId(note.id);
    setEditingNoteBody(note.body);
    setEditNoteError(null);
  };

  const updateNote = useMutation({
    mutationFn: async () => {
      if (!editingNoteId) return;
      const result = createJobNoteSchema.safeParse({ job_card_id: id, body: editingNoteBody });
      if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid note");
      const { error } = await supabase.from("job_notes").update({ body: result.data.body }).eq("id", editingNoteId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job-notes", id] });
      setEditingNoteId(null);
    },
    onError: (e) => setEditNoteError(getErrorMessage(e, "Failed to save note")),
  });

  // --- Job address (client_sites.site_id) + WorkDrive link ---
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [addressSiteChoice, setAddressSiteChoice] = useState<string>("");
  const [newAddressForm, setNewAddressForm] = useState({ label: "", address_line1: "", address_line2: "", suburb: "", state: "", postcode: "" });
  const [addressError, setAddressError] = useState<string | null>(null);

  const openAddressModal = () => {
    setAddressSiteChoice(job?.site_id ?? "");
    setNewAddressForm({ label: "", address_line1: "", address_line2: "", suburb: "", state: "", postcode: "" });
    setAddressError(null);
    setAddressModalOpen(true);
  };

  const updateJobSite = useMutation({
    mutationFn: async () => {
      if (!profile || !job || !client) throw new Error("Not signed in");
      let siteId: string | null = addressSiteChoice && addressSiteChoice !== "new" ? addressSiteChoice : null;
      if (addressSiteChoice === "new") {
        const result = createClientSiteSchema.safeParse({ ...newAddressForm, client_id: client.id });
        if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Enter a valid address");
        const { data: newSite, error: siteError } = await supabase
          .from("client_sites")
          .insert({
            tenant_id: profile.tenant_id,
            client_id: client.id,
            label: result.data.label || null,
            address_line1: result.data.address_line1,
            address_line2: result.data.address_line2 || null,
            suburb: result.data.suburb,
            state: result.data.state,
            postcode: result.data.postcode,
          })
          .select("id")
          .single();
        if (siteError) throw siteError;
        siteId = newSite.id as string;
      }
      const { error } = await supabase.from("job_cards").update({ site_id: siteId }).eq("id", job.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job", id] });
      queryClient.invalidateQueries({ queryKey: ["client-sites", job?.client_id] });
      setAddressModalOpen(false);
    },
    onError: (e) => setAddressError(getErrorMessage(e, "Failed to update address")),
  });

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const saveEdit = useMutation({
    mutationFn: async () => {
      if (!job) throw new Error("Job not loaded");
      const result = createJobCardSchema.safeParse({
        client_id: job.client_id,
        title: editTitle,
        description: editDescription,
      });
      if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid job");
      const { error } = await supabase
        .from("job_cards")
        .update({ title: result.data.title, description: result.data.description || null })
        .eq("id", job.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job", id] });
      queryClient.invalidateQueries({ queryKey: ["jobs"] });
      setEditModalOpen(false);
    },
    onError: (e) => setEditError(getErrorMessage(e, "Failed to save")),
  });

  const [workdriveModalOpen, setWorkdriveModalOpen] = useState(false);
  const [workdriveInput, setWorkdriveInput] = useState("");
  const [workdriveError, setWorkdriveError] = useState<string | null>(null);

  const saveWorkdrive = useMutation({
    mutationFn: async () => {
      if (!job) throw new Error("Job not loaded");
      const { error } = await supabase.from("job_cards").update({ workdrive_url: workdriveInput || null }).eq("id", job.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job", id] });
      setWorkdriveModalOpen(false);
    },
    onError: (e) => setWorkdriveError(getErrorMessage(e, "Failed to save WorkDrive link")),
  });

  const [realEstateModalOpen, setRealEstateModalOpen] = useState(false);
  const [workOrderModalOpen, setWorkOrderModalOpen] = useState(false);
  const [leadSourceModalOpen, setLeadSourceModalOpen] = useState(false);

  // Free-form job card email - similar to ServiceM8's per-job "Email"
  // button: pick a template (or write from scratch), review/edit the body,
  // choose to/cc/bcc, send. Uses entity_type 'job' with its own trigger_key
  // ('manual_email') so it's distinguishable from templated automation in
  // the Communication Log, and goes through the same queueAndSendEmail
  // helper as the quote/invoice composer.
  const [jobEmailModalOpen, setJobEmailModalOpen] = useState(false);
  const [jobEmailError, setJobEmailError] = useState<string | null>(null);
  const [jobEmailResult, setJobEmailResult] = useState<string | null>(null);

  const handleSendJobEmail = async (payload: { to: string; cc: string; bcc: string; subject: string; body: string; attachments: EmailAttachment[] }) => {
    if (!profile || !job) throw new Error("Not signed in");
    const wasSent = await queueAndSendEmail({
      tenantId: profile.tenant_id,
      entityType: "job",
      entityId: job.id,
      triggerKey: "manual_email",
      ...payload,
    });
    queryClient.invalidateQueries({ queryKey: ["communication-log"] });
    setJobEmailError(null);
    setJobEmailResult(wasSent ? "Email sent." : "Email queued and will send shortly.");
    setTimeout(() => setJobEmailResult(null), 5000);
  };

  // Free-form job card SMS - same Channels/Twilio send path as
  // QuoteDetail/InvoiceDetail's own "Send via SMS" (startChannelConversation,
  // not scheduled_communications), so it starts/continues a Channels
  // conversation thread with the client rather than appearing in this job's
  // own Communication Log (that log is scheduled_communications-only - see
  // CommunicationLog.tsx). Mirrors mobile's job card SMS button, which
  // already went through this same path.
  const [jobSmsModalOpen, setJobSmsModalOpen] = useState(false);
  const [jobSmsError, setJobSmsError] = useState<string | null>(null);
  const [jobSmsResult, setJobSmsResult] = useState<string | null>(null);

  const handleSendJobSms = async (payload: { phone: string; body: string; clientId?: string; contactName?: string }) => {
    await startChannelConversation({
      channelType: "sms",
      toPhone: payload.phone,
      body: payload.body,
      clientId: payload.clientId,
      contactName: payload.contactName,
    });
    setJobSmsError(null);
    setJobSmsResult("SMS sent.");
    setTimeout(() => setJobSmsResult(null), 5000);
  };

  if (!job) {
    return (
      <div className="p-8" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)", fontFamily: "var(--jms-font)" }}>
        Loading...
      </div>
    );
  }

  const jobSite = (clientSites ?? []).find((s) => s.id === job.site_id) ?? null;
  const address = jobSite ? formatSiteAddress(jobSite) : client ? formatClientAddress(client) : null;
  // A chosen site that can't be found (still loading, or just added) must not
  // fall back to the client's main address on a booking - that would send
  // someone to the wrong place.
  const jobSiteUnresolved = !!job.site_id && !jobSite;
  const bookingAddressLoading = jobSiteUnresolved ? clientSitesFetching : !client;
  const bookingLocation = scheduleLocation ?? (jobSiteUnresolved ? "" : address ?? "");
  const streetAddress = jobSite ? jobSite.address_line1 : (client?.address_line1 ?? null);
  const jobRecipientOptions = collectRecipientEmails({
    clientEmail: client?.email,
    contactEmails: (clientContacts ?? []).map((c) => c.email),
    freeText: [job.description, ...(notes ?? []).map((n) => n.body)],
  });
  const jobSmsPhoneOptions: PhoneOption[] = (clientContacts ?? [])
    .filter((c) => !!c.phone)
    .map((c) => ({ label: `${c.name} (${c.phone})`, value: c.phone as string }));
  const jobSmsRenderContext: PlaceholderContext = {
    company: tenant
      ? {
          name: tenant.name,
          phone: tenant.phone,
          email: tenant.email,
          bank_account_name: tenant.bank_account_name,
          bank_bsb: tenant.bank_bsb,
          bank_account_number: tenant.bank_account_number,
          google_review_link: tenant.google_review_link,
        }
      : undefined,
    client: client ? { name: client.name, first_name: client.first_name, phone: client.phone, email: client.email } : undefined,
    job: { number: job.number, title: job.title, site_address: address, site_street_address: streetAddress },
  };

  // Per-job costing breakdown - same math as JobCosting.tsx's cross-job
  // report, just scoped to this one job instead of every job at once. A
  // quote that's since been converted to an invoice (invoices.quote_id
  // points back at it) stays linked to the job as BOTH rows, so summing
  // every linked quote and every linked invoice would double count its
  // labour/material/charged - the invoice wins once converted. A void
  // invoice never actually billed anything, so it's dropped too, same
  // convention Analytics.tsx's own revenue calc uses.
  const convertedQuoteIds = new Set((linkedInvoices ?? []).map((inv) => inv.quote_id).filter((qid): qid is string => qid != null));
  const costingQuotes = (linkedQuotes ?? []).filter((q) => !convertedQuoteIds.has(q.id));
  const costingInvoices = (linkedInvoices ?? []).filter((inv) => inv.status !== "void");
  const costingQuoteIds = new Set(costingQuotes.map((q) => q.id));
  const costingInvoiceIds = new Set(costingInvoices.map((inv) => inv.id));

  const quoteCrewByItem = groupById(quoteLineItemCrew ?? [], (r) => r.quote_line_item_id);
  const quoteMaterialsByItem = groupById(quoteLineItemMaterials ?? [], (r) => r.quote_line_item_id);
  const invoiceCrewByItem = groupById(invoiceLineItemCrew ?? [], (r) => r.invoice_line_item_id);
  const invoiceMaterialsByItem = groupById(invoiceLineItemMaterials ?? [], (r) => r.invoice_line_item_id);

  const allCostingLineItems = [
    ...(quoteLineItems ?? [])
      .filter((item) => costingQuoteIds.has(item.quote_id))
      .map((item) => ({ ...item, crew: quoteCrewByItem.get(item.id) ?? [], materials: quoteMaterialsByItem.get(item.id) ?? [] })),
    ...(invoiceLineItems ?? [])
      .filter((item) => costingInvoiceIds.has(item.invoice_id))
      .map((item) => ({ ...item, crew: invoiceCrewByItem.get(item.id) ?? [], materials: invoiceMaterialsByItem.get(item.id) ?? [] })),
  ];
  const totalLabourCents = allCostingLineItems.reduce((sum, item) => sum + lineItemLabourCostCents(item, trueLabourRateCents), 0);
  const totalMaterialCents = allCostingLineItems.reduce((sum, item) => sum + lineItemMaterialCostCents(item), 0);
  // GST-inclusive - what was actually billed. Used for display and for the
  // NTE guardrail below (an NTE limit is authorised as a real, tax-inclusive
  // dollar figure), not for margin - see totalChargedExGstCents for that.
  const totalChargedCents =
    costingQuotes.reduce((sum, q) => sum + q.total_cents, 0) + costingInvoices.reduce((sum, inv) => sum + inv.total_cents, 0);
  const totalChargedExGstCents =
    costingQuotes.reduce((sum, q) => sum + q.subtotal_cents, 0) + costingInvoices.reduce((sum, inv) => sum + inv.subtotal_cents, 0);
  const marginCents = totalChargedExGstCents - (totalLabourCents + totalMaterialCents);
  const marginPercent = totalChargedExGstCents > 0 ? (marginCents / totalChargedExGstCents) * 100 : 0;
  const hasCostingDocs = (linkedQuotes ?? []).length > 0 || (linkedInvoices ?? []).length > 0;

  // Same "is this job over its NTE budget" check the mobile app's
  // completion guardrail uses (see the mobile jobs/[id].tsx equivalent) -
  // shown here read-only so an admin can see the state without needing a
  // phone in hand.
  const isNteExceeded = job.is_real_estate_job && job.nte_limit_cents != null && totalChargedCents > job.nte_limit_cents;

  return (
    <div className="p-8" style={{ fontFamily: "var(--jms-font)" }}>
      <Link to="/jobs" className="mb-4 inline-block hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
        &larr; Back to Jobs
      </Link>

      <div className="mb-6 rounded p-6" style={{ border: "1px solid var(--jms-border)", backgroundColor: "var(--jms-surface)" }}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="font-bold" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
              {job.number ?? "Pending"}
            </span>
            <h1 className="font-bold" style={{ color: "var(--jms-text)", fontSize: "var(--jms-font-title)" }}>
              {job.title}
            </h1>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            <button
              onClick={() => {
                setEditTitle(job.title);
                setEditDescription(job.description ?? "");
                setEditError(null);
                setEditModalOpen(true);
              }}
              className="rounded px-3 py-1.5 font-semibold"
              style={{ border: "1px solid var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
            >
              Edit
            </button>
            <button
              onClick={() => setJobEmailModalOpen(true)}
              className="rounded px-3 py-1.5 font-semibold"
              style={{ border: "1px solid var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
            >
              Email
            </button>
            <button
              onClick={() => setJobSmsModalOpen(true)}
              className="rounded px-3 py-1.5 font-semibold"
              style={{ border: "1px solid var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
            >
              SMS
            </button>
            <JobTimerButton jobCardId={job.id} />
            {isAdmin ? <DeleteJobButton jobCardId={job.id} /> : null}
          </div>
        </div>
        {job.description ? (
          <p className="mb-4 whitespace-pre-wrap" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            {job.description}
          </p>
        ) : null}
        {jobEmailError ? (
          <p className="mb-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {jobEmailError}
          </p>
        ) : null}
        {jobEmailResult ? (
          <p className="mb-2" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
            {jobEmailResult}
          </p>
        ) : null}
        {jobSmsError ? (
          <p className="mb-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {jobSmsError}
          </p>
        ) : null}
        {jobSmsResult ? (
          <p className="mb-2" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
            {jobSmsResult}
          </p>
        ) : null}

        {client ? (
          <div className="mb-4 rounded p-3" style={{ backgroundColor: "var(--jms-bg)", fontSize: "var(--jms-font-body)" }}>
            <div className="flex items-start justify-between gap-3">
              <p className="font-semibold" style={{ color: "var(--jms-text)" }}>
                <Link to={`/clients/${client.id}`} className="hover:underline">
                  {client.client_type === "company" && client.company_name ? client.company_name : client.name}
                </Link>
              </p>
              <button
                onClick={openAddressModal}
                className="whitespace-nowrap font-semibold hover:underline"
                style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
              >
                Edit address
              </button>
            </div>
            {client.phone ? <p style={{ color: "var(--jms-text-muted)" }}>{client.phone}</p> : null}
            {address ? (
              <p style={{ color: "var(--jms-text-muted)" }}>
                {jobSite?.label ? `${jobSite.label}: ` : ""}
                {address}
              </p>
            ) : (
              <p style={{ color: "var(--jms-text-muted)" }}>No address on file</p>
            )}
          </div>
        ) : null}

        <JobMembershipBenefitSection jobCardId={id!} clientId={job.client_id} />

        {!job.is_real_estate_job ? (
          <button
            onClick={() => setRealEstateModalOpen(true)}
            className="mb-4 rounded px-3 py-1.5 font-semibold"
            style={{ border: "1px solid var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-label)" }}
          >
            Mark as real estate / strata job
          </button>
        ) : null}

        <div className="mb-4 rounded p-3" style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}>
          <div className="flex items-center justify-between">
            <h3 className="font-bold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
              WorkDrive
            </h3>
            <button
              onClick={() => {
                setWorkdriveInput(job.workdrive_url ?? "");
                setWorkdriveError(null);
                setWorkdriveModalOpen(true);
              }}
              className="font-semibold hover:underline"
              style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
            >
              {job.workdrive_url ? "Edit link" : "+ Add link"}
            </button>
          </div>
          {job.workdrive_url ? (
            <a
              href={job.workdrive_url}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-block hover:underline"
              style={{ color: "var(--jms-accent)" }}
            >
              Open WorkDrive folder &rarr;
            </a>
          ) : (
            <p className="mt-1" style={{ color: "var(--jms-text-muted)" }}>
              No WorkDrive link for this job yet.
            </p>
          )}
        </div>

        {/* Same card shape as WorkDrive above: heading + action, value below. */}
        <div className="mb-4 rounded p-3" style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}>
          <div className="flex items-center justify-between">
            <h3 className="font-bold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
              Lead source
            </h3>
            <button
              onClick={() => setLeadSourceModalOpen(true)}
              className="font-semibold hover:underline"
              style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
            >
              {job.lead_source_id ? "Edit" : "+ Add"}
            </button>
          </div>
          {leadSource ? (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="font-semibold" style={{ color: "var(--jms-text)" }}>
                {leadSource.name}
              </span>
              {leadSource.is_referral_source ? (
                referralPartner ? (
                  <span style={{ color: "var(--jms-text-muted)" }}>· referred by {referralPartnerLabel(referralPartner)}</span>
                ) : (
                  <span style={{ color: "var(--jms-warning)" }}>· no referral partner linked</span>
                )
              ) : null}
            </div>
          ) : (
            <p className="mt-1" style={{ color: "var(--jms-text-muted)" }}>
              Where this job came from isn't recorded yet.
            </p>
          )}
        </div>

        <CallbackJobControl jobId={job.id} clientId={job.client_id} callbackOfJobCardId={job.callback_of_job_card_id} />

        {job.is_real_estate_job ? (
          <div
            className="mb-4 rounded p-3"
            style={{ border: "1px solid var(--jms-accent)", backgroundColor: "var(--jms-accent-glow)", fontSize: "var(--jms-font-body)" }}
          >
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <ThemedBadge label="Agency Job" />
                {agency ? <span className="font-semibold" style={{ color: "var(--jms-text)" }}>{agency.name}</span> : null}
                {propertyManager ? (
                  <span style={{ color: "var(--jms-text-muted)" }}>
                    PM: {propertyManager.first_name} {propertyManager.last_name}
                  </span>
                ) : null}
              </div>
              <button
                onClick={() => setRealEstateModalOpen(true)}
                className="whitespace-nowrap font-semibold hover:underline"
                style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
              >
                Edit
              </button>
            </div>
            {property ? (
              <p style={{ color: "var(--jms-text-muted)" }}>
                <Link to={`/real-estate/properties/${property.id}`} className="hover:underline" style={{ color: "var(--jms-accent)" }}>
                  {property.address_line1}, {property.suburb}
                </Link>
                {property.key_tag_number ? ` - 🔑 ${property.key_tag_number}` : ""}
              </p>
            ) : null}
            <div className="mt-1 flex flex-wrap items-center gap-x-4" style={{ color: "var(--jms-text-muted)" }}>
              <span>
                Work order: {job.work_order_number ?? "Not set"}{" "}
                <button
                  onClick={() => setWorkOrderModalOpen(true)}
                  className="font-semibold hover:underline"
                  style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
                >
                  {job.work_order_number ? "Edit" : "+ Add"}
                </button>
              </span>
              {job.nte_limit_cents != null ? <span>NTE limit: {formatCentsAsAud(job.nte_limit_cents)}</span> : null}
            </div>
            {isNteExceeded ? (
              <p className="mt-1 font-semibold" style={{ color: "var(--jms-danger)" }}>
                {job.nte_exceeded_approved
                  ? "Over NTE limit - variation approved"
                  : "Over NTE limit - awaiting PM approval before this job can be completed"}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* 2 columns, not 3 - a native <select>'s closed-state text clips
            hard at the box edge with no ellipsis once it's too narrow, and
            category/stage/technician names are admin-defined free text
            with no length cap, so this trades a slightly taller layout for
            enough room that long names stop getting cut off mid-word. */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label
              className="mb-1 block font-semibold uppercase tracking-wide"
              style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}
            >
              Category
            </label>
            <select
              value={job.service_category_id ?? ""}
              onChange={(e) => updateJob.mutate({ service_category_id: e.target.value || null })}
              className="w-full rounded border px-2 py-1.5"
              style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
            >
              <option value="">None</option>
              {(categories ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              className="mb-1 block font-semibold uppercase tracking-wide"
              style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}
            >
              Stage
            </label>
            <select
              value={job.lifecycle_stage_id ?? ""}
              onChange={(e) => handleStageChange(e.target.value)}
              className="w-full rounded border px-2 py-1.5"
              style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
            >
              <option value="">None</option>
              {(stages ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              className="mb-1 block font-semibold uppercase tracking-wide"
              style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}
            >
              Technician
            </label>
            <select
              value={job.assigned_technician_id ?? ""}
              onChange={(e) => updateJob.mutate({ assigned_technician_id: e.target.value || null })}
              className="w-full rounded border px-2 py-1.5"
              style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
            >
              <option value="">Unassigned</option>
              {(technicians ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button
          onClick={() => queueReviewRequest.mutate()}
          disabled={queueReviewRequest.isPending}
          className="mt-3 rounded px-4 py-2 font-semibold"
          style={{ border: "1px solid var(--jms-accent)", color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}
        >
          {queueReviewRequest.isPending ? "Sending..." : "Send Review Request"}
        </button>
        {reviewRequestError ? (
          <p className="mt-3" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {reviewRequestError}
          </p>
        ) : null}
        {reviewRequestResult ? (
          <p className="mt-3" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
            {reviewRequestResult}
          </p>
        ) : null}
      </div>

      <ThemedModal open={scheduleModalOpen} onClose={() => setScheduleModalOpen(false)} title="Add to calendar">
        <ThemedFormField label="Date" type="date" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <ThemedFormField label="Start time" type="time" value={scheduleStartTime} onChange={(e) => setScheduleStartTime(e.target.value)} />
          <ThemedFormField label="End time" type="time" value={scheduleEndTime} onChange={(e) => setScheduleEndTime(e.target.value)} />
        </div>
        <ThemedFormField
          label="Address"
          id="schedule-address"
          value={bookingLocation}
          onChange={(e) => setScheduleLocation(e.target.value)}
          placeholder={bookingAddressLoading ? "Loading address..." : "No address on file"}
        />
        <div className="mb-4">
          <label className="mb-1 block font-semibold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            Technician
          </label>
          <select
            value={scheduleTechnicianId}
            onChange={(e) => setScheduleTechnicianId(e.target.value)}
            className="w-full rounded border px-3 py-2"
            style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
          >
            <option value="">Unassigned</option>
            {(technicians ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.full_name}
              </option>
            ))}
          </select>
        </div>
        {scheduleError ? (
          <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {scheduleError}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <button onClick={() => setScheduleModalOpen(false)} className="px-4 py-2 font-semibold" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            Cancel
          </button>
          <ThemedButton
            onClick={() => scheduleToCalendar.mutate(bookingLocation)}
            disabled={scheduleToCalendar.isPending || (scheduleLocation === null && bookingAddressLoading)}
          >
            {scheduleToCalendar.isPending ? "Adding..." : "Add to calendar"}
          </ThemedButton>
        </div>
      </ThemedModal>

      <RecurringServicesSection job={job} />

      <h2 className="mb-2 font-bold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
        Billing
      </h2>
      <div className="mb-6 grid grid-cols-2 gap-4">
        <ThemedPanel
          title="Quotes"
          actions={
            <Link
              to={`/quotes/new?clientId=${job.client_id}&jobCardId=${job.id}${job.referral_partner_id ? `&referralPartnerId=${job.referral_partner_id}` : ""}`}
              className="font-semibold hover:underline"
              style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}
            >
              + New quote
            </Link>
          }
        >
          {!linkedQuotes || linkedQuotes.length === 0 ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No quotes linked to this job.</p>
          ) : (
            <div className="space-y-1">
              {linkedQuotes.map((q) => (
                <Link
                  key={q.id}
                  to={`/quotes/${q.id}`}
                  className="flex justify-between hover:underline"
                  style={{ fontSize: "var(--jms-font-body)" }}
                >
                  <span style={{ color: "var(--jms-accent)" }}>{q.quote_number}</span>
                  <span style={{ color: "var(--jms-text-muted)" }}>{formatCentsAsAud(q.total_cents)}</span>
                </Link>
              ))}
            </div>
          )}
        </ThemedPanel>
        <ThemedPanel
          title="Invoices"
          actions={
            <Link
              to={`/invoices/new?clientId=${job.client_id}&jobCardId=${job.id}`}
              className="font-semibold hover:underline"
              style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}
            >
              + New invoice
            </Link>
          }
        >
          {!linkedInvoices || linkedInvoices.length === 0 ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No invoices linked to this job.</p>
          ) : (
            <div className="space-y-1">
              {linkedInvoices.map((inv) => (
                <Link
                  key={inv.id}
                  to={`/invoices/${inv.id}`}
                  className="flex justify-between hover:underline"
                  style={{ fontSize: "var(--jms-font-body)" }}
                >
                  <span style={{ color: "var(--jms-accent)" }}>{inv.invoice_number}</span>
                  <span style={{ color: "var(--jms-text-muted)" }}>{formatCentsAsAud(inv.total_cents)}</span>
                </Link>
              ))}
            </div>
          )}
        </ThemedPanel>
      </div>
      <div className="mb-6">
        <JobSupplierBills jobId={job.id} />
      </div>

      <h2 className="mb-2 font-bold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
        Diary
      </h2>
      <div className="mb-3 flex flex-wrap items-center gap-3" style={{ fontSize: "var(--jms-font-body)" }}>
        <button type="button" style={{ color: "var(--jms-accent)" }}
          disabled={filesQuery.isFetching || notesQuery.isFetching || urlsQuery.isFetching}
          onClick={() => {
            void notesQuery.refetch();
            void filesQuery.refetch();
            if (files?.length) void urlsQuery.refetch();
          }}>
          {filesQuery.isFetching || notesQuery.isFetching || urlsQuery.isFetching ? "Refreshing…" : "Refresh diary"}
        </button>
        <span role="status" style={{ color: "var(--jms-danger)" }}>
          {filesQuery.isError && "Couldn’t refresh files. "}
          {notesQuery.isError && "Couldn’t refresh notes. "}
          {!!files?.length && (urlsQuery.isError || (fileUrls && files.some(f => !fileUrls[f.id]))) &&
            "Some files are unavailable. Retrying automatically."}
        </span>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-4">
        <ThemedPanel
          title="Files"
          actions={
            <div className="flex items-center gap-2">
            {unflaggedPhotos.length > 0 || markAllMarketing.isPending ? (
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      `Mark ${unflaggedPhotos.length} photo${unflaggedPhotos.length === 1 ? "" : "s"} OK for marketing?\n\nThey may be used in Google posts and website blog posts. Copies are made without location data. Untick any you don't want (house numbers, number plates, faces).`
                    )
                  )
                    markAllMarketing.mutate();
                }}
                disabled={markAllMarketing.isPending}
                className="rounded px-3 py-1.5 font-semibold uppercase tracking-wide disabled:opacity-60"
                style={{ border: "1px solid var(--jms-accent)", color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
                title="Mark every photo on this job OK for marketing, then untick the ones you don't want"
                data-testid="mark-all-marketing"
              >
                {markAllProgress ? `📣 Marking ${markAllProgress}...` : "📣 Mark all for marketing"}
              </button>
            ) : null}
            <label
              className="cursor-pointer rounded px-3 py-1.5 font-semibold uppercase tracking-wide"
              style={{
                backgroundColor: "var(--jms-accent)",
                color: "var(--jms-bg)",
                fontSize: "var(--jms-font-label)",
                boxShadow: "0 0 10px var(--jms-accent-glow)",
              }}
            >
              {uploadFiles.isPending ? "Uploading..." : "+ Upload files"}
              <input
                type="file"
                multiple
                className="hidden"
                disabled={uploadFiles.isPending}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) uploadFiles.mutate(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            </div>
          }
        >
          {photoError ? (
            <p className="mb-3" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
              {photoError}
            </p>
          ) : null}
          {!files && !filesQuery.isError && <p>Loading files…</p>}
          {files && !filesQuery.isError && files.length === 0 && (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No files yet.</p>
          )}
          {files && files.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6">
              {files.map((f) => {
                // mime_type isn't reliably populated for every upload (some
                // browsers/file pickers hand back an empty File.type for a
                // perfectly normal .jpg) - falling back to the extension
                // means a real photo still renders as a thumbnail instead of
                // the generic file icon just because its mime_type is blank.
                const isImage = isImageFile(f);
                return (
                  <div
                    key={f.id}
                    className="group relative aspect-square overflow-hidden rounded"
                    style={{ border: "1px solid var(--jms-border)", backgroundColor: "var(--jms-bg)" }}
                  >
                    <a href={fileUrls?.[f.id] || undefined} target="_blank" rel="noreferrer" className="block h-full w-full" title={f.file_name}>
                      {isImage && fileUrls?.[f.id] ? (
                        <img src={fileUrls[f.id]} alt={f.file_name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center">
                          <span className="text-2xl">📄</span>
                          <span
                            className="line-clamp-2 break-all"
                            style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}
                          >
                            {f.file_name}
                          </span>
                        </div>
                      )}
                    </a>
                    {isImage ? (
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          toggleMarketing.mutate(f);
                        }}
                        disabled={toggleMarketing.isPending}
                        className={`absolute bottom-1 left-1 rounded px-1.5 py-0.5 font-semibold transition-opacity disabled:opacity-60 ${f.marketing_ok ? "" : "opacity-0 group-hover:opacity-100"}`}
                        style={{
                          backgroundColor: f.marketing_ok ? "var(--jms-accent)" : "rgba(0,0,0,0.65)",
                          color: f.marketing_ok ? "var(--jms-bg)" : "var(--jms-text)",
                          fontSize: "var(--jms-font-label)",
                        }}
                        title={
                          f.marketing_ok
                            ? f.used_in_post_id
                              ? "OK for marketing (used in a Google post). Click to stop using it."
                              : "OK for marketing. Click to stop using it."
                            : "Mark OK for marketing: a copy without location data can be used in Google posts and website blog posts"
                        }
                        data-testid="marketing-toggle"
                      >
                        {toggleMarketing.isPending && toggleMarketing.variables?.id === f.id ? "…" : f.marketing_ok ? "📣 Marketing" : "📣 OK for marketing?"}
                      </button>
                    ) : null}
                    {isAdmin ? (
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          if (window.confirm(`Delete ${f.file_name}?`)) deleteFile.mutate(f);
                        }}
                        disabled={deleteFile.isPending}
                        className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold opacity-0 transition-opacity disabled:opacity-100 group-hover:opacity-100"
                        style={{ backgroundColor: "rgba(0,0,0,0.6)", color: "var(--jms-text)" }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--jms-danger)")}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "rgba(0,0,0,0.6)")}
                        title="Delete file"
                      >
                        &times;
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </ThemedPanel>
        <ThemedPanel title="Notes">
        <div className="mb-4">
          <ThemedTextAreaField label="Add a note" rows={2} value={noteBody} onChange={(e) => setNoteBody(e.target.value)} />
          {noteError ? (
            <p className="mb-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
              {noteError}
            </p>
          ) : null}
          <ThemedButton onClick={() => addNote.mutate()} disabled={addNote.isPending || !noteBody.trim()}>
            {addNote.isPending ? "Adding..." : "Add note"}
          </ThemedButton>
        </div>
        <div className="space-y-3">
          {(notes ?? []).map((note) =>
            editingNoteId === note.id ? (
              <div key={note.id} className="pt-3" style={{ borderTop: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}>
                <ThemedTextAreaField label="Note" labelHidden rows={2} value={editingNoteBody} onChange={(e) => setEditingNoteBody(e.target.value)} />
                {editNoteError ? (
                  <p className="mb-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
                    {editNoteError}
                  </p>
                ) : null}
                <div className="flex gap-2">
                  <button
                    onClick={() => updateNote.mutate()}
                    disabled={updateNote.isPending || !editingNoteBody.trim()}
                    className="rounded px-3 py-1.5 font-semibold disabled:opacity-60"
                    style={{ backgroundColor: "var(--jms-accent)", color: "var(--jms-bg)", fontSize: "var(--jms-font-label)" }}
                  >
                    {updateNote.isPending ? "Saving..." : "Save"}
                  </button>
                  <button
                    onClick={() => setEditingNoteId(null)}
                    className="px-3 py-1.5 font-semibold"
                    style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div key={note.id} className="group pt-3" style={{ borderTop: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}>
                <div className="flex items-start justify-between gap-2">
                  <p className="whitespace-pre-wrap" style={{ color: "var(--jms-text)" }}>
                    {note.body}
                  </p>
                  <button
                    onClick={() => startEditNote(note)}
                    className="flex-shrink-0 font-semibold opacity-0 hover:underline group-hover:opacity-100"
                    style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
                  >
                    Edit
                  </button>
                </div>
                <p className="mt-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
                  {new Date(note.created_at).toLocaleString()}
                </p>
              </div>
            )
          )}
          {!notes && !notesQuery.isError && <p>Loading notes…</p>}
          {notes && !notesQuery.isError && notes.length === 0 ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No notes yet.</p>
          ) : null}
        </div>
      </ThemedPanel>
      </div>

      {isAdmin && stages?.some(s => s.id === job.lifecycle_stage_id && s.is_closed) && (
        <CaseStudy key={job.id} jobId={job.id}
          suburb={property?.suburb ?? jobSite?.suburb ?? (!job.site_id && !job.property_id ? client?.suburb : null) ?? ""}
          lines={(invoiceLineItems ?? []).filter(line => linkedInvoices?.some(inv =>
            inv.id === line.invoice_id && ["sent", "overdue", "paid"].includes(inv.status)
          )).map(line => line.description)}
          notes={(notes ?? []).map(note => note.body)}
          photos={(files ?? []).filter(f => f.mime_type === "image/jpeg" || /\.jpe?g$/i.test(f.file_name))
            .map(f => ({ id: f.id, url: fileUrls?.[f.id] ?? "" }))}/>
      )}

      <div className="mb-6">
        <ThemedPanel title="Tasks">
          <div className="mb-4">
            <ThemedFormField label="Add a task" placeholder="Task title" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
            {taskError ? (
              <p className="mb-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
                {taskError}
              </p>
            ) : null}
            <ThemedButton onClick={() => addTask.mutate()} disabled={addTask.isPending || !taskTitle.trim()}>
              {addTask.isPending ? "Adding..." : "Add task"}
            </ThemedButton>
          </div>
          <div className="space-y-1">
            {(jobTasks ?? []).map((t) => (
              <Link
                key={t.id}
                to={`/tasks/${t.id}`}
                className="jms-nav-link flex flex-wrap items-center justify-between gap-2 rounded px-3 py-2"
                style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}
              >
                <span style={{ color: "var(--jms-text)" }}>{t.title}</span>
                <span className="flex flex-shrink-0 items-center gap-1.5" onClick={(e) => e.preventDefault()}>
                  <QuadrantBadge quadrant={taskQuadrant(t)} />
                  <select
                    value={taskQuadrant(t)}
                    onChange={(e) => updateTaskQuadrant.mutate({ taskId: t.id, quadrant: e.target.value as TaskQuadrant })}
                    className="rounded border px-1 py-0.5 font-semibold"
                    style={{ backgroundColor: "var(--jms-surface)", borderColor: "var(--jms-border)", color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}
                  >
                    {MOVE_TARGETS.map((mt) => (
                      <option key={mt.quadrant} value={mt.quadrant}>
                        {mt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      cycleTaskStatus.mutate(t);
                    }}
                    className="rounded-full border px-2 py-0.5 font-semibold"
                    style={{ borderColor: TASK_STATUS_COLOR_VAR[t.status], color: TASK_STATUS_COLOR_VAR[t.status], fontSize: "var(--jms-font-label)" }}
                  >
                    {TASK_STATUS_LABELS[t.status]}
                  </button>
                </span>
              </Link>
            ))}
            {!jobTasks || jobTasks.length === 0 ? (
              <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No tasks linked to this job.</p>
            ) : null}
          </div>
        </ThemedPanel>
      </div>

      <div className="mb-6">
        <ThemedPanel title="Contacts">
          <div
            className="mb-3 flex items-center justify-between rounded px-3 py-2"
            style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}
          >
            <span style={{ color: "var(--jms-text-muted)" }}>Primary</span>
            {client ? (
              <Link to={`/clients/${client.id}`} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)" }}>
                {client.client_type === "company" && client.company_name ? client.company_name : client.name}
              </Link>
            ) : (
              <span style={{ color: "var(--jms-text-muted)" }}>—</span>
            )}
          </div>
          <div className="space-y-2">
            {(clientContacts ?? [])
              .filter((c) => !c.is_primary)
              .map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between rounded px-3 py-2"
                  style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}
                >
                  <div>
                    <p style={{ color: "var(--jms-text)" }}>
                      {c.name}
                      {c.role ? ` · ${c.role}` : ""}
                    </p>
                    {c.phone ? (
                      <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>{c.phone}</p>
                    ) : null}
                  </div>
                  <button
                    onClick={() => removeContact.mutate(c.id)}
                    className="font-semibold hover:underline"
                    style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-label)" }}
                  >
                    Remove
                  </button>
                </div>
              ))}
          </div>
          <div className="mb-4 mt-4 grid grid-cols-2 gap-3">
            <ThemedFormField label="Name" placeholder="Contact name" value={contactName} onChange={(e) => setContactName(e.target.value)} />
            <ThemedFormField
              label="Role (optional)"
              placeholder="e.g. Tenant, Second Homeowner"
              value={contactRole}
              onChange={(e) => setContactRole(e.target.value)}
            />
            <ThemedFormField label="Phone (optional)" placeholder="Phone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
            <ThemedFormField
              label="Email (optional)"
              placeholder="Email"
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
          </div>
          {contactError ? (
            <p className="mb-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
              {contactError}
            </p>
          ) : null}
          <ThemedButton onClick={() => addContact.mutate()} disabled={addContact.isPending || !contactName.trim()}>
            {addContact.isPending ? "Adding..." : "Add contact"}
          </ThemedButton>
        </ThemedPanel>
      </div>

      <div className="mb-6">
        <ThemedPanel
          title="Upcoming Bookings"
          actions={
            <ThemedButton onClick={openScheduleModal} style={{ paddingBlock: 6, paddingInline: 12, fontSize: "var(--jms-font-label)" }}>
              + Schedule booking
            </ThemedButton>
          }
        >
          {!upcomingBookings || upcomingBookings.length === 0 ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No upcoming bookings linked to this job.</p>
          ) : (
            <div className="space-y-1">
              {upcomingBookings.map((event) => (
                <Link
                  key={event.id}
                  to="/calendar"
                  className="jms-nav-link flex items-center justify-between rounded px-3 py-2"
                  style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}
                >
                  <span style={{ color: "var(--jms-text)" }}>{event.title}</span>
                  <span style={{ color: "var(--jms-text-muted)" }}>
                    {new Date(event.start_at).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </ThemedPanel>
      </div>

      <div className="mb-6">
        <ThemedPanel title="Job Costing">
          {!hasCostingDocs ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No quotes or invoices linked to this job yet.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>Labour cost</p>
                  <p className="font-semibold" style={{ color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}>
                    {formatCentsAsAud(totalLabourCents)}
                  </p>
                </div>
                <div>
                  <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>Material cost</p>
                  <p className="font-semibold" style={{ color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}>
                    {formatCentsAsAud(totalMaterialCents)}
                  </p>
                </div>
                <div>
                  <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>Total charged</p>
                  <p className="font-semibold" style={{ color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}>
                    {formatCentsAsAud(totalChargedCents)}
                  </p>
                </div>
                <div>
                  <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>Margin</p>
                  <p className="font-bold" style={{ color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}>
                    {formatCentsAsAud(marginCents)}{" "}
                    <span className="font-normal" style={{ color: "var(--jms-text-muted)" }}>
                      ({marginPercent.toFixed(1)}%)
                    </span>
                  </p>
                </div>
              </div>
              <p className="mt-3" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
                Charged above is GST-inclusive (what was actually billed); Margin is computed from the GST-exclusive
                equivalent instead, so it compares like with like against labour/material cost. A quote converted to
                an invoice, or a voided invoice, is only counted once, same as the cross-job{" "}
                <Link to="/job-costing" className="underline">
                  Job Costing
                </Link>{" "}
                report.{" "}
                {trueLabourRateCents > 0
                  ? `A legacy (non-itemised) line is costed at ${formatCentsAsAud(trueLabourRateCents)}/hr (the blended true cost from Settings > Cost of Ops > Labour), not whatever rate it was priced at.`
                  : "A legacy (non-itemised) line is costed at its own quoted rate - set up a roster in Settings > Cost of Ops > Labour to cost it against your real labour cost instead."}{" "}
                An itemised line is always costed from its own crew/labour cost rate and materials, regardless of the above.
              </p>
            </>
          )}
        </ThemedPanel>
      </div>

      <AssetsSection
        owner={job.property_id ? { type: "property", id: job.property_id } : { type: "client", id: job.client_id }}
        title={job.property_id ? "Property assets - tick the services done on this job" : "Client assets - tick the services done on this job"}
        jobCardId={job.id}
        jobSiteId={job.property_id ? null : job.site_id ?? null}
      />

      <QuoteToolsSection jobCardId={id!} />

      <div className="mt-6">
        <ThemedPanel
          title="Forms & Certificates"
          actions={
            <div className="flex gap-2">
              <button
                onClick={() => setLinkReportModalOpen(true)}
                className="rounded px-3 py-1.5 font-semibold"
                style={{ border: "1px solid var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
              >
                Link Existing Report
              </button>
              <ThemedButton onClick={() => setCreateReportModalOpen(true)}>+ Create New Report</ThemedButton>
            </div>
          }
        >
          {!linkedReports || linkedReports.length === 0 ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No reports linked to this job yet.</p>
          ) : (
            <div className="space-y-2">
              {linkedReports.map((report) => {
                const template = (allReportTemplates ?? []).find((t) => t.id === report.template_id);
                const statusColor =
                  report.status === "draft" ? "var(--jms-warning)" : report.status === "completed" ? "var(--jms-accent)" : "var(--jms-text-muted)";
                return (
                  <Link
                    key={report.id}
                    to={`/reports/instances/${report.id}`}
                    className="flex items-center justify-between rounded px-3 py-2 hover:bg-[var(--jms-bg)]"
                    style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}
                  >
                    <span className="font-medium" style={{ color: "var(--jms-accent)" }}>
                      {template?.title ?? "Report"}
                    </span>
                    <span
                      className="rounded-full border px-2 py-0.5 font-semibold"
                      style={{ borderColor: statusColor, color: statusColor, fontSize: "var(--jms-font-label)" }}
                    >
                      {report.status.charAt(0).toUpperCase() + report.status.slice(1)}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </ThemedPanel>
      </div>

      <div className="mt-6">
        <ThemedPanel
          title="Subcontractors"
          actions={<ThemedButton onClick={() => setAssignSubModalOpen(true)}>+ Assign Subcontractor</ThemedButton>}
        >
          {!linkedPurchaseOrders || linkedPurchaseOrders.length === 0 ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
              No subcontractor work orders or quote requests for this job yet.
            </p>
          ) : (
            <div className="space-y-1">
              {linkedPurchaseOrders.map((po) => {
                const sub = (allSubcontractors ?? []).find((s) => s.id === po.subcontractor_id);
                return (
                  <Link
                    key={po.id}
                    to={`/subcontractors/purchase-orders/${po.id}`}
                    className="flex items-center justify-between rounded px-3 py-2 hover:bg-[var(--jms-bg)]"
                    style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}
                  >
                    <span>
                      <span className="font-medium" style={{ color: "var(--jms-accent)" }}>
                        {po.po_number ?? "Pending"}
                      </span>{" "}
                      <span style={{ color: "var(--jms-text-muted)" }}>
                        {sub?.company_name ?? "Unknown subcontractor"} - {po.is_quote_request ? "Quote Request" : "Work Order"}
                      </span>
                    </span>
                    <span style={{ color: "var(--jms-text-muted)" }}>{formatCentsAsAud(po.total_cost_cents)}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </ThemedPanel>
      </div>

      <div className="mt-6">
        <ThemedPanel title="Communication Log">
          <CommunicationLog
            entities={[
              { entityType: "job", entityId: job.id },
              ...(linkedQuotes ?? []).map((q) => ({ entityType: "quote" as const, entityId: q.id })),
              ...(linkedInvoices ?? []).map((inv) => ({ entityType: "invoice" as const, entityId: inv.id })),
            ]}
          />
        </ThemedPanel>
      </div>

      <ThemedModal open={createReportModalOpen} onClose={() => setCreateReportModalOpen(false)} title="Create new report">
        <ThemedFormField
          label="Search templates"
          value={createReportSearch}
          onChange={(e) => setCreateReportSearch(e.target.value)}
          placeholder="Search by title..."
        />
        {createReportError ? (
          <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {createReportError}
          </p>
        ) : null}
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {(activeReportTemplates ?? [])
            .filter((t) => t.title.toLowerCase().includes(createReportSearch.trim().toLowerCase()))
            .map((template) => (
              <button
                key={template.id}
                onClick={() => startReportForJob(template.id)}
                className="flex w-full items-center justify-between rounded px-3 py-2 text-left hover:bg-[var(--jms-bg)]"
                style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}
              >
                <span className="font-medium" style={{ color: "var(--jms-text)" }}>
                  {template.title}
                </span>
                {template.is_swms ? <ThemedBadge label="SWMS" color="var(--jms-warning)" /> : null}
              </button>
            ))}
          {(activeReportTemplates ?? []).length === 0 ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
              No report templates yet -{" "}
              <Link to="/reports" className="hover:underline" style={{ color: "var(--jms-accent)" }}>
                build one in the Template Studio
              </Link>
              .
            </p>
          ) : null}
        </div>
      </ThemedModal>

      <ThemedModal open={linkReportModalOpen} onClose={() => setLinkReportModalOpen(false)} title="Link existing report">
        {linkReportError ? (
          <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {linkReportError}
          </p>
        ) : null}
        <div className="max-h-80 space-y-1 overflow-y-auto">
          {(unlinkedReports ?? []).map((report) => {
            const template = (allReportTemplates ?? []).find((t) => t.id === report.template_id);
            return (
              <button
                key={report.id}
                onClick={() => linkExistingReport.mutate(report.id)}
                disabled={linkExistingReport.isPending}
                className="flex w-full items-center justify-between rounded px-3 py-2 text-left hover:bg-[var(--jms-bg)] disabled:opacity-60"
                style={{ border: "1px solid var(--jms-border)", fontSize: "var(--jms-font-body)" }}
              >
                <span className="font-medium" style={{ color: "var(--jms-text)" }}>
                  {template?.title ?? "Report"}
                </span>
                <span style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
                  {new Date(report.created_at).toLocaleDateString("en-AU")}
                </span>
              </button>
            );
          })}
          {(unlinkedReports ?? []).length === 0 ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No unlinked standalone reports.</p>
          ) : null}
        </div>
      </ThemedModal>

      <ThemedModal open={assignSubModalOpen} onClose={() => setAssignSubModalOpen(false)} title="Assign subcontractor">
        <div className="mb-4">
          <label className="mb-1 block font-semibold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            Filter by trade
          </label>
          <select
            value={assignSubTradeFilter}
            onChange={(e) => setAssignSubTradeFilter(e.target.value as SubcontractorTrade | "")}
            className="w-full rounded border px-3 py-2"
            style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
          >
            <option value="">All trades</option>
            {(Object.keys(TRADE_LABELS) as SubcontractorTrade[]).map((trade) => (
              <option key={trade} value={trade}>
                {TRADE_LABELS[trade]}
              </option>
            ))}
          </select>
        </div>

        <div className="max-h-96 space-y-2 overflow-y-auto">
          {(allSubcontractors ?? [])
            .filter((s) => !assignSubTradeFilter || s.trades.includes(assignSubTradeFilter))
            .map((sub) => {
              const onHold = sub.status === "compliance_hold";
              return (
                <div
                  key={sub.id}
                  className="rounded p-3"
                  style={
                    onHold
                      ? { border: "1px solid var(--jms-danger)", backgroundColor: "var(--jms-bg)" }
                      : { border: "1px solid var(--jms-border)" }
                  }
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-medium" style={{ color: onHold ? "var(--jms-text-muted)" : "var(--jms-text)" }}>
                      {sub.company_name}
                    </span>
                    <span style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>{TIER_LABELS[sub.preference_tier]}</span>
                  </div>
                  {onHold ? (
                    <p className="mb-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-label)" }}>
                      On compliance hold - expired documents must be renewed before new work can be issued.
                    </p>
                  ) : null}
                  <div className="flex gap-2">
                    <Link
                      to={`/subcontractors/purchase-orders/new?subcontractorId=${sub.id}&quoteRequest=true&jobCardId=${id}`}
                      onClick={(e) => onHold && e.preventDefault()}
                      className="flex-1 rounded px-3 py-1.5 text-center font-semibold"
                      style={
                        onHold
                          ? { cursor: "not-allowed", backgroundColor: "var(--jms-bg)", color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }
                          : { border: "1px solid var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-label)" }
                      }
                    >
                      Request Quote
                    </Link>
                    <Link
                      to={`/subcontractors/purchase-orders/new?subcontractorId=${sub.id}&quoteRequest=false&jobCardId=${id}`}
                      onClick={(e) => onHold && e.preventDefault()}
                      className="flex-1 rounded px-3 py-1.5 text-center font-semibold"
                      style={
                        onHold
                          ? { cursor: "not-allowed", backgroundColor: "var(--jms-border)", color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }
                          : {
                              backgroundColor: "var(--jms-accent)",
                              color: "var(--jms-bg)",
                              fontSize: "var(--jms-font-label)",
                              boxShadow: "0 0 8px var(--jms-accent-glow)",
                            }
                      }
                    >
                      Issue Work Order
                    </Link>
                  </div>
                </div>
              );
            })}
          {(allSubcontractors ?? []).length === 0 ? (
            <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
              No subcontractors yet -{" "}
              <Link to="/subcontractors" className="hover:underline" style={{ color: "var(--jms-accent)" }}>
                add one first
              </Link>
              .
            </p>
          ) : null}
        </div>
      </ThemedModal>

      <ThemedModal open={addressModalOpen} onClose={() => setAddressModalOpen(false)} title="Edit job address">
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
            <option value="">{client ? formatClientAddress(client) ?? "Client's main address (none on file)" : "Client's main address"}</option>
            {(clientSites ?? []).map((site) => (
              <option key={site.id} value={site.id}>
                {site.label || "Site"} - {formatSiteAddress(site)}
              </option>
            ))}
            <option value="new">+ Add a new address...</option>
          </select>
        </div>
        {addressSiteChoice === "new" ? (
          <div className="mb-4 rounded p-3" style={{ border: "1px solid var(--jms-border)" }}>
            <p className="mb-2 font-semibold" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
              This address will be saved to the client's card too.
            </p>
            <ThemedFormField
              label="Label (optional)"
              value={newAddressForm.label}
              onChange={(e) => setNewAddressForm({ ...newAddressForm, label: e.target.value })}
              placeholder="e.g. Warehouse, Shop 4"
            />
            <ThemedFormField
              label="Address line 1"
              value={newAddressForm.address_line1}
              onChange={(e) => setNewAddressForm({ ...newAddressForm, address_line1: e.target.value })}
            />
            <ThemedFormField
              label="Address line 2"
              value={newAddressForm.address_line2}
              onChange={(e) => setNewAddressForm({ ...newAddressForm, address_line2: e.target.value })}
            />
            <div className="grid grid-cols-3 gap-3">
              <ThemedFormField
                label="Suburb"
                value={newAddressForm.suburb}
                onChange={(e) => setNewAddressForm({ ...newAddressForm, suburb: e.target.value })}
              />
              <ThemedFormField
                label="State"
                value={newAddressForm.state}
                onChange={(e) => setNewAddressForm({ ...newAddressForm, state: e.target.value })}
              />
              <ThemedFormField
                label="Postcode"
                value={newAddressForm.postcode}
                onChange={(e) => setNewAddressForm({ ...newAddressForm, postcode: e.target.value })}
              />
            </div>
          </div>
        ) : null}
        {addressError ? (
          <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {addressError}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <button onClick={() => setAddressModalOpen(false)} className="px-4 py-2 font-semibold" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            Cancel
          </button>
          <ThemedButton onClick={() => updateJobSite.mutate()} disabled={updateJobSite.isPending}>
            {updateJobSite.isPending ? "Saving..." : "Save"}
          </ThemedButton>
        </div>
      </ThemedModal>

      <ThemedModal open={editModalOpen} onClose={() => setEditModalOpen(false)} title="Edit job">
        <ThemedFormField label="Title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Job title" />
        <ThemedTextAreaField
          label="Description"
          rows={4}
          value={editDescription}
          onChange={(e) => setEditDescription(e.target.value)}
          placeholder="Notes, scope of work, etc."
        />
        {editError ? (
          <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {editError}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <button onClick={() => setEditModalOpen(false)} className="px-4 py-2 font-semibold" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            Cancel
          </button>
          <ThemedButton onClick={() => saveEdit.mutate()} disabled={saveEdit.isPending}>
            {saveEdit.isPending ? "Saving..." : "Save"}
          </ThemedButton>
        </div>
      </ThemedModal>

      <ThemedModal open={workdriveModalOpen} onClose={() => setWorkdriveModalOpen(false)} title="WorkDrive link">
        <ThemedFormField
          label="Link"
          value={workdriveInput}
          onChange={(e) => setWorkdriveInput(e.target.value)}
          placeholder="https://workdrive.zoho.com/..."
        />
        {workdriveError ? (
          <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
            {workdriveError}
          </p>
        ) : null}
        <div className="flex justify-end gap-3">
          <button onClick={() => setWorkdriveModalOpen(false)} className="px-4 py-2 font-semibold" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            Cancel
          </button>
          <ThemedButton onClick={() => saveWorkdrive.mutate()} disabled={saveWorkdrive.isPending}>
            {saveWorkdrive.isPending ? "Saving..." : "Save"}
          </ThemedButton>
        </div>
      </ThemedModal>

      <RealEstateAssignmentModal
        open={realEstateModalOpen}
        onClose={() => setRealEstateModalOpen(false)}
        jobCardId={job.id}
        initial={{
          is_real_estate_job: job.is_real_estate_job,
          agency_id: job.agency_id,
          property_manager_id: job.property_manager_id,
          property_id: job.property_id,
          work_order_number: job.work_order_number,
          nte_limit_cents: job.nte_limit_cents,
        }}
      />

      <WorkOrderNumberModal
        open={workOrderModalOpen}
        onClose={() => setWorkOrderModalOpen(false)}
        jobCardId={job.id}
        currentValue={job.work_order_number}
      />

      <LeadSourceModal
        open={leadSourceModalOpen}
        onClose={() => setLeadSourceModalOpen(false)}
        jobCardId={job.id}
        currentLeadSourceId={job.lead_source_id}
        currentReferralPartnerId={job.referral_partner_id}
      />

      <EmailComposeModal
        open={jobEmailModalOpen}
        onClose={() => setJobEmailModalOpen(false)}
        title={`Email - ${job.title}`}
        defaultTo={client?.email ?? ""}
        defaultSubject=""
        defaultBody=""
        recipientOptions={jobRecipientOptions}
        templates={emailTemplates}
        onSend={handleSendJobEmail}
        sendLabel="Send email"
      />

      <SendSmsModal
        open={jobSmsModalOpen}
        onClose={() => setJobSmsModalOpen(false)}
        title={`SMS - ${job.title}`}
        mode="fixed"
        fixedPhone={client?.phone ?? ""}
        fixedClientId={client?.id}
        fixedContactName={client?.name}
        fixedPhoneOptions={jobSmsPhoneOptions}
        defaultBody=""
        renderContextBase={jobSmsRenderContext}
        onSend={handleSendJobSms}
        sendLabel="Send SMS"
      />
    </div>
  );
}

// mime_type isn't reliably populated for every upload, so fall back to the
// extension (see the Files panel).
function isImageFile(f: { mime_type: string | null; file_name: string }): boolean {
  return (f.mime_type ?? "").startsWith("image/") || /\.(jpe?g|png|gif|webp|heic|heif|bmp|svg)$/i.test(f.file_name);
}
/** A photo that can be made into a marketing copy (not a drawing/SVG). */
function isPhotoFile(f: { mime_type: string | null; file_name: string }): boolean {
  return isImageFile(f) && !/svg/i.test(f.mime_type ?? "") && !/\.svg$/i.test(f.file_name);
}
