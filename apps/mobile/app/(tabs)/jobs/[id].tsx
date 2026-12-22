import { BackButton, PickerField } from "../../../components/theme/TouchControls";
import {CostBreakdown} from "../../../components/CostBreakdown";
import { CaseStudyApproval } from "../../../components/CaseStudyApproval";
import { useState } from "react";
import { Alert, Image, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePowerSync, useQuery } from "@powersync/react";
import { v4 as uuidv4 } from "uuid";
import {
  averageLabourCostPerHourCents,
  calculateLabour,
  collectRecipientEmails,
  createClientContactSchema,
  createJobCardSchema,
  createJobNoteSchema,
  createTaskSchema,
  formatCentsAsAud,
  lineItemLabourCostCents,
  lineItemMaterialCostCents,
  renderTemplate,
  updateJobRealEstateAssignmentSchema,
  type Agency,
  type CalendarEvent,
  type Client,
  type ClientSite,
  type ClientContact,
  type CommunicationRule,
  type CommunicationTemplate,
  type CostOfOpsSettings,
  type EmailAttachment,
  type Invoice,
  type InvoiceLineItem,
  type JobCard,
  taskQuadrant,
  type JobLifecycleStage,
  type JobNote,
  type KeyLog,
  type LabourCostEntry,
  type LineItemCrewInput,
  type LineItemMaterialInput,
  type MaterialTallyItem,
  type Profile,
  type Property,
  type PropertyManager,
  type PurchaseOrder,
  type Quote,
  type QuoteLineItem,
  type LeadSource,
  type ReferralPartner,
  type ReportInstance,
  type ReportTemplate,
  type ServiceCategory,
  type SubcontractorCompany,
  type SubcontractorTrade,
  type Task,
  type TaskStatus,
} from "@jmssaas/shared";
import { useAuth } from "../../../lib/auth-context";
import { useIsOnline } from "../../../lib/connectivity";
import { useRefetchOnFocus, useSupabaseFetch } from "../../../lib/use-supabase-fetch";
import { supabase } from "../../../lib/supabase";
import { triggerImmediateDispatch } from "../../../lib/dispatch-now";
import { startChannelConversation } from "../../../lib/channels";
import { formatJobAddress } from "../../../lib/format";
import { getErrorMessage } from "../../../lib/errors";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";
import { useJobPhotoCapture } from "../../../lib/use-job-photo-capture";
import { useJobActionOrder, type JobActionId } from "../../../lib/job-actions";
import { axisParam, isOverdue } from "../../../lib/task-matrix";
import { Panel } from "../../../components/theme/Panel";
import { Readout } from "../../../components/theme/Readout";
import { ThemedButton } from "../../../components/theme/ThemedButton";
import { ThemedModal } from "../../../components/theme/ThemedModal";
import { ThemedFormField } from "../../../components/theme/ThemedFormField";
import { ThemedPickerModal } from "../../../components/theme/ThemedPickerModal";
import { QuadrantBadge } from "../../../components/theme/QuadrantBadge";
import { QuadrantToggleRow } from "../../../components/theme/QuadrantToggleRow";
import { ThemedCommunicationLog } from "../../../components/theme/ThemedCommunicationLog";
import { JobActionsBar } from "../../../components/theme/JobActionsBar";
import { JobTimerButton } from "../../../components/JobTimerButton";
import { JobActionsSheet } from "../../../components/theme/JobActionsSheet";
import { MultiCaptureCamera } from "../../../components/MultiCaptureCamera";
import { EmailComposeModal, type EmailTemplateOption } from "../../../components/EmailComposeModal";
import { SendSmsModal } from "../../../components/theme/SendSmsModal";
import { MeasureRoofTool } from "../../../components/MeasureRoofTool";
import { MembershipStatusCard } from "../../../components/MembershipStatusCard";
import { LinearMeasurerTool } from "../../../components/LinearMeasurerTool";
import { MaterialTallyCounter } from "../../../components/MaterialTallyCounter";
import { PhotoMarkupEditor } from "../../../components/PhotoMarkupEditor";
import { ConcreteCalculatorTool } from "../../../components/ConcreteCalculatorTool";
import { LeakCheckTool } from "../../../components/LeakCheckTool";
import { JobAssetsSection } from "../../../components/JobAssetsSection";
import { MaterialOrderFormTool } from "../../../components/MaterialOrderFormTool";
import { TIER_LABELS, TRADE_LABELS } from "../../subcontractors/index";
import { RequiresConnectionNotice } from "../../../components/RequiresConnectionNotice";
import { partnerDisplayName } from "../../b2b-referrals/index";

function callPhone(phone: string) {
  Linking.openURL(`tel:${phone.replace(/\s+/g, "")}`).catch(() => {});
}

function openInMaps(address: string) {
  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`).catch(() => {});
}

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
};
const NEXT_TASK_STATUS: Record<TaskStatus, TaskStatus> = {
  todo: "in_progress",
  in_progress: "done",
  done: "todo",
};

interface JobFileWithLocalUri {
  id: string;
  local_uri: string | null;
  file_name: string | null;
  mime_type: string | null;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function groupLineItemChildrenById<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!map.has(id)) map.set(id, []);
    map.get(id)!.push(row);
  }
  return map;
}

interface CostingDoc {
  id: string;
  type: "quote" | "invoice";
  number: string;
  status: string;
  total_cents: number;
}

export default function JobDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const powersync = usePowerSync();
  const { profile } = useAuth();
  const isOnline = useIsOnline();

  const { data: jobRows, isLoading: jobLoading } = useQuery<JobCard>("SELECT * FROM job_cards WHERE id = ?", [id]);
  const job = jobRows[0];

  const { data: clientRows } = useQuery<Client>("SELECT * FROM clients WHERE id = ?", [job?.client_id ?? ""]);
  const client = clientRows[0];
  const { data: siteRows, isLoading: siteLoading } = useQuery<ClientSite>("SELECT * FROM client_sites WHERE id = ?", [job?.site_id ?? ""]);
  const jobSite = job?.site_id ? siteRows.find((s) => s.id === job.site_id) : undefined;
  const jobAddress = formatJobAddress(job, clientRows, siteRows);

  const { data: clientContacts } = useQuery<ClientContact>(
    "SELECT * FROM client_contacts WHERE client_id = ?",
    [job?.client_id ?? ""]
  );

  // --- Contacts (client_contacts) - a second contact on this job's client
  // (a second homeowner, tenant, foreman...), same table/schema the Client
  // Detail screen's own Contacts section uses (see clients/[id].tsx) -
  // works for any job, not just real-estate ones (those additionally get
  // an agency/property manager further down). Add-only from here (no
  // inline edit) - open the client for the full edit/delete/primary flow.
  const [contactName, setContactName] = useState("");
  const [contactRole, setContactRole] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactError, setContactError] = useState<string | null>(null);

  const handleAddContact = async () => {
    const result = createClientContactSchema.safeParse({
      client_id: job?.client_id,
      name: contactName,
      role: contactRole,
      email: contactEmail,
      phone: contactPhone,
      is_primary: false,
    });
    if (!result.success) {
      setContactError(result.error.issues[0]?.message ?? "Invalid contact");
      return;
    }
    if (!profile) return;

    try {
      await powersync.execute(
        `INSERT INTO client_contacts (id, tenant_id, client_id, name, role, email, phone, is_primary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uuidv4(),
          profile.tenant_id,
          result.data.client_id,
          result.data.name,
          result.data.role || null,
          result.data.email || null,
          result.data.phone || null,
          0,
          new Date().toISOString(),
        ]
      );
    } catch (e) {
      setContactError(getErrorMessage(e, "Failed to add contact"));
      return;
    }
    setContactName("");
    setContactRole("");
    setContactPhone("");
    setContactEmail("");
    setContactError(null);
  };

  const handleRemoveContact = async (contactId: string) => {
    try {
      await powersync.execute("DELETE FROM client_contacts WHERE id = ?", [contactId]);
    } catch (e) {
      setContactError(getErrorMessage(e, "Failed to remove contact"));
    }
  };

  // Calendar events are also online-only (docs/SETUP.md); job_card_id has
  // always existed on calendar_events and calendar/new.tsx already
  // supports picking/pre-selecting a job, this just surfaces the ones
  // still upcoming (end_at in the future) here too.
  const { data: upcomingBookings, refetch: refetchBookings } = useSupabaseFetch<CalendarEvent[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase
      .from("calendar_events")
      .select("*")
      .eq("job_card_id", id)
      .gte("end_at", new Date().toISOString())
      .order("start_at", { ascending: true });
    if (error) throw error;
    return (data ?? []) as CalendarEvent[];
  }, [id, isOnline]);
  useRefetchOnFocus(refetchBookings);

  // Automation & Messaging rules/templates - PowerSync-synced tenant
  // reference data (see powersync/sync-rules.yaml), so these manual field
  // triggers work with no reception, same as the rest of this screen.
  const { data: communicationRules } = useQuery<CommunicationRule>("SELECT * FROM communication_rules");
  const { data: communicationTemplates } = useQuery<CommunicationTemplate>("SELECT * FROM communication_templates");

  const { data: categories } = useQuery<ServiceCategory>("SELECT * FROM service_categories ORDER BY name");
  const { data: stages } = useQuery<JobLifecycleStage>("SELECT * FROM job_lifecycle_stages ORDER BY position");
  const category = categories.find((c) => c.id === job?.service_category_id) ?? null;
  const stage = stages.find((s) => s.id === job?.lifecycle_stage_id) ?? null;

  const { data: jobTasks } = useQuery<Task>(
    "SELECT * FROM tasks WHERE job_card_id = ? ORDER BY (due_date IS NULL), due_date, created_at DESC",
    [id]
  );
  // Only queried for the Matrix classifier's Delegate-while-unassigned
  // prompt below - this lightweight task list otherwise has no assignee UI
  // of its own.
  const { data: profiles } = useQuery<Profile>("SELECT * FROM profiles ORDER BY full_name");

  const { data: files } = useQuery<JobFileWithLocalUri>(
    `SELECT jf.id, jf.file_name, jf.mime_type, a.local_uri
       FROM job_files jf
       LEFT JOIN attachments a ON a.id = jf.id
      WHERE jf.job_card_id = ?
      ORDER BY jf.created_at DESC`,
    [id]
  );

  // Quotes/invoices are online-only (see docs/SETUP.md), so unlike the rest
  // of this screen they're fetched straight from Supabase rather than a
  // PowerSync-watched local query, same as the quotes/invoices list screens.
  const { data: linkedQuotes, refetch: refetchQuotes } = useSupabaseFetch<Quote[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("quotes").select("*").eq("job_card_id", id);
    if (error) throw error;
    return (data ?? []) as Quote[];
  }, [id, isOnline]);
  useRefetchOnFocus(refetchQuotes);

  const { data: linkedInvoices, refetch: refetchInvoices } = useSupabaseFetch<Invoice[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("invoices").select("*").eq("job_card_id", id);
    if (error) throw error;
    return (data ?? []) as Invoice[];
  }, [id, isOnline]);
  useRefetchOnFocus(refetchInvoices);

  // Reports & Safety - report_instances/report_templates aren't PowerSync
  // tables (see app/reports/index.tsx), so this is the same Supabase-direct,
  // online-only treatment as quotes/invoices above.
  const { data: linkedReports, refetch: refetchLinkedReports } = useSupabaseFetch<ReportInstance[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("report_instances").select("*").eq("job_card_id", id).order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as ReportInstance[];
  }, [id, isOnline]);
  useRefetchOnFocus(refetchLinkedReports);

  const { data: activeReportTemplates } = useSupabaseFetch<ReportTemplate[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("report_templates").select("*").eq("is_active", true).order("title");
    if (error) throw error;
    return (data ?? []) as ReportTemplate[];
  }, [isOnline]);

  // Every active email template, any trigger - same "pick a starting point
  // or write from scratch" tool as desktop JobDetail.tsx's own
  // fetchEmailTemplates, so the free-form job email has the same template
  // picker on both platforms (communication_templates, not
  // channel_message_templates - that one's SMS-only, no subject field).
  const { data: jobEmailTemplates } = useSupabaseFetch<EmailTemplateOption[]>(async () => {
    if (!isOnline || !profile) return [];
    const { data, error } = await supabase
      .from("communication_templates")
      .select("id, name, subject, body")
      .eq("tenant_id", profile.tenant_id)
      .eq("type", "email")
      .eq("is_active", true)
      .order("name");
    if (error) throw error;
    return (data ?? []).map((t) => ({
      id: t.id as string,
      name: t.name as string,
      subject: (t.subject as string | null) ?? "",
      body: t.body as string,
    }));
  }, [isOnline, profile?.tenant_id]);

  const [createReportModalVisible, setCreateReportModalVisible] = useState(false);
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
    setCreateReportModalVisible(false);
    router.push(`/reports/instance/${data.id}`);
  };

  const [linkReportModalVisible, setLinkReportModalVisible] = useState(false);
  const [linkReportError, setLinkReportError] = useState<string | null>(null);
  const { data: unlinkedReports, refetch: refetchUnlinkedReports } = useSupabaseFetch<ReportInstance[]>(async () => {
    if (!isOnline || !linkReportModalVisible) return [];
    const { data, error } = await supabase.from("report_instances").select("*").is("job_card_id", null).order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as ReportInstance[];
  }, [isOnline, linkReportModalVisible]);

  const linkExistingReport = async (reportId: string) => {
    if (!job) return;
    const { error } = await supabase.from("report_instances").update({ job_card_id: job.id, client_id: job.client_id }).eq("id", reportId);
    if (error) {
      setLinkReportError(getErrorMessage(error, "Failed to link report"));
      return;
    }
    setLinkReportModalVisible(false);
    refetchLinkedReports();
  };

  // Subcontractors - like reports, purchase_orders/subcontractor_companies
  // aren't PowerSync tables. Assigning a subcontractor to a job *is*
  // creating a Purchase Order (or Quote Request) - there's no separate
  // assignment table, same as desktop's JobDetail.tsx.
  const { data: linkedPurchaseOrders, refetch: refetchLinkedPurchaseOrders } = useSupabaseFetch<PurchaseOrder[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("purchase_orders").select("*").eq("job_card_id", id).order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as PurchaseOrder[];
  }, [id, isOnline]);
  useRefetchOnFocus(refetchLinkedPurchaseOrders);

  const { data: allSubcontractors } = useSupabaseFetch<SubcontractorCompany[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("subcontractor_companies").select("*").order("preference_tier").order("company_name");
    if (error) throw error;
    return (data ?? []) as SubcontractorCompany[];
  }, [isOnline]);

  const [assignSubModalVisible, setAssignSubModalVisible] = useState(false);
  const [assignSubTradeFilter, setAssignSubTradeFilter] = useState<SubcontractorTrade | "">("");

  // Real Estate & Strata module - agencies aren't a PowerSync table (same
  // "office reference data, fetched online" treatment as quotes/invoices
  // above), only needed here for the NTE guardrail's "PM approval required"
  // wording and the Request NTE Variation flow below.
  const { data: agency } = useSupabaseFetch<Agency | null>(async () => {
    if (!isOnline || !job?.agency_id) return null;
    const { data, error } = await supabase.from("agencies").select("*").eq("id", job.agency_id).single();
    if (error) throw error;
    return data as Agency;
  }, [isOnline, job?.agency_id]);
  const { data: propertyManager } = useSupabaseFetch<PropertyManager | null>(async () => {
    if (!isOnline || !job?.property_manager_id) return null;
    const { data, error } = await supabase.from("property_managers").select("*").eq("id", job.property_manager_id).single();
    if (error) throw error;
    return data as PropertyManager;
  }, [isOnline, job?.property_manager_id]);
  const { data: property } = useSupabaseFetch<Property | null>(async () => {
    if (!isOnline || !job?.property_id) return null;
    const { data, error } = await supabase.from("properties").select("*").eq("id", job.property_id).single();
    if (error) throw error;
    return data as Property;
  }, [isOnline, job?.property_id]);

  // Full lists (not just this job's own agency/PM/property) - only used by
  // the "Real estate assignment" edit modal's pickers below, but fetched
  // unconditionally like the single-row versions above rather than gated
  // on the modal being open, matching this screen's existing style.
  const { data: allAgencies } = useSupabaseFetch<Agency[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("agencies").select("*").order("name");
    if (error) throw error;
    return data as Agency[];
  }, [isOnline]);
  const { data: allPropertyManagers } = useSupabaseFetch<PropertyManager[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("property_managers").select("*").order("first_name");
    if (error) throw error;
    return data as PropertyManager[];
  }, [isOnline]);
  const { data: allProperties } = useSupabaseFetch<Property[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("properties").select("*").order("suburb");
    if (error) throw error;
    return data as Property[];
  }, [isOnline]);

  // Key Tracking Lifecycle - see Workflow 3 of the Real Estate & Strata
  // spec. key_logs isn't a PowerSync table (same online-only treatment as
  // agencies/properties above), so pickup/in-van/return all need
  // connectivity - a real, disclosed limitation (see docs/SETUP.md), not
  // an oversight.
  const { data: keyLog, refetch: refetchKeyLog } = useSupabaseFetch<KeyLog | null>(async () => {
    if (!isOnline || !job) return null;
    const { data, error } = await supabase
      .from("key_logs")
      .select("*")
      .eq("job_id", job.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data as KeyLog | null;
  }, [isOnline, job?.id]);
  useRefetchOnFocus(refetchKeyLog);

  const [keyActionError, setKeyActionError] = useState<string | null>(null);

  // Free-form job card email - mirrors desktop JobDetail.tsx's ServiceM8-style
  // per-job "Email" button. Uses entity_type 'job' with trigger_key
  // 'manual_email' so it's distinguishable from templated automation in the
  // Communication Log. Unlike queueScheduledCommunication above, this goes
  // straight to Supabase rather than the local PowerSync table, since
  // cc_emails/bcc_emails/attachments aren't columns in the local schema
  // (see powersync/schema.ts) - so, like handleRequestNteVariation, it
  // needs connectivity.
  const [jobEmailModalVisible, setJobEmailModalVisible] = useState(false);
  const jobRecipientOptions = collectRecipientEmails({
    clientEmail: client?.email,
    contactEmails: (clientContacts ?? []).map((c) => c.email),
  });

  const [jobSmsModalVisible, setJobSmsModalVisible] = useState(false);
  const jobSmsPhoneOptions = (clientContacts ?? [])
    .filter((c) => c.phone)
    .map((c) => ({ label: c.name, phone: c.phone as string }));

  const handleSendJobEmail = async (payload: { to: string; cc: string; bcc: string; subject: string; body: string; attachments: EmailAttachment[] }) => {
    if (!profile || !job) throw new Error("Not signed in");
    if (!isOnline) throw new Error("Sending an email needs an internet connection.");
    const { data: row, error: insertError } = await supabase
      .from("scheduled_communications")
      .insert({
        tenant_id: profile.tenant_id,
        entity_type: "job",
        entity_id: job.id,
        trigger_key: "manual_email",
        template_id: null,
        channel: "email",
        recipient_phone_or_email: payload.to,
        cc_emails: payload.cc ? payload.cc.split(",").map((s) => s.trim()).filter(Boolean) : [],
        bcc_emails: payload.bcc ? payload.bcc.split(",").map((s) => s.trim()).filter(Boolean) : [],
        rendered_subject: payload.subject,
        rendered_body: payload.body,
        attachments: payload.attachments,
        scheduled_for: new Date().toISOString(),
        status: "pending",
      })
      .select("id")
      .single();
    if (insertError) throw insertError;
    const wasSent = await triggerImmediateDispatch(row.id);
    Alert.alert(wasSent ? "Sent" : "Queued", wasSent ? "The email has been sent." : "The email is queued and will go out shortly.");
  };

  // Same Channels/Twilio send path as QuoteDetail/InvoiceDetail's own
  // handleSendSms - goes out immediately through this tenant's configured
  // SMS number via the channel-send-message Edge Function (and starts/
  // continues a Channels conversation thread with the client), not the
  // device's own native SMS/WhatsApp app the way "Write a custom SMS" used
  // to (Linking.openURL("sms:...")). That was the one message type on this
  // screen not actually going through the app - On The Way/Review Request
  // already use the scheduled_communications dispatcher and email already
  // uses this same live-send shape via EmailComposeModal.
  const handleSendJobSms = async (payload: { phone: string; body: string }) => {
    if (!isOnline) throw new Error("Sending an SMS needs an internet connection.");
    await startChannelConversation({
      channelType: "sms",
      toPhone: payload.phone,
      body: payload.body,
      clientId: job?.client_id ?? undefined,
      contactName: client?.name,
    });
    Alert.alert("Sent", "The SMS has been sent.");
  };

  const handleKeyPickedUp = async () => {
    if (!profile || !job?.property_id || !property?.key_tag_number) return;
    setKeyActionError(null);
    const { error } = await supabase.from("key_logs").insert({
      tenant_id: profile.tenant_id,
      property_id: job.property_id,
      job_id: job.id,
      technician_id: profile.id,
      key_tag_number: property.key_tag_number,
      status: "picked_up",
      picked_up_at: new Date().toISOString(),
    });
    if (error) {
      setKeyActionError(error.message);
      return;
    }
    refetchKeyLog();
  };

  const handleKeyStatusChange = async (nextStatus: "in_van" | "returned") => {
    if (!keyLog) return;
    setKeyActionError(null);
    const { error } = await supabase
      .from("key_logs")
      .update(nextStatus === "returned" ? { status: nextStatus, returned_at: new Date().toISOString() } : { status: nextStatus })
      .eq("id", keyLog.id);
    if (error) {
      setKeyActionError(error.message);
      return;
    }
    refetchKeyLog();
  };

  const [activeTab, setActiveTab] = useState<"details" | "costing" | "tools">("details");
  const [markupPhoto, setMarkupPhoto] = useState<JobFileWithLocalUri | null>(null);
  const [transferredTallyItems, setTransferredTallyItems] = useState<MaterialTallyItem[] | null>(null);
  const isAdmin = profile?.role === "admin";

  // Job Actions bottom bar - see lib/job-actions.ts. Camera/Photo Library
  // use their own headless capture hook (independent of the Photo Markup
  // tab's `files` query above) so they work without that tab mounted.
  const photoCapture = useJobPhotoCapture(id);
  const { order: actionOrder, quickActions, setOrder: setActionOrder } = useJobActionOrder();
  const [quickNoteModalVisible, setQuickNoteModalVisible] = useState(false);
  const [actionsSheetVisible, setActionsSheetVisible] = useState(false);
  // Which channel's chooser is open (On The Way template vs. a custom
  // message) - the Email/SMS quick actions both route through this instead
  // of jumping straight to compose, since On The Way used to be its own
  // standalone button and is now a template offered from both.
  const [messageChoiceChannel, setMessageChoiceChannel] = useState<"email" | "sms" | null>(null);

  // Only fetched once the person actually opens Job Costing (not needed for
  // the Details tab's plain quote/invoice number lists above) - avoids a
  // couple of extra round trips on every job screen visit for a tab most
  // views of this screen won't touch.
  const quoteIds = (linkedQuotes ?? []).map((q) => q.id).join(",");
  const invoiceIds = (linkedInvoices ?? []).map((inv) => inv.id).join(",");

  const { data: quoteLineItems, loading: quoteLineItemsLoading } = useSupabaseFetch<QuoteLineItem[]>(async () => {
    const ids = quoteIds ? quoteIds.split(",") : [];
    if (!isOnline || activeTab !== "costing" || ids.length === 0) return [];
    const { data, error } = await supabase.from("quote_line_items").select("*").in("quote_id", ids).eq("in_quote_total", true);
    if (error) throw error;
    return (data ?? []) as QuoteLineItem[];
  }, [isOnline, activeTab, quoteIds]);

  const { data: invoiceLineItems, loading: invoiceLineItemsLoading } = useSupabaseFetch<InvoiceLineItem[]>(async () => {
    const ids = invoiceIds ? invoiceIds.split(",") : [];
    if (!isOnline || activeTab !== "costing" || ids.length === 0) return [];
    const { data, error } = await supabase.from("invoice_line_items").select("*").in("invoice_id", ids);
    if (error) throw error;
    return (data ?? []) as InvoiceLineItem[];
  }, [isOnline, activeTab, invoiceIds]);

  // crew/materials live in their own child tables (line_item_rework_schema
  // migration) rather than as columns on quote_line_items/invoice_line_items
  // itself - fetched separately here, keyed by the parent line item's id,
  // and attached below before costing, same as desktop JobCosting.tsx.
  const quoteLineItemIds = (quoteLineItems ?? []).map((i) => i.id).join(",");
  const invoiceLineItemIds = (invoiceLineItems ?? []).map((i) => i.id).join(",");

  const { data: quoteLineItemCrew } = useSupabaseFetch<(LineItemCrewInput & { quote_line_item_id: string })[]>(async () => {
    const ids = quoteLineItemIds ? quoteLineItemIds.split(",") : [];
    if (!isOnline || activeTab !== "costing" || ids.length === 0) return [];
    const { data, error } = await supabase.from("quote_line_item_crew").select("*").in("quote_line_item_id", ids);
    if (error) throw error;
    return (data ?? []) as (LineItemCrewInput & { quote_line_item_id: string })[];
  }, [isOnline, activeTab, quoteLineItemIds]);
  const { data: quoteLineItemMaterials } = useSupabaseFetch<(LineItemMaterialInput & { quote_line_item_id: string })[]>(async () => {
    const ids = quoteLineItemIds ? quoteLineItemIds.split(",") : [];
    if (!isOnline || activeTab !== "costing" || ids.length === 0) return [];
    const { data, error } = await supabase.from("quote_line_item_materials").select("*").in("quote_line_item_id", ids);
    if (error) throw error;
    return (data ?? []) as (LineItemMaterialInput & { quote_line_item_id: string })[];
  }, [isOnline, activeTab, quoteLineItemIds]);
  const { data: invoiceLineItemCrew } = useSupabaseFetch<(LineItemCrewInput & { invoice_line_item_id: string })[]>(async () => {
    const ids = invoiceLineItemIds ? invoiceLineItemIds.split(",") : [];
    if (!isOnline || activeTab !== "costing" || ids.length === 0) return [];
    const { data, error } = await supabase.from("invoice_line_item_crew").select("*").in("invoice_line_item_id", ids);
    if (error) throw error;
    return (data ?? []) as (LineItemCrewInput & { invoice_line_item_id: string })[];
  }, [isOnline, activeTab, invoiceLineItemIds]);
  const { data: invoiceLineItemMaterials } = useSupabaseFetch<(LineItemMaterialInput & { invoice_line_item_id: string })[]>(async () => {
    const ids = invoiceLineItemIds ? invoiceLineItemIds.split(",") : [];
    if (!isOnline || activeTab !== "costing" || ids.length === 0) return [];
    const { data, error } = await supabase.from("invoice_line_item_materials").select("*").in("invoice_line_item_id", ids);
    if (error) throw error;
    return (data ?? []) as (LineItemMaterialInput & { invoice_line_item_id: string })[];
  }, [isOnline, activeTab, invoiceLineItemIds]);

  // Same Cost of Ops Labour roster desktop's JobCosting.tsx costs labour
  // against, instead of whatever rate a quote line happened to be priced
  // at - see lineItemLabourCostCents's own comment.
  const { data: costOfOpsSettings } = useSupabaseFetch<CostOfOpsSettings | null>(async () => {
    if (!isOnline || activeTab !== "costing") return null;
    const { data, error } = await supabase.from("cost_of_ops_settings").select("*").maybeSingle();
    if (error) throw error;
    return data as CostOfOpsSettings | null;
  }, [isOnline, activeTab]);
  const { data: labourCostEntries } = useSupabaseFetch<LabourCostEntry[]>(async () => {
    if (!isOnline || activeTab !== "costing") return [];
    const { data, error } = await supabase.from("labour_cost_entries").select("*");
    if (error) throw error;
    return (data ?? []) as LabourCostEntry[];
  }, [isOnline, activeTab]);
  const trueLabourRateCents =
    costOfOpsSettings && labourCostEntries ? averageLabourCostPerHourCents(calculateLabour(labourCostEntries, costOfOpsSettings)) : 0;

  const costingDocs: CostingDoc[] = [
    ...(linkedQuotes ?? []).map((q) => ({
      id: q.id,
      type: "quote" as const,
      number: q.quote_number,
      status: q.status,
      total_cents: q.total_cents,
    })),
    ...(linkedInvoices ?? []).map((inv) => ({
      id: inv.id,
      type: "invoice" as const,
      number: inv.invoice_number,
      status: inv.status,
      total_cents: inv.total_cents,
    })),
  ];

  // Financial totals (labour/material/charged/margin/NTE) must count each
  // quote only once: a quote that's since been converted to an invoice
  // (invoices.quote_id points back at it) stays linked to the job as BOTH
  // rows, so summing every linked quote and every linked invoice double
  // counted it. costingDocs above deliberately stays unfiltered (it's the
  // "every document for this job" list), but every total below is derived
  // from this deduped set instead: the invoice wins once a quote has been
  // converted, and a void invoice (which never actually billed anything)
  // is dropped too, same convention Analytics.tsx's own revenue calc uses.
  const convertedQuoteIds = new Set((linkedInvoices ?? []).map((inv) => inv.quote_id).filter((qid): qid is string => qid != null));
  const costingQuotes = (linkedQuotes ?? []).filter((q) => !convertedQuoteIds.has(q.id));
  const costingInvoices = (linkedInvoices ?? []).filter((inv) => inv.status !== "void");
  const costingQuoteIds = new Set(costingQuotes.map((q) => q.id));
  const costingInvoiceIds = new Set(costingInvoices.map((inv) => inv.id));

  const quoteCrewByItem = groupLineItemChildrenById(quoteLineItemCrew ?? [], (r) => r.quote_line_item_id);
  const quoteMaterialsByItem = groupLineItemChildrenById(quoteLineItemMaterials ?? [], (r) => r.quote_line_item_id);
  const invoiceCrewByItem = groupLineItemChildrenById(invoiceLineItemCrew ?? [], (r) => r.invoice_line_item_id);
  const invoiceMaterialsByItem = groupLineItemChildrenById(invoiceLineItemMaterials ?? [], (r) => r.invoice_line_item_id);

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
  // GST-inclusive - what the client/agency is actually billed. Used for
  // display and for the NTE guardrail below (an NTE limit is authorised as
  // a real, tax-inclusive dollar figure), not for margin - see
  // totalChargedExGstCents for that.
  const totalChargedCents =
    costingQuotes.reduce((sum, q) => sum + q.total_cents, 0) + costingInvoices.reduce((sum, inv) => sum + inv.total_cents, 0);
  // NTE (Not-To-Exceed) guardrail - see Workflow 2 of the Real Estate &
  // Strata spec. totalChargedCents above already sums every quote/invoice
  // linked to this job regardless of which tab is open (only the line-item
  // breakdown queries are gated on activeTab === "costing"), so this check
  // is safe to run even from the Details tab where stage changes happen.
  const isNteExceeded = job?.is_real_estate_job && job.nte_limit_cents != null && totalChargedCents > job.nte_limit_cents;
  // Margin here is "charged minus cost", i.e. it treats the line item
  // markup% as the margin - matching how computeLineItemUnitPriceCents
  // already builds markup into the rate. Compared against the GST-exclusive
  // charged total (subtotal_cents, not total_cents) so margin isn't
  // comparing a tax-inclusive figure against labour/material cost, which is
  // always GST-exclusive.
  const totalChargedExGstCents =
    costingQuotes.reduce((sum, q) => sum + q.subtotal_cents, 0) + costingInvoices.reduce((sum, inv) => sum + inv.subtotal_cents, 0);
  const marginCents = totalChargedExGstCents - (totalLabourCents + totalMaterialCents);
  const marginPercent = totalChargedExGstCents > 0 ? (marginCents / totalChargedExGstCents) * 100 : 0;
  const costingLoading = quoteLineItemsLoading || invoiceLineItemsLoading;

  const [noteText, setNoteText] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskError, setTaskError] = useState<string | null>(null);

  // --- Automated field messages (On The Way / Review Request) ---
  // Inserted directly into the local PowerSync-synced scheduled_
  // communications table (tenant-wide writable - see the communication_
  // engine migration's RLS), not sent from the device itself - the whole
  // point of the queue table is that scheduling and sending are decoupled,
  // so this works with no reception (see process-scheduled-comms's own
  // comment for the dispatcher side). {tech_first_name}/{eta_minutes} are
  // rendered right here, since they come from this exact tap (who's
  // driving, what ETA they typed) and have nowhere else to be
  // reconstructed from later - every other token in the template
  // ({client_*}/{job_*}/{site_address}/{company_*}) is left raw for the
  // dispatcher to resolve server-side once it's back online, which is what
  // lets this queue entirely offline without needing company details this
  // device doesn't have synced at all (tenants isn't a PowerSync table).
  const queueScheduledCommunication = async (
    triggerKey: string,
    scheduleContext?: { eta_minutes: number }
  ): Promise<{ queued: boolean; sentImmediately: boolean }> => {
    if (!profile || !job) return { queued: false, sentImmediately: false };
    const rule = communicationRules.find((r) => r.trigger_key === triggerKey);
    if (!rule || !rule.is_enabled) return { queued: false, sentImmediately: false };

    const matchingTemplates = communicationTemplates.filter(
      (t) => t.trigger_key === triggerKey && t.is_active && (rule.channel === "both" || rule.channel === t.type)
    );
    if (matchingTemplates.length === 0) return { queued: false, sentImmediately: false };

    const techFirstName = profile.full_name.trim().split(/\s+/)[0] ?? profile.full_name;
    const now = new Date().toISOString();
    const insertedIds: string[] = [];

    for (const template of matchingTemplates) {
      const recipient = template.type === "sms" ? (client?.phone ?? "") : (client?.email ?? "");
      const partialContext = scheduleContext
        ? {
            schedule: {
              tech_first_name: techFirstName,
              booking_date: null,
              booking_start_time: null,
              eta_minutes: scheduleContext.eta_minutes,
            },
          }
        : undefined;
      const renderedBody = partialContext ? renderTemplate(template.body, partialContext) : template.body;
      const renderedSubject = template.subject
        ? partialContext
          ? renderTemplate(template.subject, partialContext)
          : template.subject
        : null;

      const rowId = uuidv4();
      await powersync.execute(
        `INSERT INTO scheduled_communications
           (id, tenant_id, entity_type, entity_id, trigger_key, template_id, channel, recipient_phone_or_email, rendered_subject, rendered_body, scheduled_for, status, created_at)
         VALUES (?, ?, 'job', ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [
          rowId,
          profile.tenant_id,
          job.id,
          triggerKey,
          template.id,
          template.type,
          recipient,
          renderedSubject,
          renderedBody,
          now,
          now,
        ]
      );
      insertedIds.push(rowId);
    }

    // Best-effort "send it right now" instead of waiting for the next cron
    // sweep - see lib/dispatch-now.ts. Only attempted while online; offline
    // it just falls back to the queue exactly as before, no different than
    // if this call didn't exist.
    let sentImmediately = false;
    if (isOnline) {
      const results = await Promise.all(insertedIds.map((rowId) => triggerImmediateDispatch(rowId)));
      sentImmediately = results.length > 0 && results.every(Boolean);
    }

    return { queued: true, sentImmediately };
  };

  const [onTheWayModalVisible, setOnTheWayModalVisible] = useState(false);
  const [etaMinutes, setEtaMinutes] = useState("");
  const [onTheWayError, setOnTheWayError] = useState<string | null>(null);

  const handleSendOnTheWay = async () => {
    const eta = Number(etaMinutes);
    if (!etaMinutes.trim() || Number.isNaN(eta) || eta < 0) {
      setOnTheWayError("Enter a valid number of minutes");
      return;
    }
    const result = await queueScheduledCommunication("job_on_the_way", { eta_minutes: eta });
    if (!result.queued) {
      setOnTheWayError("This message is turned off in Settings > Automation & Messaging, or has no active template.");
      return;
    }
    setOnTheWayModalVisible(false);
    setEtaMinutes("");
    setOnTheWayError(null);
    Alert.alert(
      result.sentImmediately ? "Sent" : "Queued",
      result.sentImmediately
        ? "The On The Way message has been sent."
        : "The message is queued and will send shortly (next sync/cron sweep)."
    );
  };

  // Manual only - this used to auto-prompt on entering a closed lifecycle
  // stage (see handleStageChange above), but that auto-send behaviour was
  // reworked so both platforms now leave it entirely up to the user to tap
  // Send, from this same On The Way/SMS/Email chooser.
  const handleSendReviewRequest = async () => {
    const result = await queueScheduledCommunication("job_review_request");
    if (!result.queued) {
      Alert.alert("Not sent", "This message is turned off in Settings > Automation & Messaging, or has no active template.");
      return;
    }
    Alert.alert(
      result.sentImmediately ? "Sent" : "Queued",
      result.sentImmediately
        ? "The review request has been sent."
        : "The review request is queued and will send shortly (next sync/cron sweep)."
    );
  };

  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);
  const [stagePickerVisible, setStagePickerVisible] = useState(false);

  const handleCategoryChange = async (next: ServiceCategory | null) => {
    await powersync.execute("UPDATE job_cards SET service_category_id = ? WHERE id = ?", [next?.id ?? null, id]);
  };

  const [nteModalVisible, setNteModalVisible] = useState(false);
  const [nteRequesting, setNteRequesting] = useState(false);
  const [nteRequestError, setNteRequestError] = useState<string | null>(null);

  const handleStageChange = async (next: JobLifecycleStage | null) => {
    const wasClosed = stage?.is_closed ?? false;
    // NTE guardrail: block entering a closed (job-done) stage while over
    // budget and not yet PM-approved - see Workflow 2 of the Real Estate &
    // Strata spec. Checked before the UPDATE runs, not after, so an
    // over-budget job never actually reaches the closed stage in the first
    // place (no undo needed).
    if (next?.is_closed && !wasClosed && isNteExceeded && !job?.nte_exceeded_approved) {
      setNteRequestError(null);
      setNteModalVisible(true);
      return;
    }
    await powersync.execute("UPDATE job_cards SET lifecycle_stage_id = ? WHERE id = ?", [next?.id ?? null, id]);
    // Key Tracking Lifecycle step 3 (see Workflow 3 of the Real Estate &
    // Strata spec) - prompt for the key's return the same "just finished"
    // moment the review-request prompt above fires on, only when there's
    // an actual outstanding (not yet returned) key log for this job.
    if (next?.is_closed && !wasClosed && keyLog && keyLog.status !== "returned") {
      Alert.alert(
        "Return key?",
        `Did you return Key Tag #${keyLog.key_tag_number} to ${agency?.name ?? "the agency"}?`,
        [
          { text: "Not yet", style: "cancel" },
          { text: "Yes, returned", onPress: () => handleKeyStatusChange("returned") },
        ]
      );
    }
  };

  // Requests PM sign-off on the over-budget amount - see Workflow 2 of the
  // Real Estate & Strata spec. Unlike queueScheduledCommunication above,
  // the recipient here is the property manager (not the client), so this
  // doesn't reuse that helper - it builds its own scheduled_communications
  // row with the {nte_*} tokens already rendered, same "render before
  // insert" approach queueScheduledCommunication uses for {tech_first_name}/
  // {eta_minutes}. Requires connectivity (unlike the queue-only helpers
  // above) since generating the token itself is a real Postgres round trip
  // (generate_job_nte_variation_link), not something that can be queued
  // offline the way a plain scheduled_communications insert can.
  const handleRequestNteVariation = async () => {
    if (!profile || !job || !isOnline) {
      setNteRequestError("Requesting a variation needs an internet connection.");
      return;
    }
    setNteRequesting(true);
    setNteRequestError(null);
    try {
      const approvalPageUrl = process.env.EXPO_PUBLIC_APPROVAL_PAGE_URL;
      if (!approvalPageUrl) {
        throw new Error("Approval page URL not configured - set EXPO_PUBLIC_APPROVAL_PAGE_URL in .env (see docs/SETUP.md)");
      }
      const rule = communicationRules.find((r) => r.trigger_key === "job_nte_variation_request");
      if (!rule || !rule.is_enabled) {
        throw new Error("The 'NTE Variation Request' message is turned off in Settings > Automation & Messaging");
      }
      const matchingTemplates = communicationTemplates.filter(
        (t) => t.trigger_key === "job_nte_variation_request" && t.is_active && (rule.channel === "both" || rule.channel === t.type)
      );
      if (matchingTemplates.length === 0) throw new Error("No active 'NTE Variation Request' message template found");

      const recipientEmail = propertyManager?.email ?? agency?.billing_email ?? "";
      if (!recipientEmail) {
        throw new Error("No property manager or agency billing email on file to send this to.");
      }

      const { data: token, error: tokenError } = await supabase.rpc("generate_job_nte_variation_link", { p_job_id: job.id });
      if (tokenError) throw tokenError;
      const approvalLink = `${approvalPageUrl}?type=nte_variation&token=${token}`;
      const nteContext = { limit_cents: job.nte_limit_cents ?? 0, current_total_cents: totalChargedCents, approval_link: approvalLink };

      const now = new Date().toISOString();
      for (const template of matchingTemplates) {
        const renderedBody = renderTemplate(template.body, { nte: nteContext });
        const renderedSubject = template.subject ? renderTemplate(template.subject, { nte: nteContext }) : null;
        const rowId = uuidv4();
        await powersync.execute(
          `INSERT INTO scheduled_communications
             (id, tenant_id, entity_type, entity_id, trigger_key, template_id, channel, recipient_phone_or_email, rendered_subject, rendered_body, scheduled_for, status, created_at)
           VALUES (?, ?, 'job', ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
          [rowId, profile.tenant_id, job.id, "job_nte_variation_request", template.id, template.type, recipientEmail, renderedSubject, renderedBody, now, now]
        );
        await triggerImmediateDispatch(rowId);
      }

      setNteModalVisible(false);
      Alert.alert("Sent", "The budget variation request has been emailed to the property manager for approval.");
    } catch (e) {
      setNteRequestError(e instanceof Error ? e.message : "Failed to send the variation request");
    } finally {
      setNteRequesting(false);
    }
  };

  // --- Edit job title/description ---
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const openEditModal = () => {
    if (!job) return;
    setEditTitle(job.title);
    setEditDescription(job.description ?? "");
    setEditError(null);
    setEditModalVisible(true);
  };

  const handleSaveEdit = async () => {
    const result = createJobCardSchema.safeParse({
      client_id: job?.client_id,
      title: editTitle,
      description: editDescription,
    });
    if (!result.success) {
      setEditError(result.error.issues[0]?.message ?? "Invalid job");
      return;
    }

    await powersync.execute(
      "UPDATE job_cards SET title = ?, description = ?, updated_at = ? WHERE id = ?",
      [result.data.title, result.data.description || null, new Date().toISOString(), id]
    );
    setEditModalVisible(false);
  };

  // --- WorkDrive link ---
  const [workdriveModalVisible, setWorkdriveModalVisible] = useState(false);
  const [workdriveInput, setWorkdriveInput] = useState("");

  const openWorkdriveModal = () => {
    if (!job) return;
    setWorkdriveInput(job.workdrive_url ?? "");
    setWorkdriveModalVisible(true);
  };

  const handleSaveWorkdrive = async () => {
    await powersync.execute("UPDATE job_cards SET workdrive_url = ?, updated_at = ? WHERE id = ?", [
      workdriveInput || null,
      new Date().toISOString(),
      id,
    ]);
    setWorkdriveModalVisible(false);
  };

  // --- Lead source + referral partner - the phone version of desktop's
  // LeadSourceModal: pick where the job came from; picking the referral
  // source then asks who referred it, and picking anything else clears the
  // partner (same rule as desktop, so a partner never dangles on a non-
  // referral job). lead_sources and referral_partners aren't PowerSync
  // tables, so the options only load while online; the job itself still
  // updates via PowerSync like every other job_cards field on this screen.
  const { data: referralPartners } = useSupabaseFetch<ReferralPartner[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("referral_partners").select("*").order("contact_first_name");
    if (error) throw error;
    return data as ReferralPartner[];
  }, [isOnline]);
  const [referralPickerVisible, setReferralPickerVisible] = useState(false);
  const currentReferralPartner = (referralPartners ?? []).find((p) => p.id === job?.referral_partner_id) ?? null;
  const { data: leadSources } = useSupabaseFetch<LeadSource[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("lead_sources").select("*").order("sort_order");
    if (error) throw error;
    return data as LeadSource[];
  }, [isOnline]);
  const [leadSourcePickerVisible, setLeadSourcePickerVisible] = useState(false);
  const currentLeadSource = (leadSources ?? []).find((s) => s.id === job?.lead_source_id) ?? null;

  const openLeadSourcePicker = () => {
    if (!isOnline) {
      Alert.alert("You're offline", "Connect to the internet to change where this job came from.");
      return;
    }
    setLeadSourcePickerVisible(true);
  };

  const handleSelectLeadSource = async (source: LeadSource | null) => {
    await powersync.execute("UPDATE job_cards SET lead_source_id = ?, referral_partner_id = ?, updated_at = ? WHERE id = ?", [
      source?.id ?? null,
      source?.is_referral_source ? job?.referral_partner_id ?? null : null,
      new Date().toISOString(),
      id,
    ]);
    // Straight on to "who referred it?" - after the first picker has
    // finished closing, as two modals can't animate at once.
    if (source?.is_referral_source) setTimeout(() => setReferralPickerVisible(true), 400);
  };

  const handleSelectReferralPartner = async (partner: ReferralPartner | null) => {
    await powersync.execute("UPDATE job_cards SET referral_partner_id = ?, updated_at = ? WHERE id = ?", [
      partner?.id ?? null,
      new Date().toISOString(),
      id,
    ]);
  };

  // --- Real estate / strata assignment (retrofit an existing job, or edit
  // one already assigned) - same job_cards columns as the New Job form
  // (desktop's Jobs.tsx), previously only ever settable at creation there,
  // now writable from mobile too via PowerSync (job_cards is already
  // offline-writable, this just adds the missing UI). ---
  const [raModalVisible, setRaModalVisible] = useState(false);
  const [raIsRealEstate, setRaIsRealEstate] = useState(false);
  const [raAgencyId, setRaAgencyId] = useState<string | null>(null);
  const [raPropertyManagerId, setRaPropertyManagerId] = useState<string | null>(null);
  const [raPropertyId, setRaPropertyId] = useState<string | null>(null);
  const [raWorkOrderNumber, setRaWorkOrderNumber] = useState("");
  const [raNteLimit, setRaNteLimit] = useState("");
  const [raError, setRaError] = useState<string | null>(null);
  const [agencyPickerVisible, setAgencyPickerVisible] = useState(false);
  const [pmPickerVisible, setPmPickerVisible] = useState(false);
  const [propertyPickerVisible, setPropertyPickerVisible] = useState(false);

  const openRaModal = () => {
    if (!job) return;
    setRaIsRealEstate(job.is_real_estate_job);
    setRaAgencyId(job.agency_id);
    setRaPropertyManagerId(job.property_manager_id);
    setRaPropertyId(job.property_id);
    setRaWorkOrderNumber(job.work_order_number ?? "");
    setRaNteLimit(job.nte_limit_cents != null ? String(job.nte_limit_cents / 100) : "");
    setRaError(null);
    setRaModalVisible(true);
  };

  const raPmsForAgency = (allPropertyManagers ?? []).filter((pm) => pm.agency_id === raAgencyId);
  const raPropertiesForPm = (allProperties ?? []).filter((p) =>
    raPropertyManagerId ? p.property_manager_id === raPropertyManagerId : p.agency_id === raAgencyId
  );

  const handleSaveRa = async () => {
    const result = updateJobRealEstateAssignmentSchema.safeParse({
      is_real_estate_job: raIsRealEstate,
      agency_id: raIsRealEstate ? raAgencyId || undefined : undefined,
      property_manager_id: raIsRealEstate ? raPropertyManagerId || undefined : undefined,
      property_id: raIsRealEstate ? raPropertyId || undefined : undefined,
      work_order_number: raIsRealEstate ? raWorkOrderNumber || undefined : undefined,
      nte_limit_cents: raIsRealEstate && raNteLimit.trim() ? Math.round(Number(raNteLimit) * 100) : undefined,
    });
    if (!result.success) {
      setRaError(result.error.issues[0]?.message ?? "Invalid details");
      return;
    }
    if (result.data.is_real_estate_job && !result.data.agency_id) {
      setRaError("Pick an agency");
      return;
    }

    await powersync.execute(
      `UPDATE job_cards SET is_real_estate_job = ?, agency_id = ?, property_manager_id = ?, property_id = ?,
         work_order_number = ?, nte_limit_cents = ?, updated_at = ? WHERE id = ?`,
      [
        result.data.is_real_estate_job ? 1 : 0,
        result.data.agency_id || null,
        result.data.property_manager_id || null,
        result.data.property_id || null,
        result.data.work_order_number || null,
        result.data.nte_limit_cents ?? null,
        new Date().toISOString(),
        id,
      ]
    );
    setRaModalVisible(false);
  };

  const handleAddTask = async () => {
    const result = createTaskSchema.safeParse({ title: taskTitle, job_card_id: id });
    if (!result.success) {
      setTaskError(result.error.issues[0]?.message ?? "Invalid task");
      return;
    }
    if (!profile) return;

    const now = new Date().toISOString();
    try {
      await powersync.execute(
        `INSERT INTO tasks (id, tenant_id, job_card_id, title, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'todo', ?, ?, ?)`,
        [uuidv4(), profile.tenant_id, id, result.data.title, profile.id, now, now]
      );
    } catch (e) {
      setTaskError(getErrorMessage(e, "Failed to add task"));
      return;
    }
    setTaskTitle("");
    setTaskError(null);
  };

  const cycleTaskStatus = async (task: Task) => {
    await powersync.execute("UPDATE tasks SET status = ? WHERE id = ?", [NEXT_TASK_STATUS[task.status], task.id]);
  };

  // --- Eisenhower Matrix classification (same rules as tasks/[id].tsx) ---
  const [delegatePromptTaskId, setDelegatePromptTaskId] = useState<string | null>(null);
  const handleClassifyJobTask = async (task: Task, next: { is_urgent: boolean | null; is_important: boolean | null }) => {
    await powersync.execute("UPDATE tasks SET is_urgent = ?, is_important = ? WHERE id = ?", [
      axisParam(next.is_urgent),
      axisParam(next.is_important),
      task.id,
    ]);
    // Delegate quadrant + unassigned: prompt for an assignee, don't block if dismissed.
    if (taskQuadrant(next) === "delegate" && !task.assigned_to) {
      setDelegatePromptTaskId(task.id);
    }
  };
  const handleDelegateAssignee = async (p: Profile | null) => {
    if (!delegatePromptTaskId) return;
    await powersync.execute("UPDATE tasks SET assigned_to = ? WHERE id = ?", [p?.id ?? null, delegatePromptTaskId]);
    setDelegatePromptTaskId(null);
  };

  // Also used by the quick-note modal opened from the Job Actions bar (see
  // runJobAction below) - returns whether the note saved, so that modal
  // knows whether it's safe to close.
  const handleAddNote = async () => {
    const result = createJobNoteSchema.safeParse({ job_card_id: id, body: noteText });
    if (!result.success) {
      setNoteError(result.error.issues[0]?.message ?? "Note can't be empty");
      return false;
    }
    if (!profile) return false;

    await powersync.execute(
      "INSERT INTO job_notes (id, tenant_id, job_card_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [uuidv4(), profile.tenant_id, id, profile.id, result.data.body, new Date().toISOString()]
    );
    setNoteText("");
    setNoteError(null);
    return true;
  };

  const runJobAction = (actionId: JobActionId) => {
    switch (actionId) {
      case "notes":
        setQuickNoteModalVisible(true);
        return;
      case "camera":
        photoCapture.openCamera();
        return;
      case "photoLibrary":
        photoCapture.pickFromLibrary();
        return;
      case "phone":
        if (!client?.phone) {
          Alert.alert("No phone number", "This client has no phone number on file.");
          return;
        }
        callPhone(client.phone);
        return;
      case "sms":
        if (!client?.phone) {
          Alert.alert("No phone number", "This client has no phone number on file.");
          return;
        }
        setMessageChoiceChannel("sms");
        return;
      case "email":
        setMessageChoiceChannel("email");
        return;
      case "forms":
        setCreateReportSearch("");
        setCreateReportError(null);
        setCreateReportModalVisible(true);
        return;
    }
  };

  const styles = useThemedStyles(createStyles);

  // isLoading only covers the FIRST query result - once PowerSync's local
  // query has resolved at all (even to an empty result set), isLoading is
  // false and job stays undefined forever if this id genuinely isn't in
  // the local sync set (deleted, not yet synced, or a stale deep link).
  // The old version of this screen showed a bare "Loading..." with no back
  // button in BOTH cases, which meant a job that would never load trapped
  // the person on this screen with no way back to the jobs list short of
  // force-closing the app. Every branch below keeps the same back button
  // the loaded screen has, so that trap can't happen regardless of why
  // `job` is missing.
  // Back always lands on the job list. router.back() went to wherever the
  // job was opened from (e.g. Home), leaving this card on top of the Jobs
  // tab with no list underneath it. dismissTo goes back to the list if it's
  // underneath, and otherwise swaps this card for it.
  const backToJobList = () => router.dismissTo("/jobs");

  if (!job) {
    return (
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        <StatusBar style="light" />
        <View style={styles.section}>
          <View style={styles.titleRow}>
            <BackButton onPress={backToJobList} />
          </View>
          <Text style={styles.empty}>{jobLoading ? "Loading..." : "This job couldn't be found - it may have been deleted."}</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <>
    <StatusBar style="light" />
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : "height"}>
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
      <View style={styles.section}>
        <View style={styles.titleRow}>
          <BackButton onPress={backToJobList} />
          <Text style={styles.number}>{job.number ?? "Pending sync"}</Text>
          <Pressable onPress={openEditModal}>
            <Text style={styles.link}>Edit</Text>
          </Pressable>
        </View>
        <Text accessibilityRole="header" style={styles.title}>{job.title}</Text>

        {client ? (
          <Pressable accessibilityRole="button" style={styles.clientCard} onPress={() => router.push(`/sales/clients/${client.id}`)}>
            <Text style={styles.clientCardName}>{client.name}</Text>
          </Pressable>
        ) : null}
        <JobTimerButton jobCardId={job.id} />

        {jobAddress ? (
          <Pressable accessibilityRole="button" style={styles.clientCard} onPress={() => openInMaps(jobAddress)}>
            <Text style={styles.clientCardName}>
              📍 {jobSite?.label ? `${jobSite.label}: ` : ""}
              {jobAddress}
            </Text>
          </Pressable>
        ) : job.site_id && !jobSite && !siteLoading ? (
          <View style={styles.clientCard}>
            <Text style={styles.clientCardName}>📍 Job address hasn't synced to this phone yet</Text>
          </View>
        ) : null}
        {client?.phone ? (
          <Pressable accessibilityRole="button" style={styles.clientCard} onPress={() => callPhone(client.phone as string)}>
            <Text style={styles.clientCardName}>📞 {client.phone}</Text>
          </Pressable>
        ) : null}

        {client ? <MembershipStatusCard clientId={client.id} jobCardId={job.id} /> : null}

        <View style={styles.shortcutRow}>
          <Pressable
            style={styles.bigLinkRow}
            onPress={() => router.push({ pathname: "/jobs/billing", params: { jobCardId: job.id } })}
          >
            <Text style={styles.bigLinkLabel}>Billing</Text>
            <Text style={styles.bigLinkMeta}>
              {(linkedQuotes ?? []).length + (linkedInvoices ?? []).length} item
              {(linkedQuotes ?? []).length + (linkedInvoices ?? []).length === 1 ? "" : "s"} ›
            </Text>
          </Pressable>

          <Pressable
            style={styles.bigLinkRow}
            onPress={() => router.push({ pathname: "/jobs/diary", params: { jobCardId: job.id } })}
          >
            <Text style={styles.bigLinkLabel}>Diary</Text>
            <Text style={styles.bigLinkMeta}>Notes · Photos · Files ›</Text>
          </Pressable>
        </View>

        {isAdmin && !!stage?.is_closed && (
          <CaseStudyApproval key={job.id} jobId={job.id} online={!!isOnline} />
        )}

        {job.is_real_estate_job ? (
          <View style={styles.agencyCard}>
            <View style={styles.titleRow}>
              <Text style={styles.agencyBadge}>AGENCY JOB</Text>
              <Pressable onPress={openRaModal}>
                <Text style={styles.link}>Edit</Text>
              </Pressable>
            </View>
            {agency ? <Text style={styles.clientCardName}>{agency.name}</Text> : null}
            <Pressable onPress={openRaModal}>
              <Text style={styles.clientCardMeta}>Work order: {job.work_order_number ?? "Not set"}</Text>
            </Pressable>
            {job.nte_limit_cents != null ? (
              <Text style={styles.clientCardMeta}>NTE limit: {formatCentsAsAud(job.nte_limit_cents)}</Text>
            ) : null}
            {isNteExceeded ? (
              <Text style={styles.nteExceededText}>
                {job.nte_exceeded_approved ? "Over NTE limit - variation approved" : "Over NTE limit - PM approval required to complete"}
              </Text>
            ) : null}

            {property?.key_tag_number ? (
              <View style={styles.keyRow}>
                <Text style={styles.clientCardMeta}>
                  Key: {property.key_tag_number} {keyLog ? `(${keyLog.status.replace("_", " ")})` : "(at office)"}
                </Text>
                {!keyLog || keyLog.status === "returned" ? (
                  <Pressable onPress={handleKeyPickedUp}>
                    <Text style={styles.link}>Keys Picked Up</Text>
                  </Pressable>
                ) : keyLog.status === "picked_up" ? (
                  <Pressable onPress={() => handleKeyStatusChange("in_van")}>
                    <Text style={styles.link}>Mark In Van</Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={() => handleKeyStatusChange("returned")}>
                    <Text style={styles.link}>Mark Returned</Text>
                  </Pressable>
                )}
              </View>
            ) : null}
            {keyActionError ? <Text style={styles.error}>{keyActionError}</Text> : null}
          </View>
        ) : null}
      </View>

      <View style={styles.tabRow}>
        <Pressable
          style={[styles.tabButton, activeTab === "details" && styles.tabButtonActive]}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "details" }}
          onPress={() => setActiveTab("details")}
        >
          <Text style={[styles.tabButtonText, activeTab === "details" && styles.tabButtonTextActive]}>Details</Text>
        </Pressable>
        {isAdmin ? (
          <Pressable
            style={[styles.tabButton, activeTab === "costing" && styles.tabButtonActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === "costing" }}
            onPress={() => setActiveTab("costing")}
          >
            <Text style={[styles.tabButtonText, activeTab === "costing" && styles.tabButtonTextActive]}>Job Costing</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={[styles.tabButton, activeTab === "tools" && styles.tabButtonActive]}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "tools" }}
          onPress={() => setActiveTab("tools")}
        >
          <Text style={[styles.tabButtonText, activeTab === "tools" && styles.tabButtonTextActive]}>Job Tools</Text>
        </Pressable>
      </View>

      {activeTab === "tools" ? (
        <View style={styles.section}>
          <Text style={styles.subtitle}>Roof Area</Text>
          <MeasureRoofTool jobCardId={id} />

          <Text style={[styles.subtitle, { marginTop: 20 }]}>Linear Measurer</Text>
          <LinearMeasurerTool jobCardId={id} />

          <Text style={[styles.subtitle, { marginTop: 20 }]}>Material Tally</Text>
          <MaterialTallyCounter jobCardId={id} onTransferToOrder={(items) => setTransferredTallyItems(items)} />

          <Text style={[styles.subtitle, { marginTop: 20 }]}>Concrete Calculator</Text>
          <ConcreteCalculatorTool jobCardId={id} />

          <Text style={[styles.subtitle, { marginTop: 20 }]}>Material Order</Text>
          <MaterialOrderFormTool
            jobCardId={id}
            prefillItems={transferredTallyItems}
            onConsumedPrefill={() => setTransferredTallyItems(null)}
          />

          <Text style={[styles.subtitle, { marginTop: 20 }]}>Leak Check</Text>
          <LeakCheckTool jobCardId={id} />

          <Text style={[styles.subtitle, { marginTop: 20 }]}>Photo Markup</Text>
          {markupPhoto ? (
            <PhotoMarkupEditor
              jobCardId={id}
              photoUri={markupPhoto.local_uri!}
              photoFileName={markupPhoto.file_name ?? "photo.jpg"}
              onSaved={() => setMarkupPhoto(null)}
              onCancel={() => setMarkupPhoto(null)}
            />
          ) : (
            <>
              <Text style={styles.subtitle}>Pick a photo to annotate. The annotated copy is saved as a new attachment.</Text>
              <View style={styles.markupGrid}>
                {files.filter((f) => f.local_uri).length === 0 ? (
                  <Text style={styles.empty}>No downloaded photos yet - add or open one from the Diary first.</Text>
                ) : (
                  files
                    .filter((f) => f.local_uri)
                    .map((f) => (
                      <Pressable key={f.id} style={styles.markupThumbWrap} onPress={() => setMarkupPhoto(f)}>
                        <Image source={{ uri: f.local_uri! }} style={styles.markupThumb} />
                      </Pressable>
                    ))
                )}
              </View>
            </>
          )}
        </View>
      ) : null}

      {activeTab === "costing" && isAdmin ? (
        !isOnline ? (
          <View style={styles.section}>
            <RequiresConnectionNotice label="Job costing" />
          </View>
        ) : (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Linked documents</Text>
            {costingDocs.map((doc) => (
              <Pressable
                key={doc.id}
                style={styles.costingDocRow}
                onPress={() => router.push(doc.type === "quote" ? `/sales/quotes/${doc.id}` : `/sales/invoices/${doc.id}`)}
              >
                <View>
                  <Text style={styles.costingDocNumber}>{doc.number}</Text>
                  <Text style={styles.costingDocMeta}>
                    {doc.type === "quote" ? "Quote" : "Invoice"} · {capitalize(doc.status)}
                  </Text>
                </View>
                <Text style={styles.costingDocTotal}>{formatCentsAsAud(doc.total_cents)}</Text>
              </Pressable>
            ))}
            {costingDocs.length === 0 ? (
              <Text style={styles.empty}>No quotes or invoices linked to this job yet.</Text>
            ) : costingLoading ? (
              <Text style={styles.empty}>Loading costing breakdown...</Text>
            ) : (
              <>
                <CostBreakdown labour={totalLabourCents} materials={totalMaterialCents} charged={totalChargedCents}
                  net={totalChargedExGstCents} margin={marginCents} percent={marginPercent} format={formatCentsAsAud}/>
                <Text style={styles.costingNote}>
                  {trueLabourRateCents > 0
                    ? `A legacy (non-itemised) line is costed at ${formatCentsAsAud(trueLabourRateCents)}/hr (the blended true cost from Cost of Ops > Labour), not whatever rate it was priced at.`
                    : "A legacy (non-itemised) line is costed at its own quoted rate - set up a roster in Cost of Ops > Labour to cost it against your real labour cost instead."}{" "}
                  An itemised line is always costed from its own crew/labour cost rate and materials, regardless of the above.
                </Text>
              </>
            )}
          </View>
        )
      ) : null}

      {activeTab === "details" || !isAdmin ? (
        <>
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Job Details</Text>
        <Text style={styles.workdriveLabel}>Category</Text>
        <PickerField accessibilityRole="button" style={styles.pickerField} onPress={() => setCategoryPickerVisible(true)}>
          <View style={styles.pickerFieldRow}>
            {category?.color ? <View style={[styles.swatch, { backgroundColor: category.color }]} /> : null}
            <Text style={category ? styles.pickerFieldText : styles.pickerFieldPlaceholder}>
              {category?.name ?? "No category"}
            </Text>
          </View>
        </PickerField>
        {category ? (
          <Pressable accessibilityRole="button" hitSlop={6} style={{minHeight: 44, justifyContent: "center", alignSelf: "flex-start"}} onPress={() => handleCategoryChange(null)}>
            <Text style={styles.clearLink}>Clear</Text>
          </Pressable>
        ) : null}

        <Text style={[styles.workdriveLabel, { marginTop: 12 }]}>Status</Text>
        <PickerField accessibilityRole="button" style={styles.pickerField} onPress={() => setStagePickerVisible(true)}>
          <View style={styles.pickerFieldRow}>
            {stage?.color ? <View style={[styles.swatch, { backgroundColor: stage.color }]} /> : null}
            <Text style={stage ? styles.pickerFieldText : styles.pickerFieldPlaceholder}>
              {stage?.name ?? "No stage"}
            </Text>
          </View>
        </PickerField>
        {stage ? (
          <Pressable accessibilityRole="button" hitSlop={6} style={{minHeight: 44, justifyContent: "center", alignSelf: "flex-start"}} onPress={() => handleStageChange(null)}>
            <Text style={styles.clearLink}>Clear</Text>
          </Pressable>
        ) : null}

        <Text style={[styles.workdriveLabel, { marginTop: 12 }]}>Lead source</Text>
        <PickerField style={styles.pickerField} onPress={openLeadSourcePicker}>
          <Text style={styles.pickerFieldText}>
            {currentLeadSource ? (
              <Text style={styles.leadSourceName}>{currentLeadSource.name}</Text>
            ) : job.lead_source_id ? (
              isOnline ? "Loading..." : "Recorded - go online to see it"
            ) : (
              "None"
            )}
            {currentReferralPartner ? ` · referred by ${partnerDisplayName(currentReferralPartner)}` : null}
            {currentLeadSource?.is_referral_source && !job.referral_partner_id ? <Text style={styles.leadSourceWarning}> · no referral partner linked</Text> : null}
          </Text>
        </PickerField>
        {currentLeadSource?.is_referral_source ? (
          <Pressable onPress={() => setReferralPickerVisible(true)} hitSlop={8}>
            <Text style={[styles.link, { fontSize: styles.clientCardMeta.fontSize, marginTop: 4 }]}>
              {job.referral_partner_id ? "Change referral partner" : "+ Link referral partner"}
            </Text>
          </Pressable>
        ) : null}

        {!job.is_real_estate_job ? (
          <Pressable onPress={openRaModal}>
            <Text style={styles.link}>Mark as real estate / strata job</Text>
          </Pressable>
        ) : null}

        <View style={styles.workdriveRow}>
          <Text style={styles.workdriveLabel}>WorkDrive</Text>
          <Pressable onPress={openWorkdriveModal}>
            <Text style={styles.link}>{job.workdrive_url ? "Edit link" : "+ Add link"}</Text>
          </Pressable>
        </View>
        {job.workdrive_url ? <Text style={styles.clientCardMeta}>{job.workdrive_url}</Text> : null}
      </View>

      <View style={styles.section}>
        <View style={styles.titleRow}>
          <Text style={styles.sectionTitle}>Job Description</Text>
          <Pressable onPress={openEditModal}>
            <Text style={styles.link}>Edit</Text>
          </Pressable>
        </View>
        {job.description ? (
          <Text style={styles.description}>{job.description}</Text>
        ) : (
          <Text style={styles.empty}>No description yet. Tap Edit to add one.</Text>
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{job.property_id ? "Property assets" : "Client assets"}</Text>
        <JobAssetsSection jobCardId={id} clientId={job.client_id ?? null} propertyId={job.property_id ?? null} siteId={job.site_id ?? null} />
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Tasks</Text>
        {jobTasks.map((t) => (
          <View key={t.id} style={styles.taskItem}>
            <Pressable style={styles.taskRow} onPress={() => router.push(`/tasks/${t.id}`)}>
              <Text style={styles.taskRowTitle}>{t.title}</Text>
              <Pressable
                style={styles.taskStatusBadge}
                onPress={(e) => {
                  e.stopPropagation();
                  cycleTaskStatus(t);
                }}
              >
                <Text style={styles.taskStatusBadgeText}>{TASK_STATUS_LABELS[t.status]}</Text>
              </Pressable>
            </Pressable>
            <View style={styles.taskMatrixRow}>
              <QuadrantBadge quadrant={taskQuadrant(t)} overdue={isOverdue(t)} />
            </View>
            <QuadrantToggleRow
              isUrgent={t.is_urgent}
              isImportant={t.is_important}
              onChange={(next) => handleClassifyJobTask(t, next)}
              compact
            />
          </View>
        ))}
        {jobTasks.length === 0 ? <Text style={styles.empty}>No tasks linked to this job.</Text> : null}
        {profile?.role === "admin" ? (
          <View style={styles.addTaskRow}>
            <View style={{ flex: 1 }}>
              <ThemedFormField label="Add a task" placeholder="Task title" value={taskTitle} onChangeText={setTaskTitle} />
            </View>
            <Pressable style={styles.button} onPress={handleAddTask}>
              <Text style={styles.buttonText}>Add</Text>
            </Pressable>
          </View>
        ) : null}
        {taskError ? <Text style={styles.error}>{taskError}</Text> : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Contacts</Text>
        <Readout label="Primary" value={client?.name ?? "—"} onPress={client ? () => router.push(`/sales/clients/${client.id}`) : undefined} />
        {(clientContacts ?? [])
          .filter((c) => !c.is_primary)
          .map((c) => (
            <View key={c.id} style={styles.contactRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.contactName}>
                  {c.name}
                  {c.role ? ` · ${c.role}` : ""}
                </Text>
                {c.phone ? (
                  <Pressable onPress={() => callPhone(c.phone as string)}>
                    <Text style={styles.clientCardMeta}>{c.phone}</Text>
                  </Pressable>
                ) : null}
              </View>
              <Pressable onPress={() => handleRemoveContact(c.id)} hitSlop={8}>
                <Text style={styles.error}>Remove</Text>
              </Pressable>
            </View>
          ))}
        <View style={{ gap: 8, marginTop: 10 }}>
          <ThemedFormField label="Name" placeholder="Contact name" value={contactName} onChangeText={setContactName} />
          <ThemedFormField label="Role (optional)" placeholder="e.g. Tenant, Second Homeowner" value={contactRole} onChangeText={setContactRole} />
          <ThemedFormField label="Phone (optional)" placeholder="Phone" value={contactPhone} onChangeText={setContactPhone} keyboardType="phone-pad" />
          <ThemedFormField label="Email (optional)" placeholder="Email" value={contactEmail} onChangeText={setContactEmail} keyboardType="email-address" />
          {contactError ? <Text style={styles.error}>{contactError}</Text> : null}
          <Pressable style={styles.button} onPress={handleAddContact}>
            <Text style={styles.buttonText}>Add contact</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Upcoming Bookings</Text>
        {(upcomingBookings ?? []).map((event) => (
          <Pressable key={event.id} style={styles.linkedRow} onPress={() => router.push(`/calendar/${event.id}`)}>
            <View style={{ flex: 1 }}>
              <Text style={styles.linkedRowText}>{event.title}</Text>
              <Text style={styles.clientCardMeta}>
                {new Date(event.start_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
              </Text>
            </View>
          </Pressable>
        ))}
        {isOnline && (upcomingBookings ?? []).length === 0 ? (
          <Text style={styles.empty}>No upcoming bookings linked to this job.</Text>
        ) : null}
        {!isOnline ? (
          <Text style={styles.empty}>Connect to view or schedule bookings.</Text>
        ) : (
          <Pressable
            style={styles.linkButton}
            onPress={() => router.push({ pathname: "/calendar/new", params: { jobCardId: job.id } })}
          >
            <Text style={styles.linkButtonText}>+ Schedule booking for this job</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Forms & Certificates</Text>
        {(linkedReports ?? []).map((r) => (
          <Pressable key={r.id} style={styles.linkedRow} onPress={() => router.push(`/reports/instance/${r.id}`)}>
            <Text style={styles.linkedRowText}>
              {r.status.charAt(0).toUpperCase() + r.status.slice(1)}
              {r.completed_at ? ` - ${new Date(r.completed_at).toLocaleDateString("en-AU")}` : ""}
            </Text>
          </Pressable>
        ))}
        {isOnline && linkedReports?.length === 0 ? <Text style={styles.empty}>No reports linked to this job.</Text> : null}
        {!isOnline ? (
          <Text style={styles.empty}>Connect to view or create reports.</Text>
        ) : isAdmin ? (
          <View style={styles.reportActionsRow}>
            <Pressable
              style={styles.linkButton}
              onPress={() => {
                setCreateReportSearch("");
                setCreateReportError(null);
                setCreateReportModalVisible(true);
              }}
            >
              <Text style={styles.linkButtonText}>+ Create New Form</Text>
            </Pressable>
            <Pressable
              style={styles.linkButton}
              onPress={() => {
                setLinkReportError(null);
                setLinkReportModalVisible(true);
              }}
            >
              <Text style={styles.linkButtonText}>Link Existing Report</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={styles.section}>
        <View style={styles.titleRow}>
          <Text style={styles.sectionTitle}>Subcontractors</Text>
          {isOnline && isAdmin ? (
            <Pressable onPress={() => setAssignSubModalVisible(true)}>
              <Text style={styles.link}>+ Assign</Text>
            </Pressable>
          ) : null}
        </View>
        {(linkedPurchaseOrders ?? []).map((po) => {
          const sub = (allSubcontractors ?? []).find((s) => s.id === po.subcontractor_id);
          return (
            <Pressable key={po.id} style={styles.linkedRow} onPress={() => router.push(`/subcontractors/purchase-order/${po.id}`)}>
              <Text style={styles.linkedRowText}>
                {po.po_number ?? "Pending"} - {sub?.company_name ?? "Unknown subcontractor"} ({po.is_quote_request ? "Quote Request" : "Work Order"})
              </Text>
            </Pressable>
          );
        })}
        {isOnline && linkedPurchaseOrders?.length === 0 ? (
          <Text style={styles.empty}>No subcontractor work orders or quote requests for this job yet.</Text>
        ) : null}
        {!isOnline ? <Text style={styles.empty}>Connect to view or assign subcontractors.</Text> : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Communication Log</Text>
        <ThemedCommunicationLog
          entities={[
            { entityType: "job", entityId: job.id },
            ...(linkedQuotes ?? []).map((q) => ({ entityType: "quote" as const, entityId: q.id })),
            ...(linkedInvoices ?? []).map((inv) => ({ entityType: "invoice" as const, entityId: inv.id })),
          ]}
        />
      </View>
        </>
      ) : null}
    </ScrollView>
    </KeyboardAvoidingView>

    {activeTab === "details" || !isAdmin ? (
      <JobActionsBar quickActions={quickActions} onAction={runJobAction} onMore={() => setActionsSheetVisible(true)} />
    ) : null}
    </SafeAreaView>

    <MultiCaptureCamera
      visible={photoCapture.cameraVisible}
      onClose={() => photoCapture.setCameraVisible(false)}
      onDone={photoCapture.handleCameraDone}
    />

    <ThemedModal visible={quickNoteModalVisible} onClose={() => setQuickNoteModalVisible(false)}>
      <Text style={styles.modalTitle}>Add Note</Text>
      <ThemedFormField label="Note" placeholder="Note" value={noteText} onChangeText={setNoteText} multiline style={styles.multiline} />
      {noteError ? <Text style={styles.error}>{noteError}</Text> : null}
      <View style={styles.modalActions}>
        <Pressable onPress={() => setQuickNoteModalVisible(false)}>
          <Text style={styles.link}>Cancel</Text>
        </Pressable>
        <Pressable
          style={styles.button}
          onPress={async () => {
            const ok = await handleAddNote();
            if (ok) setQuickNoteModalVisible(false);
          }}
        >
          <Text style={styles.buttonText}>Save</Text>
        </Pressable>
      </View>
    </ThemedModal>

    <JobActionsSheet
      visible={actionsSheetVisible}
      onClose={() => setActionsSheetVisible(false)}
      order={actionOrder}
      onReorder={setActionOrder}
      onAction={runJobAction}
    />

    <ThemedModal visible={messageChoiceChannel !== null} onClose={() => setMessageChoiceChannel(null)}>
      <Text style={styles.modalTitle}>{messageChoiceChannel === "sms" ? "SMS" : "Email"}</Text>
      <Pressable
        style={styles.button}
        onPress={() => {
          setMessageChoiceChannel(null);
          setEtaMinutes("");
          setOnTheWayError(null);
          setOnTheWayModalVisible(true);
        }}
      >
        <Text style={styles.buttonText}>On The Way (ETA update)</Text>
      </Pressable>
      <Pressable
        style={[styles.button, { marginTop: 10 }]}
        onPress={() => {
          const channel = messageChoiceChannel;
          setMessageChoiceChannel(null);
          if (channel === "email") {
            setJobEmailModalVisible(true);
          } else if (channel === "sms") {
            setJobSmsModalVisible(true);
          }
        }}
      >
        <Text style={styles.buttonText}>{messageChoiceChannel === "sms" ? "Send SMS" : "Write a custom email"}</Text>
      </Pressable>
      <Pressable
        style={[styles.button, { marginTop: 10 }]}
        onPress={() => {
          setMessageChoiceChannel(null);
          handleSendReviewRequest();
        }}
      >
        <Text style={styles.buttonText}>Send Review Request</Text>
      </Pressable>
      <Pressable onPress={() => setMessageChoiceChannel(null)} style={{ marginTop: 10, alignSelf: "center" }}>
        <Text style={styles.link}>Cancel</Text>
      </Pressable>
    </ThemedModal>

    <ThemedModal visible={onTheWayModalVisible} onClose={() => setOnTheWayModalVisible(false)}>
      <Text style={styles.modalTitle}>On The Way</Text>
      <ThemedFormField
        label="ETA (minutes)"
        placeholder="e.g. 15"
        value={etaMinutes}
        onChangeText={setEtaMinutes}
        keyboardType="number-pad"
      />
      {onTheWayError ? <Text style={styles.error}>{onTheWayError}</Text> : null}
      <View style={styles.modalActions}>
        <Pressable onPress={() => setOnTheWayModalVisible(false)}>
          <Text style={styles.link}>Cancel</Text>
        </Pressable>
        <Pressable style={styles.button} onPress={handleSendOnTheWay}>
          <Text style={styles.buttonText}>Send</Text>
        </Pressable>
      </View>
    </ThemedModal>

    <ThemedModal visible={nteModalVisible} onClose={() => setNteModalVisible(false)}>
      <Text style={styles.modalTitle}>Over budget</Text>
      <Text style={styles.modalBody}>
        This job exceeds the NTE limit of {job?.nte_limit_cents != null ? formatCentsAsAud(job.nte_limit_cents) : "-"} by{" "}
        {job?.nte_limit_cents != null ? formatCentsAsAud(totalChargedCents - job.nte_limit_cents) : "-"}. PM approval is required
        before this job can be marked done.
      </Text>
      {nteRequestError ? <Text style={styles.error}>{nteRequestError}</Text> : null}
      <View style={styles.modalActions}>
        <Pressable onPress={() => setNteModalVisible(false)}>
          <Text style={styles.link}>Cancel</Text>
        </Pressable>
        <Pressable style={styles.button} onPress={handleRequestNteVariation} disabled={nteRequesting}>
          <Text style={styles.buttonText}>{nteRequesting ? "Sending..." : "Request NTE Variation"}</Text>
        </Pressable>
      </View>
    </ThemedModal>

    <ThemedModal visible={editModalVisible} onClose={() => setEditModalVisible(false)}>
      <Text style={styles.modalTitle}>Edit job</Text>
      <ThemedFormField label="Title" placeholder="Job title" value={editTitle} onChangeText={setEditTitle} />
      <ThemedFormField
        label="Description (optional)"
        placeholder="Description"
        value={editDescription}
        onChangeText={setEditDescription}
        multiline
        style={styles.multiline}
      />
      {editError ? <Text style={styles.error}>{editError}</Text> : null}
      <View style={styles.modalActions}>
        <Pressable onPress={() => setEditModalVisible(false)}>
          <Text style={styles.link}>Cancel</Text>
        </Pressable>
        <Pressable style={styles.button} onPress={handleSaveEdit}>
          <Text style={styles.buttonText}>Save</Text>
        </Pressable>
      </View>
    </ThemedModal>

    <ThemedPickerModal
      visible={categoryPickerVisible}
      title="Select category"
      selectedKey={category?.id}
      getColor={item => item.color}
      items={categories}
      getKey={(c) => c.id}
      getLabel={(c) => c.name}
      onSelect={handleCategoryChange}
      onClose={() => setCategoryPickerVisible(false)}
    />

    <ThemedPickerModal
      visible={stagePickerVisible}
      title="Select status"
      selectedKey={stage?.id}
      getColor={item => item.color}
      items={stages}
      getKey={(s) => s.id}
      getLabel={(s) => s.name}
      onSelect={handleStageChange}
      onClose={() => setStagePickerVisible(false)}
    />

    <ThemedPickerModal
      visible={leadSourcePickerVisible}
      title="Where did this job come from?"
      selectedKey={job.lead_source_id ?? "none"}
      items={[null, ...(leadSources ?? [])]}
      getKey={(s) => s?.id ?? "none"}
      getLabel={(s) => (s ? s.name : "None")}
      onSelect={handleSelectLeadSource}
      onClose={() => setLeadSourcePickerVisible(false)}
    />

    <ThemedPickerModal
      visible={referralPickerVisible}
      title="Who referred this job?"
      selectedKey={job.referral_partner_id ?? "none"}
      items={[null, ...(referralPartners ?? [])]}
      getKey={(p) => p?.id ?? "none"}
      getLabel={(p) => (p ? partnerDisplayName(p) : "None")}
      onSelect={handleSelectReferralPartner}
      onClose={() => setReferralPickerVisible(false)}
    />

    <ThemedPickerModal
      visible={delegatePromptTaskId !== null}
      title="Assign to..."
      items={[null, ...profiles]}
      getKey={(p) => p?.id ?? "none"}
      getLabel={(p) => p?.full_name ?? "Leave unassigned"}
      onSelect={handleDelegateAssignee}
      onClose={() => setDelegatePromptTaskId(null)}
    />

    <ThemedModal visible={workdriveModalVisible} onClose={() => setWorkdriveModalVisible(false)}>
      <Text style={styles.modalTitle}>WorkDrive link</Text>
      <ThemedFormField label="Link" placeholder="https://workdrive.zoho.com/..." value={workdriveInput} onChangeText={setWorkdriveInput} />
      <View style={styles.modalActions}>
        <Pressable onPress={() => setWorkdriveModalVisible(false)}>
          <Text style={styles.link}>Cancel</Text>
        </Pressable>
        <Pressable style={styles.button} onPress={handleSaveWorkdrive}>
          <Text style={styles.buttonText}>Save</Text>
        </Pressable>
      </View>
    </ThemedModal>

    <ThemedModal visible={raModalVisible} onClose={() => setRaModalVisible(false)}>
      <Text style={styles.modalTitle}>Real estate / strata assignment</Text>
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>This is a real estate / strata agency job</Text>
        <Switch value={raIsRealEstate} onValueChange={setRaIsRealEstate} />
      </View>

      {raIsRealEstate ? (
        <>
          <Text style={styles.sectionTitle}>Agency</Text>
          <PickerField accessibilityRole="button" style={styles.pickerField} onPress={() => setAgencyPickerVisible(true)}>
            <Text style={raAgencyId ? styles.pickerFieldText : styles.pickerFieldPlaceholder}>
              {(allAgencies ?? []).find((a) => a.id === raAgencyId)?.name ?? "Select agency"}
            </Text>
          </PickerField>
          <Text style={styles.sectionTitle}>Property manager</Text>
          <PickerField accessibilityRole="button" style={styles.pickerField} onPress={() => setPmPickerVisible(true)}>
            <Text style={raPropertyManagerId ? styles.pickerFieldText : styles.pickerFieldPlaceholder}>
              {(() => {
                const pm = (allPropertyManagers ?? []).find((p) => p.id === raPropertyManagerId);
                return pm ? `${pm.first_name} ${pm.last_name}` : "Select property manager";
              })()}
            </Text>
          </PickerField>
          <Text style={styles.sectionTitle}>Property</Text>
          <PickerField accessibilityRole="button" style={styles.pickerField} onPress={() => setPropertyPickerVisible(true)}>
            <Text style={raPropertyId ? styles.pickerFieldText : styles.pickerFieldPlaceholder}>
              {(() => {
                const p = (allProperties ?? []).find((prop) => prop.id === raPropertyId);
                return p ? `${p.address_line1}, ${p.suburb}` : "Select property";
              })()}
            </Text>
          </PickerField>
          <ThemedFormField label="Work order number" placeholder="e.g. WO-4821" value={raWorkOrderNumber} onChangeText={setRaWorkOrderNumber} />
          <ThemedFormField
            label="NTE limit ($)"
            placeholder="e.g. 300.00"
            value={raNteLimit}
            onChangeText={setRaNteLimit}
            keyboardType="decimal-pad"
          />
        </>
      ) : null}

      {raError ? <Text style={styles.error}>{raError}</Text> : null}
      <View style={styles.modalActions}>
        <Pressable onPress={() => setRaModalVisible(false)}>
          <Text style={styles.link}>Cancel</Text>
        </Pressable>
        <Pressable style={styles.button} onPress={handleSaveRa}>
          <Text style={styles.buttonText}>Save</Text>
        </Pressable>
      </View>
    </ThemedModal>

    <ThemedPickerModal
      visible={agencyPickerVisible}
      title="Select agency"
      items={allAgencies ?? []}
      getKey={(a) => a.id}
      getLabel={(a) => a.name}
      onSelect={(a) => {
        setRaAgencyId(a.id);
        setRaPropertyManagerId(null);
        setRaPropertyId(null);
      }}
      onClose={() => setAgencyPickerVisible(false)}
    />

    <ThemedPickerModal
      visible={pmPickerVisible}
      title="Select property manager"
      items={raPmsForAgency}
      getKey={(pm) => pm.id}
      getLabel={(pm) => `${pm.first_name} ${pm.last_name}`}
      onSelect={(pm) => {
        setRaPropertyManagerId(pm.id);
        setRaPropertyId(null);
      }}
      onClose={() => setPmPickerVisible(false)}
    />

    <ThemedPickerModal
      visible={propertyPickerVisible}
      title="Select property"
      items={raPropertiesForPm}
      getKey={(p) => p.id}
      getLabel={(p) => `${p.address_line1}, ${p.suburb}`}
      onSelect={(p) => setRaPropertyId(p.id)}
      onClose={() => setPropertyPickerVisible(false)}
    />

    <EmailComposeModal
      visible={jobEmailModalVisible}
      onClose={() => setJobEmailModalVisible(false)}
      title={`Email - ${job.title}`}
      defaultTo={client?.email ?? ""}
      defaultSubject=""
      defaultBody=""
      recipientOptions={jobRecipientOptions}
      templates={jobEmailTemplates ?? undefined}
      onSend={handleSendJobEmail}
      sendLabel="Send email"
    />

    <SendSmsModal
      visible={jobSmsModalVisible}
      onClose={() => setJobSmsModalVisible(false)}
      title={`SMS - ${job.title}`}
      defaultPhone={client?.phone ?? ""}
      phoneOptions={jobSmsPhoneOptions}
      defaultBody=""
      isAdmin={isAdmin}
      onSend={handleSendJobSms}
      sendLabel="Send SMS"
    />

    <ThemedModal visible={createReportModalVisible} onClose={() => setCreateReportModalVisible(false)}>
      <Text style={styles.modalTitle}>Create new form</Text>
      <ThemedFormField label="Search templates" value={createReportSearch} onChangeText={setCreateReportSearch} placeholder="Search by title..." />
      {createReportError ? <Text style={styles.error}>{createReportError}</Text> : null}
      {(activeReportTemplates ?? [])
        .filter((t) => t.title.toLowerCase().includes(createReportSearch.trim().toLowerCase()))
        .map((t) => (
          <Pressable key={t.id} style={styles.reportTemplateRow} onPress={() => startReportForJob(t.id)}>
            <Text style={styles.reportTemplateRowText}>{t.title}</Text>
            {t.is_swms ? <Text style={styles.swmsTag}>SWMS</Text> : null}
          </Pressable>
        ))}
      {(activeReportTemplates ?? []).length === 0 ? <Text style={styles.empty}>No report templates yet.</Text> : null}
      <Pressable onPress={() => setCreateReportModalVisible(false)}>
        <Text style={styles.link}>Cancel</Text>
      </Pressable>
    </ThemedModal>

    <ThemedPickerModal
      visible={linkReportModalVisible}
      title="Link existing report"
      items={unlinkedReports ?? []}
      getKey={(r) => r.id}
      getLabel={(r) => `${r.status.charAt(0).toUpperCase() + r.status.slice(1)} report`}
      onSelect={(r) => linkExistingReport(r.id)}
      onClose={() => setLinkReportModalVisible(false)}
    />
    {linkReportError ? <Text style={styles.error}>{linkReportError}</Text> : null}

    <ThemedModal visible={assignSubModalVisible} onClose={() => setAssignSubModalVisible(false)}>
      <Text style={styles.modalTitle}>Assign subcontractor</Text>
      <View style={styles.tradeFilterRow}>
        <Pressable style={[styles.tradeFilterChip, !assignSubTradeFilter && styles.tradeFilterChipActive]} onPress={() => setAssignSubTradeFilter("")}>
          <Text style={[styles.tradeFilterChipText, !assignSubTradeFilter && styles.tradeFilterChipTextActive]}>All trades</Text>
        </Pressable>
        {(Object.keys(TRADE_LABELS) as SubcontractorTrade[]).map((trade) => (
          <Pressable
            key={trade}
            style={[styles.tradeFilterChip, assignSubTradeFilter === trade && styles.tradeFilterChipActive]}
            onPress={() => setAssignSubTradeFilter(trade)}
          >
            <Text style={[styles.tradeFilterChipText, assignSubTradeFilter === trade && styles.tradeFilterChipTextActive]}>
              {TRADE_LABELS[trade]}
            </Text>
          </Pressable>
        ))}
      </View>

      {(allSubcontractors ?? [])
        .filter((s) => !assignSubTradeFilter || s.trades.includes(assignSubTradeFilter))
        .map((sub) => {
          const onHold = sub.status === "compliance_hold";
          return (
            <View key={sub.id} style={[styles.assignSubCard, onHold && styles.assignSubCardHold]}>
              <View style={styles.titleRow}>
                <Text style={[styles.assignSubName, onHold && styles.assignSubNameHold]}>{sub.company_name}</Text>
                <Text style={styles.assignSubTier}>{TIER_LABELS[sub.preference_tier]}</Text>
              </View>
              {onHold ? <Text style={styles.holdNotice}>On compliance hold - expired documents must be renewed first.</Text> : null}
              <View style={styles.assignSubActions}>
                <Pressable
                  style={styles.assignSubButton}
                  disabled={onHold}
                  onPress={() => {
                    setAssignSubModalVisible(false);
                    router.push(`/subcontractors/purchase-order/new?subcontractorId=${sub.id}&quoteRequest=true&jobCardId=${id}`);
                  }}
                >
                  <Text style={styles.assignSubButtonText}>Request Quote</Text>
                </Pressable>
                <Pressable
                  style={[styles.assignSubButton, styles.assignSubButtonPrimary]}
                  disabled={onHold}
                  onPress={() => {
                    setAssignSubModalVisible(false);
                    router.push(`/subcontractors/purchase-order/new?subcontractorId=${sub.id}&quoteRequest=false&jobCardId=${id}`);
                  }}
                >
                  <Text style={styles.assignSubButtonTextPrimary}>Issue Work Order</Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      {(allSubcontractors ?? []).length === 0 ? (
        <Text style={styles.empty}>No subcontractors yet - add one from Settings &gt; Subcontractors.</Text>
      ) : null}
      <Pressable onPress={() => setAssignSubModalVisible(false)}>
        <Text style={styles.link}>Close</Text>
      </Pressable>
    </ThemedModal>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    screen: { flex: 1, backgroundColor: tokens.background },
    container: { flex: 1, backgroundColor: tokens.background },
    section: {  padding: 16, marginHorizontal:12, marginVertical:6,borderRadius:20,backgroundColor:tokens.surface,borderWidth:1,borderColor:tokens.border },
    titleRow: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const },
    number: { fontSize: font.label, fontWeight: "700" as const, color: tokens.accent, marginBottom: 2, letterSpacing: 1, ...mono },
    title: { fontSize: font.title + 7, fontWeight: "800" as const, color: tokens.textPrimary, ...mono },
    description: { marginTop: 6, color: tokens.textPrimary, ...mono },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    clientCard: { minHeight: 48, marginTop: 8, backgroundColor: tokens.background, borderWidth: 1, borderColor: tokens.border, borderRadius: 16, padding: 12, gap: 2 },
    clientCardName: { fontSize: font.body + 1, fontWeight: "700" as const, color: tokens.textPrimary, ...mono },
    clientCardMeta: { fontSize: font.label, color: tokens.textMuted, ...mono },
    leadSourceName: { color: tokens.textPrimary, fontWeight: "700" as const },
    leadSourceWarning: { color: tokens.warning },
    agencyCard: { marginTop: 12, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.accent, borderRadius: 16, padding: 12, gap: 2 },
    agencyBadge: { fontSize: font.label, fontWeight: "700" as const, color: tokens.accent, marginBottom: 2, letterSpacing: 1, ...mono },
    workdriveRow: { minHeight: 44, flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, marginTop: 12 },
    workdriveLabel: { fontSize: font.label - 1, fontWeight: "700" as const, color: tokens.textMuted, textTransform: "uppercase" as const, letterSpacing: 1, ...mono },
    switchRow: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, marginBottom: 8, gap: 12 },
    switchLabel: { fontSize: font.body - 1, fontWeight: "600" as const, color: tokens.textPrimary, flex: 1, ...mono },
    nteExceededText: { fontSize: font.body - 2, fontWeight: "700" as const, color: tokens.danger, marginTop: 4, ...mono },
    keyRow: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, marginTop: 6 },
    modalTitle: { fontSize: font.title, fontWeight: "700" as const, color: tokens.accent, marginBottom: 4, letterSpacing: 1, textTransform: "uppercase" as const, ...mono },
    modalBody: { fontSize: font.body - 1, color: tokens.textPrimary, lineHeight: 20, marginTop: 6, ...mono },
    modalActions: { flexDirection: "row" as const, justifyContent: "flex-end" as const, alignItems: "center" as const, gap: 20, marginTop: 8 },
    sectionTitle: { flexShrink: 1, fontWeight: "700" as const, color: tokens.textPrimary, marginBottom: 10, fontSize: font.body + 2, ...mono },
    tabRow: { flexDirection: "row" as const, marginHorizontal: 12, marginVertical: 6, padding: 4, backgroundColor: tokens.surface, borderRadius: 24, gap: 4 },
    tabButton: { flex: 1, minHeight: 46, paddingVertical: 8, borderRadius: 22, justifyContent: "center" as const, alignItems: "center" as const },
    tabButtonActive: { backgroundColor: tokens.accent },
    tabButtonText: { textAlign: "center" as const, color: tokens.textMuted, fontWeight: "700" as const, fontSize: font.body - 1, ...mono },
    tabButtonTextActive: { color: tokens.background },
    shortcutRow: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8, marginTop: 10 },
    bigLinkRow: {
      flexGrow: 1,
      flexBasis: 130,
      gap: 4,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: tokens.accent,
      backgroundColor: tokens.accentGlow,
    },
    bigLinkLabel: {
      color: tokens.accent,
      fontWeight: "700" as const,
      fontSize: font.body + 1,
      ...mono,
    },
    bigLinkMeta: { color: tokens.textPrimary, fontSize: font.label, ...mono },
    costingDocRow: {
      flexDirection: "row" as const,
      justifyContent: "space-between" as const,
      alignItems: "center" as const,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: tokens.border,
    },
    costingDocNumber: { fontSize: font.body, fontWeight: "700" as const, color: tokens.textPrimary, ...mono },
    costingDocMeta: { fontSize: font.label, color: tokens.textMuted, marginTop: 2, ...mono },
    costingDocTotal: { fontSize: font.body, fontWeight: "700" as const, color: tokens.accent, ...mono },
    costingSummaryTitle: { marginTop: 20 },
    costingSummaryRow: { flexDirection: "row" as const, justifyContent: "space-between" as const, paddingVertical: 5 },
    costingSummaryRowBold: { borderTopWidth: 1, borderTopColor: tokens.border, marginTop: 4, paddingTop: 10 },
    costingSummaryLabel: { color: tokens.textMuted, fontSize: font.body - 2, ...mono },
    costingSummaryValue: { color: tokens.textPrimary, fontSize: font.body - 2, fontWeight: "600" as const, ...mono },
    costingSummaryLabelBold: { color: tokens.textPrimary, fontSize: font.body, fontWeight: "700" as const, ...mono },
    costingSummaryValueBold: { color: tokens.accent, fontSize: font.body, fontWeight: "700" as const, ...mono },
    costingNote: { color: tokens.textMuted, fontSize: font.label - 1, marginTop: 10, lineHeight: 16, ...mono },
    pickerField: { minHeight: 48, justifyContent: "center" as const, marginTop: 6, borderWidth: 1, borderColor: tokens.border, borderRadius: 14, padding: 12, backgroundColor: tokens.background },
    pickerFieldRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
    // flexShrink so the text is actually width-constrained by the row
    // (next to the fixed-width swatch dot) and wraps onto a second line
    // for a long category/stage name, instead of Yoga letting it overflow
    // its measured width and silently clipping the last character or two.
    pickerFieldText: { fontSize: font.body, color: tokens.textPrimary, flexShrink: 1, ...mono },
    pickerFieldPlaceholder: { fontSize: font.body, color: tokens.textMuted, flexShrink: 1, ...mono },
    swatch: { width: 12, height: 12, borderRadius: 6 },
    clearLink: { color: tokens.accent, fontWeight: "600" as const, marginTop: 6, alignSelf: "flex-start" as const, ...mono },
    linkedRow: { marginHorizontal: 0, marginVertical: 5, paddingHorizontal: 14, borderRadius: 14, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,
      flexDirection: "row" as const,
      justifyContent: "space-between" as const,
      alignItems: "center" as const,
      paddingVertical: 8,

      borderBottomColor: tokens.border,
    },
    linkedRowText: { color: tokens.textPrimary, fontWeight: "600" as const, ...mono },
    linkedRowTotal: { color: tokens.accent, fontWeight: "700" as const, ...mono },
    linkButton: { marginTop: 10, alignSelf: "flex-start" as const },
    linkButtonText: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    taskItem: { marginHorizontal: 0, marginVertical: 5, paddingHorizontal: 14, borderRadius: 14, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,
      paddingVertical: 10,

      borderBottomColor: tokens.border,
      gap: 6,
    },
    taskRow: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
    },
    taskRowTitle: { fontSize: font.body, color: tokens.textPrimary, flex: 1, marginRight: 8, ...mono },
    taskStatusBadge: { borderWidth: 1, borderColor: tokens.border, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
    taskStatusBadgeText: { color: tokens.accent, fontWeight: "600" as const, fontSize: font.label, ...mono },
    taskMatrixRow: { flexDirection: "row" as const, alignItems: "center" as const },
    addTaskRow: { flexDirection: "row" as const, gap: 8, marginTop: 12, alignItems: "flex-end" as const },
    button: { backgroundColor: tokens.accent, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10, alignItems: "center" as const },
    buttonText: { color: tokens.background, fontWeight: "700" as const, letterSpacing: 0.5, textTransform: "uppercase" as const, ...mono },
    addNoteButton: { alignSelf: "flex-start" as const, marginTop: 10 },
    multiline: { minHeight: 70, textAlignVertical: "top" as const },
    error: { color: tokens.danger, marginTop: 6, fontSize: font.label, ...mono },
    noteRow: { marginHorizontal: 0, marginVertical: 5, paddingHorizontal: 14, paddingVertical: 13, borderRadius: 14, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,  marginTop: 14, paddingTop: 10,  borderTopColor: tokens.border },
    noteBody: { fontSize: font.body + 1, color: tokens.textPrimary, ...mono },
    noteMeta: { fontSize: font.label - 1, color: tokens.textMuted, marginTop: 4, ...mono },
    empty: { textAlign: "center" as const, color: tokens.textMuted, padding: 12, ...mono },
    contactRow: { marginHorizontal: 0, marginVertical: 5, paddingHorizontal: 14, borderRadius: 14, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,
      flexDirection: "row" as const,
      justifyContent: "space-between" as const,
      alignItems: "center" as const,
      paddingVertical: 8,

      borderBottomColor: tokens.border,
    },
    contactName: { color: tokens.textPrimary, fontSize: font.body, ...mono },
    reportActionsRow: { flexDirection: "row" as const, gap: 16, marginTop: 10 },
    reportTemplateRow: {
      flexDirection: "row" as const,
      justifyContent: "space-between" as const,
      alignItems: "center" as const,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: tokens.border,
    },
    reportTemplateRowText: { fontSize: font.body, color: tokens.textPrimary, ...mono },
    swmsTag: {
      fontSize: font.label - 2,
      fontWeight: "700" as const,
      color: tokens.background,
      backgroundColor: tokens.warning,
      borderRadius: 10,
      paddingHorizontal: 6,
      paddingVertical: 2,
      ...mono,
    },
    subtitle: { color: tokens.textMuted, fontSize: font.body - 2, marginBottom: 10, ...mono },
    markupGrid: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 },
    markupThumbWrap: { width: "23%" as const, aspectRatio: 1, borderRadius: 16, overflow: "hidden" as const, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border },
    markupThumb: { width: "100%" as const, height: "100%" as const },
    holdNotice: { color: tokens.danger, fontSize: font.label, marginTop: 4, marginBottom: 8, ...mono },
    tradeFilterRow: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 6, marginBottom: 12 },
    tradeFilterChip: { borderWidth: 1, borderColor: tokens.border, borderRadius: 22, paddingHorizontal: 10, paddingVertical: 5 },
    tradeFilterChipActive: { backgroundColor: tokens.accentGlow, borderColor: tokens.accent },
    tradeFilterChipText: { fontSize: font.label - 1, fontWeight: "600" as const, color: tokens.textMuted, ...mono },
    tradeFilterChipTextActive: { color: tokens.accent },
    assignSubCard: { borderWidth: 1, borderColor: tokens.border, borderRadius: 16, padding: 12, marginBottom: 8 },
    assignSubCardHold: { borderColor: tokens.danger },
    assignSubName: { fontWeight: "600" as const, color: tokens.textPrimary, flex: 1, ...mono },
    assignSubNameHold: { color: tokens.textMuted },
    assignSubTier: { fontSize: font.label - 1, color: tokens.textMuted, ...mono },
    assignSubActions: { flexDirection: "row" as const, gap: 8, marginTop: 8 },
    assignSubButton: { flex: 1, borderWidth: 1, borderColor: tokens.border, borderRadius: 14, paddingVertical: 8, alignItems: "center" as const },
    assignSubButtonText: { fontSize: font.label - 1, fontWeight: "700" as const, color: tokens.textMuted, ...mono },
    assignSubButtonPrimary: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    assignSubButtonTextPrimary: { fontSize: font.label - 1, fontWeight: "700" as const, color: tokens.background, ...mono },
  };
}
