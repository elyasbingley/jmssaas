// Mirrors supabase/migrations/20260720000100_init_schema.sql.
// Keep in sync by hand for Phase 1; consider `supabase gen types typescript`
// once the schema stabilises.

import type { ReportFormData, ReportStructureSchema } from "./reports";
import type { KnowledgeBlock } from "./knowledge";
import type { InboxJobSuggestion } from "./inbox";

export type UserRole = "admin" | "technician";

export type TaskStatus = "todo" | "in_progress" | "done";

export type QuoteStatus = "draft" | "sent" | "accepted" | "declined" | "expired";

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue" | "void";

export const QUOTE_LOST_REASONS = ["price", "competitor", "timing", "no_response", "scope_changed", "not_needed", "other"] as const;
export type QuoteLostReason = (typeof QUOTE_LOST_REASONS)[number];
export const QUOTE_LOST_REASON_LABELS: Record<QuoteLostReason, string> = {
  price: "Price too high",
  competitor: "Went with a competitor",
  timing: "Timing didn't suit",
  no_response: "No response",
  scope_changed: "Scope changed",
  not_needed: "No longer needed",
  other: "Other",
};

// Tracks the client's response to the digital approval link, entirely
// separate from the `status` column above (which is the internal
// draft/sent/paid/... workflow state an admin can change freely at any
// time). Null until an approval link has ever been generated.
export type ApprovalStatus = "sent" | "viewed" | "accepted" | "declined";

export type TemplateType = "quote" | "invoice";

// abn/business address/license/bank fields were added specifically to
// support the PDF export's company block and bank details section (see
// money-generating docs/SETUP.md Phase 5/6 notes) - all optional since a
// tenant can exist (and use the rest of the app) without ever filling them
// in, they just won't show up on an exported PDF until it does.
export interface Tenant {
  id: string;
  name: string;
  abn: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  logo_url: string | null;
  business_address_line1: string | null;
  business_address_line2: string | null;
  business_suburb: string | null;
  business_state: string | null;
  business_postcode: string | null;
  license_number: string | null;
  bank_account_name: string | null;
  bank_account_number: string | null;
  bank_bsb: string | null;
  // Used by the {google_review_link} placeholder token - see the
  // communication_engine migration. Set from the Automation & Messaging
  // Settings screen, not Company Details, since it's specifically a
  // messaging concern.
  google_review_link: string | null;
  // Which Xero chart-of-accounts code sales line items post against - see
  // the xero_integration migration's own comment on why this is
  // configurable rather than a fixed guess.
  xero_sales_account_code: string;
  // Admin-customizable calendar event colors by category - see
  // CalendarCategoryColors and the calendar_recurrence_and_colors
  // migration's own comment on why this is a single jsonb column rather
  // than one column per category.
  calendar_category_colors: CalendarCategoryColors;
  // Stripe Connect (Express) - see the membership_plans_and_clients
  // migration. Null/false until the tenant completes onboarding via
  // stripe-connect-onboard; membership payments settle directly into this
  // connected account, entirely separate from the platform-level
  // STRIPE_SECRET_KEY the existing invoice-payment Stripe code uses.
  stripe_connect_account_id: string | null;
  stripe_connect_onboarded: boolean;
  // The local-part (before the @) of this tenant's generated Inbox
  // address - see the inbox migration's own comment on why it's just the
  // local-part (the domain is a platform-level constant, not per-tenant
  // data) and why a tenant forwards their own inbox to it rather than
  // giving it out directly.
  inbox_local_part: string;
  // E.164 (e.g. "+61491570156") - the Channels SMS number a tenant bought/
  // ported in the platform's Twilio account, or null until they've set
  // one. See the channels migration's own comment on why it's stored
  // pre-normalised rather than in whatever format was typed.
  sms_phone_number: string | null;
  // E.164 - the Channels WhatsApp sender (a Twilio Sandbox number for
  // testing, or a Business-verified sender once approved) - see the
  // channels_whatsapp migration's own comment on why this is a separate
  // column from sms_phone_number rather than reused.
  whatsapp_phone_number: string | null;
  // Missed-call text-back - see the missed_call_textback migration's own
  // comment. voicemail_greeting_url is null until an admin uploads/links
  // one (Twilio fetches it with no auth, so it has to already be
  // publicly reachable); missed_call_reply_template always has a value
  // (seeded with a sensible default), since every missed call always
  // gets texted back something.
  voicemail_greeting_url: string | null;
  missed_call_reply_template: string;
  // Numbers (E.164) excluded from the job_cards/client-lead treatment on a
  // missed call - friends/family, not potential customers. The call still
  // rings through, the voicemail still gets saved to Channels, and the
  // auto-text still sends either way; only the job_cards insert is skipped.
  missed_call_excluded_numbers: string[];
  // Rung first, all at once, before a call to the Twilio number goes to
  // voicemail (SIP addresses "sip:..." and/or E.164 numbers). Empty =
  // straight to voicemail. call_ring_seconds is how long they ring.
  call_ring_targets: string[];
  call_ring_seconds: number;
  // Financial-year (1 July - 30 June) revenue goal, set from Analytics >
  // Revenue > FY Target. Null until one is set.
  fy_revenue_target_cents: number | null;
  // Payments migration: the deposit % every new quote asks for (0 = none,
  // changeable per quote), and the Stripe Terminal location Tap to Pay
  // registers phones under (made by the stripe-terminal function).
  default_deposit_percent: number;
  stripe_terminal_location_id: string | null;
  // Xero two-way sync: push invoices automatically once sent, and which
  // Xero account each payment method lands in.
  xero_auto_sync: boolean;
  xero_payment_accounts: XeroPaymentAccounts;
  // How many days out a task's due_date has to be before the Eisenhower
  // Matrix suggests (never silently applies) is_urgent - see the
  // eisenhower_matrix migration.
  task_urgency_threshold_days: number;
  created_at: string;
}

// Which of the Dashboard's four summary widgets this user has switched on -
// see dashboard.ts for the defaults and the counting logic that feeds them.
export interface DashboardWidgetPrefs {
  jobs_today: boolean;
  jobs_tomorrow: boolean;
  invoices: boolean;
  quotes: boolean;
}

export interface Profile {
  id: string;
  tenant_id: string;
  role: UserRole;
  full_name: string;
  email: string;
  phone: string | null;
  // Free-text position/title (e.g. "Foreman", "Office Manager") - purely
  // organisational, distinct from `role` which is the fixed admin/
  // technician value every RLS policy and permission check keys off.
  job_title: string | null;
  created_at: string;
  updated_at: string;
  dashboard_widgets: DashboardWidgetPrefs;
}

export type ClientType = "individual" | "company";

export interface Client {
  id: string;
  tenant_id: string;
  // "Individual" clients (regular COD homeowners): this is the client's own
  // full name. "Company" clients: this is the primary contact person's name
  // - the company's own name lives in company_name instead, so a company
  // client can never be created with just a person's name in the company
  // slot (or vice versa). Kept in sync with first_name/last_name by a DB
  // trigger (clients_sync_full_name) - see the client_first_last_name
  // migration - so it's always safe to just read, never written directly
  // once first_name/last_name are in play.
  name: string;
  // Added by the client_first_last_name migration so {client_first_name}
  // resolves to a real first name instead of splitting `name` on
  // whitespace at render time. Null only for rows the backfill/trigger
  // hasn't touched yet, which in practice is never post-migration.
  first_name: string | null;
  last_name: string | null;
  client_type: ClientType;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  // Primary business address, distinct from ClientSite (which models
  // per-job site addresses - a client can have several, this is just one).
  address_line1: string | null;
  address_line2: string | null;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  // Link to that client's WorkDrive folder, pasted in by hand - this app
  // never talks to WorkDrive itself, it's just a stored URL.
  workdrive_url: string | null;
  // Set the first time this client is pushed to Xero (as a Contact) via
  // an invoice sync - reused on every later sync instead of creating a
  // duplicate Xero Contact each time.
  xero_contact_id: string | null;
  // Manually ticked from the client card once someone confirms (by asking,
  // or by finding the review itself) that this client has left a Google
  // review - there's no public API to detect this automatically, so it's a
  // plain office-driven flag, not derived from anything. Drives the Google
  // Reviews module's "hasn't reviewed yet" list.
  left_google_review: boolean;
  // Set together with left_google_review (both null/cleared if unmarked) -
  // feeds the Analytics page's Customer Feedback section. recorded_at is
  // when the office ticked it, not when the client actually left the
  // review on Google - there's no way to know that.
  google_review_stars: number | null;
  google_review_recorded_at: string | null;
  // Added by the client_csv_import migration. import_batch_id is null for
  // every client created the normal way (only set on a row created via
  // the Clients page's Import from CSV flow). possible_duplicate_of_
  // client_id is the review queue itself - set when the import preview's
  // own client-side matching flagged this row as a likely duplicate of an
  // existing client; cleared (set back to null, by the reviewer) once
  // looked at, whether or not anything was actually changed. marketing_
  // opt_out isn't import-specific - any client can ask to stop getting
  // marketing texts - checked by the SMS broadcast recipient picker and
  // set by the inbound-STOP handling in twilio-sms-webhook.
  import_batch_id: string | null;
  possible_duplicate_of_client_id: string | null;
  marketing_opt_out: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// Admin-managed, freeform labels a client can carry ("Landlord",
// "VIP", "Roof only"...) - distinct from clients.marketing_opt_out
// above, which is its own protected flag, not a tag (see the
// client_tags migration's own comment on why that's deliberate).
export interface ClientTag {
  id: string;
  tenant_id: string;
  name: string;
  color: string | null;
  created_at: string;
}

export interface ClientTagAssignment {
  id: string;
  tenant_id: string;
  client_id: string;
  tag_id: string;
  created_at: string;
}

// One row per completed CSV import (e.g. a ServiceM8 client export) - see
// the Clients page's Import from CSV flow and the client_csv_import
// migration's own comment.
export interface ClientImportBatch {
  id: string;
  tenant_id: string;
  file_name: string;
  total_rows: number;
  imported_count: number;
  possible_duplicate_count: number;
  created_by: string | null;
  created_at: string;
}

// A client (especially a company client) can have several people you deal
// with beyond the one name/email/phone on the clients row itself.
export interface ClientContact {
  id: string;
  tenant_id: string;
  client_id: string;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  is_primary: boolean;
  created_at: string;
}

export interface ClientSite {
  id: string;
  tenant_id: string;
  client_id: string;
  label: string | null;
  address_line1: string;
  address_line2: string | null;
  suburb: string;
  state: string;
  postcode: string;
  is_primary: boolean;
  notes: string | null;
  created_at: string;
}

export interface JobCard {
  id: string;
  tenant_id: string;
  client_id: string;
  site_id: string | null;
  // Auto-assigned by a Postgres trigger on insert (see the ux_overhaul
  // migration) - null on a device until this row round-trips through a
  // sync after creation (see docs/SETUP.md known-gaps for why).
  number: string | null;
  title: string;
  description: string | null;
  assigned_technician_id: string | null;
  quote_id: string | null;
  invoice_id: string | null;
  scheduled_at: string | null;
  completed_at: string | null;
  service_category_id: string | null;
  // The job's place in its tenant's customizable pipeline - this replaced a
  // separate fixed `status` enum (new/scheduled/in_progress/completed/
  // invoiced) that job_lifecycle_stages originally existed alongside; see
  // the job_status_lifecycle_consolidation migration for why they were
  // folded into this one field instead of kept in sync with each other.
  // Never null in practice - a BEFORE INSERT trigger defaults it to the
  // tenant's lowest-position stage - but nullable here since the FK is
  // ON DELETE SET NULL (deleting a stage shouldn't cascade-delete jobs).
  lifecycle_stage_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // Real Estate & Strata module fields (see the real_estate_strata
  // migration) - a real estate job is still a normal JobCard, just tagged
  // with this extra agency/property metadata. All null/false for an
  // ordinary (non-agency) job.
  is_real_estate_job: boolean;
  agency_id: string | null;
  property_manager_id: string | null;
  property_id: string | null;
  work_order_number: string | null;
  nte_limit_cents: number | null;
  nte_exceeded_approved: boolean;
  // B2B & Referral Tracking module (see the b2b_referral_tracking
  // migration) - a referred job is still a normal JobCard, just tagged
  // with which referral_partners row sent it. referral_fee_amount_cents is
  // computed automatically when the linked invoice is marked paid (see
  // calculate_referral_fee_on_invoice_paid); referral_fee_paid is a manual
  // "we actually paid the partner out" flag, never flipped by the system.
  referral_partner_id: string | null;
  referral_fee_paid: boolean;
  referral_fee_amount_cents: number | null;
  // Link to this job's WorkDrive folder, pasted in by hand - same idea as
  // clients.workdrive_url, just scoped to one job instead of the client.
  workdrive_url: string | null;
  // Lead Source (see the lead_sources migration) - a tenant-customizable
  // "how did this job come to us" tag. referral_partner_id is only ever
  // meaningfully set when this points at a lead source flagged
  // is_referral_source.
  lead_source_id: string | null;
  // Set when this job is a return visit for an earlier one (see the
  // analytics_tracking migration) - what First Time Fix Rate counts.
  // Desktop-only for now, so not in the PowerSync schema.
  callback_of_job_card_id: string | null;
}

// ---------------------------------------------------------------------------
// Real Estate & Strata module - mirrors the real_estate_strata migration.
// ---------------------------------------------------------------------------

export type AgencyType = "real_estate" | "strata";

export interface Agency {
  id: string;
  tenant_id: string;
  name: string;
  type: AgencyType;
  billing_email: string | null;
  phone: string | null;
  payment_terms_days: number;
  require_work_order_num: boolean;
  // The client record this agency bills jobs against - set once per agency
  // (linked to an existing client, or a new one auto-created alongside the
  // agency) so job creation can derive client_id automatically instead of
  // requiring it to be picked separately every time.
  client_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PropertyManager {
  id: string;
  tenant_id: string;
  agency_id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  mobile: string | null;
  work_phone: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type PropertyType = "residential" | "commercial" | "strata_common_property" | "strata_lot";

export interface Property {
  id: string;
  tenant_id: string;
  agency_id: string;
  property_manager_id: string | null;
  address_line1: string;
  suburb: string;
  state: string;
  postcode: string;
  property_type: PropertyType;
  strata_plan_number: string | null;
  owner_landlord_name: string | null;
  owner_landlord_phone: string | null;
  owner_landlord_email: string | null;
  tenant_name: string | null;
  tenant_phone: string | null;
  tenant_email: string | null;
  access_notes: string | null;
  key_tag_number: string | null;
  created_at: string;
  updated_at: string;
}

// Additional occupants beyond the single tenant_name/phone/email on
// Property itself (which stays as-is - it's read from PDFs, the public
// approval page, mobile, and invoicing). This covers share-house /
// multi-occupant properties.
export interface PropertyTenant {
  id: string;
  tenant_id: string;
  property_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  created_at: string;
}

export type PropertyAssetCategory = "plumbing" | "roofing" | "hvac" | "general";

// Deliberately schemaless per-category fields - see the migration's own
// comment for why a fixed column set doesn't fit here. Every field
// optional; the UI only shows the subset relevant to the asset's category.
export interface PropertyAssetAttributes {
  brand?: string;
  model?: string;
  serial_number?: string;
  fuel_type?: "gas" | "electric" | "solar";
  capacity_litres?: number;
  installation_date?: string;
  warranty_expiry_date?: string;
  roof_type?: "colorbond" | "tile" | "slate";
  roof_age_years?: number;
  last_gutter_clean_date?: string;
  gutter_clean_interval_months?: number;
  screw_condition?: string;
  ridge_condition?: string;
}

// Owned by exactly one of property_id/client_id, never both (see the
// client_assets migration's check constraint) - property_id for an
// agency-managed real estate job, client_id for a direct client.
export interface PropertyAsset {
  id: string;
  tenant_id: string;
  property_id: string | null;
  client_id: string | null;
  category: PropertyAssetCategory;
  asset_name: string;
  attributes: PropertyAssetAttributes;
  created_at: string;
  updated_at: string;
}

export type KeyLogStatus = "at_office" | "picked_up" | "in_van" | "returned";

export interface KeyLog {
  id: string;
  tenant_id: string;
  property_id: string;
  job_id: string | null;
  technician_id: string | null;
  key_tag_number: string;
  status: KeyLogStatus;
  picked_up_at: string | null;
  returned_at: string | null;
  created_at: string;
  updated_at: string;
}

// A simple tag on a job (e.g. "Roof Restoration", "Gutter Cleaning") -
// admin-managed, tenant-wide, purely descriptive (no behavior keys off it),
// with one exception: maintenance_interval_months (see the
// communication_engine_retention migration) - when set, a job in this
// category completing schedules a maintenance_reminder email that many
// months later. Null means no recurring reminder for this category.
export interface ServiceCategory {
  id: string;
  tenant_id: string;
  name: string;
  color: string | null;
  maintenance_interval_months: number | null;
  created_at: string;
  updated_at: string;
}

// An admin-configurable, ordered pipeline (e.g. "Enquiry" / "Quote Sent" /
// "Deposit Paid" / "In Progress") - the sole tag/pipeline on a job now that
// the old fixed status enum was folded into this (see the
// job_status_lifecycle_consolidation migration).
export interface JobLifecycleStage {
  id: string;
  tenant_id: string;
  name: string;
  position: number;
  color: string | null;
  is_system_default: boolean;
  // Marks a stage as "the job is done" for the two triggers that used to
  // key off status = 'completed' (schedule_job_completion_summary,
  // schedule_maintenance_reminder) - true for the default Completed/
  // Invoiced stages, false for everything else including any custom stage
  // an admin adds, unless they flip this on for it too.
  is_closed: boolean;
  created_at: string;
  updated_at: string;
}

// A reusable starting point for a new job, picked from Jobs.tsx's "New Job"
// modal - name doubles as the job's default title (still editable before
// saving), no separate title field.
export interface JobTemplate {
  id: string;
  tenant_id: string;
  name: string;
  service_category_id: string | null;
  lifecycle_stage_id: string | null;
  description: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// An admin-configurable "how did this job come to us" tag (Referral,
// Google Search, Repeat Customer, ...). is_referral_source flags whichever
// entry represents a referral - the job form only reveals the referral-
// partner picker once one of these is chosen, checked by this flag rather
// than by name so a tenant can rename it freely.
export interface LeadSource {
  id: string;
  tenant_id: string;
  name: string;
  sort_order: number;
  is_referral_source: boolean;
  created_at: string;
  updated_at: string;
}

export interface JobNote {
  id: string;
  tenant_id: string;
  job_card_id: string;
  author_id: string | null;
  body: string;
  created_at: string;
}

export interface JobFile {
  id: string;
  tenant_id: string;
  job_card_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  created_at: string;
  // Google Business Profile posting (gbp_posts migration).
  marketing_ok?: boolean;
  marketing_path?: string | null;
  used_in_post_id?: string | null;
}

// Google Business Profile posting via Zapier (gbp_posts migration, see
// GBP_SETUP.md). One settings row per company; admins only.
export type GbpCtaType = "LEARN_MORE" | "CALL";
export type GbpPostStatus = "draft" | "approved" | "published" | "failed" | "skipped";
export interface GbpSettings {
  tenant_id: string;
  enabled: boolean;
  zapier_webhook_url: string | null;
  auto_publish: boolean;
  business_name: string | null;
  business_description: string | null;
  default_cta_type: GbpCtaType;
  default_cta_url: string | null;
  service_urls: Record<string, string>;
  voice_notes: string | null;
  updated_at: string;
}
export interface GbpPost {
  id: string;
  tenant_id: string;
  job_card_id: string | null;
  job_file_id: string | null;
  job_type: string | null;
  photo_url: string;
  summary: string;
  service_key: string | null;
  cta_type: GbpCtaType;
  cta_url: string | null;
  status: GbpPostStatus;
  concerns: string[];
  error: string | null;
  approved_by: string | null;
  created_at: string;
  published_at: string | null;
}

// Website blog posts from finished jobs (blog_posts migration, see
// BLOG_SETUP.md). One settings row per company; admins only.
export type BlogPostStatus = "draft" | "approved" | "published" | "failed" | "skipped";
export interface BlogSettings {
  tenant_id: string;
  enabled: boolean;
  github_repo: string | null;
  github_branch: string;
  site_url: string | null;
  business_name: string | null;
  business_description: string | null;
  voice_notes: string | null;
  updated_at: string;
}
export interface BlogPostPhoto {
  job_file_id: string | null;
  url: string;
  alt: string;
}
export interface BlogPost {
  youtube_id?: string | null;
  id: string;
  tenant_id: string;
  job_card_id: string | null;
  slug: string;
  title: string;
  description: string;
  body: string;
  suburb: string | null;
  job_type: string | null;
  photos: BlogPostPhoto[];
  cta: { heading?: string; text?: string; button?: string } | null;
  status: BlogPostStatus;
  concerns: string[];
  error: string | null;
  approved_by: string | null;
  published_url: string | null;
  commit_sha: string | null;
  created_at: string;
  published_at: string | null;
}

export interface Task {
  id: string;
  tenant_id: string;
  job_card_id: string | null;
  // Auto-assigned by a Postgres trigger on insert - see JobCard.number.
  number: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  assigned_to: string | null;
  due_date: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // Asana-style project engine (see the asana_task_engine migration).
  // section_id is a purely organisational Kanban-column position within
  // project_id - independent of `status` above, which still drives
  // completion everywhere it always has (see the migration's own comment).
  project_id: string | null;
  section_id: string | null;
  // Subtasks are ordinary tasks rows with parent_task_id set - no separate
  // subtask table.
  parent_task_id: string | null;
  priority: TaskPriority;
  is_milestone: boolean;
  start_date: string | null;
  position_order: number;
  estimated_hours: number | null;
  actual_hours: number | null;
  // JMS entity links - job linking reuses job_card_id above, these two are
  // the new ones.
  client_id: string | null;
  property_id: string | null;
  // Eisenhower Matrix (see the eisenhower_matrix migration) - two
  // independent nullable axes, not a single quadrant enum, so each can be
  // set/cleared on its own. Both null means "Unsorted" (never classified).
  // Named is_urgent/is_important rather than urgent/important to stay
  // unambiguous next to TaskPriority's own 'urgent' value below, which is a
  // separate, pre-existing concept - use taskQuadrant() to derive the
  // quadrant rather than reading these two directly.
  is_urgent: boolean | null;
  is_important: boolean | null;
}

export type TaskPriority = "low" | "medium" | "high" | "urgent";

// The four Eisenhower Matrix quadrants, plus "unsorted" for a task that
// hasn't been classified on either axis yet. See taskQuadrant() in tasks.ts
// for how a Task's is_urgent/is_important resolve to one of these.
export type TaskQuadrant = "do_first" | "schedule" | "delegate" | "eliminate" | "unsorted";

export type TaskProjectViewType = "BOARD" | "LIST" | "CALENDAR" | "TIMELINE";

export interface TaskProject {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  color_hex: string;
  icon: string;
  view_type: TaskProjectViewType;
  is_archived: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskSection {
  id: string;
  tenant_id: string;
  project_id: string;
  name: string;
  position_order: number;
  created_at: string;
}

// A directed edge: blocking_task_id blocks dependent_task_id.
export interface TaskDependency {
  id: string;
  tenant_id: string;
  blocking_task_id: string;
  dependent_task_id: string;
  created_at: string;
}

export type TaskCustomFieldType = "text" | "number" | "dropdown" | "date";

export interface TaskCustomField {
  id: string;
  tenant_id: string;
  project_id: string;
  name: string;
  field_type: TaskCustomFieldType;
  // Option strings, DROPDOWN fields only - e.g. ["Roof", "Gutters"]. Null
  // for every other field_type.
  options: string[] | null;
  position_order: number;
  created_at: string;
  updated_at: string;
}

// One row per task+custom_field pair - only the column matching the
// field's own field_type is populated, the other two stay null.
export interface TaskCustomFieldValue {
  id: string;
  tenant_id: string;
  task_id: string;
  custom_field_id: string;
  value_text: string | null;
  value_number: number | null;
  value_date: string | null;
  created_at: string;
  updated_at: string;
}

// System-generated field-change history - populated by the
// log_task_activity trigger, never inserted directly from the client. See
// TaskNote for the human-authored comment half of the activity feed.
export interface TaskActivityLog {
  id: string;
  tenant_id: string;
  task_id: string;
  actor_id: string | null;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
}

export interface TaskNote {
  id: string;
  tenant_id: string;
  task_id: string;
  author_id: string | null;
  body: string;
  created_at: string;
}

export interface TaskFile {
  id: string;
  tenant_id: string;
  task_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface Template {
  id: string;
  tenant_id: string;
  type: TemplateType;
  name: string;
  default_line_items: LineItemInput[];
  terms_text: string | null;
  created_at: string;
  updated_at: string;
}

// Line Total = Qty x [(Labour Rate x Hours + Material Cost) x (1 + Markup%)]
// (confirmed with the person - the reference formula had no quantity term,
// but quantity was also requested as its own field; quantity multiplies the
// whole bracketed amount). unit_price_cents holds that bracketed per-unit
// price - it's a derived value (see money.ts's computeLineItemUnitPriceCents),
// not directly user-entered, kept as a real column/field so the existing
// subtotal math (quantity * unit_price_cents) doesn't need to change at all.
export interface LineItemInput {
  description: string;
  quantity: number;
  labour_rate_cents: number;
  labour_hours: number;
  material_cost_cents: number;
  markup_percent: number;
  unit_price_cents: number;
  gst_applicable: boolean;
  sort_order: number;
  // Membership discount engine (see the membership_discount_engine
  // migration) - is_callout_fee is a flag copied at add-time (from a
  // price_book_items row, or set manually), waived_amount_cents is
  // server-computed at save time, never client-set for a non-overridden
  // document. unit_price_cents itself never changes because of a waiver -
  // see calculate_line_item_totals's own comment on why waiving subtracts
  // rather than zeroes. Both optional here (rather than required, even
  // though the DB columns are NOT NULL) so every existing line-item-editor
  // call site across desktop/mobile that builds one of these objects
  // without them still compiles - the server defaults a missing
  // is_callout_fee to false and waived_amount_cents to 0 either way (see
  // replace_quote_line_items/replace_invoice_line_items's own coalesce).
  is_callout_fee?: boolean;
  waived_amount_cents?: number;
  // "Subby box" - per-unit subcontractor cost on this line, same convention
  // as material_cost_cents (multiplied by quantity, included in
  // computeLineItemUnitPriceCents' pre-markup cost basis). Optional for the
  // same reason as is_callout_fee/waived_amount_cents above - every
  // existing line-item-editor call site still compiles without them.
  is_subcontracted?: boolean;
  subcontractor_cost_cents?: number;
  // Optional/bundled line items - is_optional/is_included only meaningfully
  // apply to quote_line_items (an invoice's items are already resolved by
  // the time they exist - see the optional_bundled_line_items migration).
  // is_included is the client's live selection once a quote's been sent -
  // starts false for a newly-marked-optional item (an upsell they opt into,
  // not a default-included item to remove), always true otherwise.
  // bundle_name groups related items under one heading (presentation only -
  // a bundle's price is just the sum of its items, no separate bundle
  // price); image_url is a per-item photo shown alongside it.
  is_optional?: boolean;
  is_included?: boolean;
  bundle_name?: string | null;
  image_url?: string | null;
  // Quote options (quote_options migration): which option this quote line
  // belongs to; null/absent = the shared section, in every option.
  option_id?: string | null;
  // Itemised quoting rework (line_item_rework_schema migration). All
  // optional/additive - a line with pricing_model unset or 'legacy' behaves
  // exactly as before, still priced by the labour_rate_cents/labour_hours/
  // material_cost_cents/markup_percent fields above and
  // computeLineItemUnitPriceCents. A line with pricing_model 'itemized' is
  // priced instead by LineItemCrewInput[]/LineItemMaterialInput[] (when
  // present) or labour_cost_rate_cents/labour_charge_out_rate_cents (the
  // no-crew case) plus material_margin_percent/the allowance fields below -
  // see money.ts's computeItemizedLinePricing. unit_price_cents is still
  // the one persisted/trusted value either way (never recomputed
  // server-side); the itemized fields exist purely so the office can see
  // and edit the cost breakdown that produced it.
  pricing_model?: LineItemPricingModel;
  // The unit the quantity is expressed in (e.g. "lm", "m2") - purely a label
  // for benchmark-rate reporting (unit_price_cents already carries the
  // actual $/unit rate via quantity * unit_price_cents, unchanged). Plain
  // string, not restricted to LINE_ITEM_UNITS - that list is only the
  // editor's curated dropdown; picking its "other" option stores whatever
  // free text the office types, same as bundle_name's own free-text field.
  unit?: string | null;
  // Simple (no crew breakdown) labour: cost per hour vs. what the client is
  // charged per hour. labour_charge_out_rate_cents already includes the
  // tradie's profit, so no markup is applied on top of it - unlike
  // material_margin_percent below. Ignored once crew is non-empty; the crew
  // rows' own cost_rate_cents/charge_out_rate_cents/hours take over.
  labour_cost_rate_cents?: number;
  labour_charge_out_rate_cents?: number;
  crew?: LineItemCrewInput[];
  // Itemised materials list - replaces material_cost_cents for an itemized
  // line (material_cost_cents stays 0/unused on it).
  materials?: LineItemMaterialInput[];
  // Margin % (not markup%) applied on top of the materials basis - after
  // waste_percent inflates it, and tip_fees_cents/equipment_hire_cents/
  // travel_cost_cents are added to it (those three allowances are "marked
  // up like materials", by design, not passed through at cost).
  material_margin_percent?: number;
  // Margin % on subcontractor_cost_cents, replacing the old flat
  // markup_percent for an itemized line's subcontracted cost.
  subcontractor_margin_percent?: number;
  // Inflates the material cost basis before material_margin_percent is
  // applied (ordering extra material to cover on-site waste) - so it's
  // automatically covered by the charged price, same mechanism as
  // contingency_percent below.
  waste_percent?: number;
  // Inflates the same cost basis as waste_percent, before margin - baked
  // into the charged price rather than being a margin-reducing internal-
  // only note, so the client's price already covers it.
  contingency_percent?: number;
  // Flat-dollar allowances, added to the materials cost basis (before
  // waste_percent/contingency_percent/material_margin_percent are applied,
  // same as any other material cost).
  tip_fees_cents?: number;
  equipment_hire_cents?: number;
  travel_cost_cents?: number;
  // Client-visible - prints on the PDF/approval page directly under the
  // line's description (see get_quote_for_approval/get_invoice_for_approval
  // and quote-invoice-pdf.ts).
  warranty_text?: string | null;
  // Office-only - never sent to the PDF or the public approval page, same
  // treatment as the cost-breakdown fields above.
  internal_notes?: string | null;
  // The Price Book item this line was added from, if any - kept even if
  // the description is edited afterwards. Null for a custom line.
  price_book_item_id?: string | null;
}

export type LineItemPricingModel = "legacy" | "itemized";

// Curated so benchmark rates (e.g. "ridge re-bed = $X/lm") stay comparable
// across jobs instead of fragmenting into free-text variants of the same
// unit - "other" is the escape hatch for anything not on this list.
export const LINE_ITEM_UNITS = ["lm", "m2", "m3", "ea", "hr", "day", "kg", "L", "other"] as const;
export type LineItemUnit = (typeof LINE_ITEM_UNITS)[number];

// One worker on an itemized line - multiple rows let a line carry, e.g.,
// "you 8 hrs + offsider 8 hrs" at different cost rates. labour_cost_entry_id
// optionally links back to the Cost of Ops labour roster so cost_rate_cents
// can default from a real staff member's rate instead of being re-typed;
// nullable for an ad-hoc worker with no Cost of Ops entry.
export interface LineItemCrewInput {
  labour_cost_entry_id?: string | null;
  worker_name: string;
  cost_rate_cents: number;
  charge_out_rate_cents: number;
  hours: number;
  sort_order?: number;
}

// One row in an itemized line's materials sub-table.
export interface LineItemMaterialInput {
  description: string;
  quantity: number;
  unit_cost_cents: number;
  sort_order?: number;
}

export interface Quote {
  id: string;
  tenant_id: string;
  client_id: string;
  job_card_id: string | null;
  // Which of the client's addresses (client_sites) this quote is for - null
  // falls back to the client's own primary address, same as before this
  // column existed.
  site_id: string | null;
  template_id: string | null;
  quote_number: string;
  status: QuoteStatus;
  issue_date: string;
  expiry_date: string | null;
  subtotal_cents: number;
  gst_cents: number;
  total_cents: number;
  notes: string | null;
  // Frozen copy of a fine_print_templates row's body, picked from a
  // dropdown - never a live reference (see the fine_print_templates
  // migration's own comment). Plain editable text after that, same as
  // notes.
  fine_print_text: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  approval_status: ApprovalStatus | null;
  access_token: string | null;
  token_expires_at: string | null;
  viewed_at: string | null;
  accepted_at: string | null;
  accepted_by_name: string | null;
  // Proof of acceptance captured on the public approval page - a drawn
  // signature stamped onto the document itself, not just a typed name (see
  // the quote_invoice_signature migration).
  accepted_signature_svg: string | null;
  declined_at: string | null;
  decline_reason: string | null;
  // The office's own categorisation of why a quote was lost, picked from
  // a fixed list so Analytics can count by reason - decline_reason above
  // is the client's free text from the approval page.
  lost_reason_category: QuoteLostReason | null;
  referral_partner_id: string | null;
  referral_fee_paid: boolean;
  referral_fee_amount_cents: number | null;
  // Client-supplied purchase order reference - optional, any client type
  // (not the real-estate/strata-only job_cards.work_order_number). Shown
  // on the PDF only when set.
  po_number: string | null;
  // Membership discount engine (see the membership_discount_engine
  // migration) - client_membership_id/membership_discount_percent/cents
  // are auto-set from the client's active membership on every line-item
  // save, UNLESS membership_discount_overridden is true, in which case an
  // admin has taken manual control and these stay exactly as they last
  // set them (see set_quote_membership_discount_override).
  client_membership_id: string | null;
  membership_discount_percent: number;
  membership_discount_cents: number;
  membership_discount_overridden: boolean;
  // Deposit asked for (payments migration): a % of the total or a fixed
  // amount, never both; both null = no deposit. deposit_paid_cents is kept
  // up to date from the payments taken against this quote.
  deposit_percent: number | null;
  deposit_fixed_cents: number | null;
  deposit_paid_cents: number;
  // Quote options: the option the client (or the office) went with. The
  // quote's totals are that option's, or the recommended one's until then.
  chosen_option_id: string | null;
  last_viewed_at: string | null;
  last_view_notified_at: string | null;
}

// One of a quote's options (quote_options migration). Totals include the
// shared lines, the option's own lines and its included optional extras,
// less any membership discount.
export interface QuoteOption {
  id: string;
  tenant_id: string;
  quote_id: string;
  name: string;
  description: string | null;
  is_recommended: boolean;
  sort_order: number;
  subtotal_cents: number;
  gst_cents: number;
  membership_discount_cents: number;
  total_cents: number;
  created_at: string;
}

export interface QuoteLineItem extends LineItemInput {
  id: string;
  tenant_id: string;
  quote_id: string;
}

export interface Invoice {
  id: string;
  tenant_id: string;
  client_id: string;
  job_card_id: string | null;
  quote_id: string | null;
  // Which of the client's addresses (client_sites) this invoice is for -
  // null falls back to the client's own primary address.
  site_id: string | null;
  invoice_number: string;
  status: InvoiceStatus;
  issue_date: string;
  due_date: string | null;
  subtotal_cents: number;
  gst_cents: number;
  total_cents: number;
  notes: string | null;
  // Frozen copy of a fine_print_templates row's body, picked from a
  // dropdown - never a live reference (see the fine_print_templates
  // migration's own comment). Plain editable text after that, same as
  // notes.
  fine_print_text: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  approval_status: ApprovalStatus | null;
  access_token: string | null;
  token_expires_at: string | null;
  viewed_at: string | null;
  accepted_at: string | null;
  accepted_by_name: string | null;
  accepted_signature_svg: string | null;
  declined_at: string | null;
  decline_reason: string | null;
  // Stripe Checkout - see the stripe_payments migration. stripe_checkout_url
  // is (re)generated by the approve Edge Function the first time an
  // accepted, unpaid invoice's payment link is requested, and reused until
  // it expires or the invoice is paid.
  stripe_checkout_url: string | null;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  // Set once, the first time status transitions to 'paid' - see
  // set_invoice_paid_at in the b2b_referral_tracking migration. Not
  // cleared if status ever moves off 'paid' again.
  paid_at: string | null;
  // Xero sync (Phase 1, one-way push - see the xero-sync Edge Function's
  // own comment). xero_invoice_id is null until the first successful
  // sync, then reused on every later sync (an update, not a duplicate).
  // xero_sync_error holds the last failed sync's message, cleared back to
  // null on the next successful one.
  xero_invoice_id: string | null;
  xero_synced_at: string | null;
  xero_sync_error: string | null;
  // Real-estate/strata jobs: redirects who this invoice is billed to (PDF
  // Bill To name/contact + the email composer's default recipient) from
  // the job's agency/PM client row to the property's owner_landlord_*
  // contact fields instead - see InvoiceDetail.tsx's "Bill to" control.
  // False (the default) is identical to this app's pre-existing behaviour.
  bill_to_landlord: boolean;
  // Client-supplied purchase order reference - optional, any client type
  // (not the real-estate/strata-only job_cards.work_order_number). Shown
  // on the PDF only when set.
  po_number: string | null;
  // Membership discount engine - see Quote's own identical fields.
  client_membership_id: string | null;
  membership_discount_percent: number;
  membership_discount_cents: number;
  membership_discount_overridden: boolean;
  // Sum of the payments against this invoice (deposits included), kept up
  // to date by the database - see the payments migration. status turns
  // 'paid' by itself once this covers total_cents.
  amount_paid_cents: number;
  // What the cached stripe_checkout_url charges, and when it was made.
  stripe_checkout_amount_cents: number | null;
  stripe_checkout_created_at: string | null;
  // Xero two-way sync: waiting to be pushed (new, changed or voided here),
  // when the last push failed, and Xero's own total/status.
  xero_needs_sync: boolean;
  xero_sync_failed_at: string | null;
  xero_total_cents: number | null;
  xero_status: string | null;
}

export type PaymentMethod = "tap_to_pay" | "card_online" | "card" | "cash" | "bank_transfer" | "cheque" | "other" | "xero";

// Settings' Xero account per payment method (xero_two_way_sync migration).
// "stripe" covers Tap to Pay and online card payments.
export type XeroPaymentAccountKey = "stripe" | "card" | "cash" | "bank_transfer" | "cheque" | "other";
export type XeroPaymentAccounts = Partial<Record<XeroPaymentAccountKey, { id: string; name: string }>>;

// One payment received - see the payments migration. Written only through
// the record_payment / delete_payment RPCs (and the Stripe functions).
export interface Payment {
  id: string;
  tenant_id: string;
  client_id: string | null;
  job_card_id: string | null;
  // A deposit is taken against a quote; once the quote has an invoice it
  // also points at that invoice.
  quote_id: string | null;
  invoice_id: string | null;
  kind: "deposit" | "payment";
  method: PaymentMethod;
  amount_cents: number;
  paid_at: string;
  reference: string | null;
  notes: string | null;
  stripe_payment_intent_id: string | null;
  stripe_checkout_session_id: string | null;
  recorded_by: string | null;
  created_at: string;
  // Xero two-way sync: 'xero' = a payment made in Xero and brought in here.
  source: "app" | "xero";
  xero_payment_id: string | null;
  xero_amount_cents: number | null;
  xero_synced_at: string | null;
  xero_sync_error: string | null;
  xero_sync_failed_at: string | null;
  // Never sent to Xero (came from Xero, or a placeholder for money received
  // outside the app, or recorded before two-way sync).
  xero_skip: boolean;
}

export interface InvoiceLineItem extends LineItemInput {
  id: string;
  tenant_id: string;
  invoice_id: string;
}

export interface PriceBookCategory {
  id: string;
  tenant_id: string;
  name: string;
  sort_order: number;
  // Shown as the tile's background image (name overlaid at the bottom)
  // instead of the plain color swatch, when set.
  image_url: string | null;
  created_at: string;
  updated_at: string;
}

// One row per tenant (may not exist yet - treat a missing row as "custom").
export interface PriceBookSettings {
  id: string;
  tenant_id: string;
  category_sort_mode: "custom" | "alphabetical";
  created_at: string;
  updated_at: string;
}

// The template a quote/invoice line item gets created from, not a line item
// itself - no quantity or gst_applicable, those only apply once something's
// actually added to a specific quote/invoice.
export interface PriceBookItem {
  id: string;
  tenant_id: string;
  category_id: string;
  description: string;
  labour_rate_cents: number;
  labour_hours: number;
  material_cost_cents: number;
  markup_percent: number;
  sort_order: number;
  // Shown as the tile's background image (name overlaid at the bottom)
  // instead of the plain color swatch, when set.
  image_url: string | null;
  // Marks which catalogue item(s) represent a call-out fee, so the
  // membership discount engine can zero-price it for a member client
  // separately from the percentage discount - see the
  // membership_plans_and_clients migration. Optional here (the DB column
  // is NOT NULL default false) so existing price-book editor call sites
  // that build this object without it still compile - not yet surfaced as
  // an editable toggle anywhere in the UI (see docs/SETUP.md's own
  // write-up on this gap).
  is_callout_fee?: boolean;
  // Itemised quoting rework (price_book_unit_warranty migration) - carried
  // straight through to a new line item by AddLineItemBar, same as the
  // price fields above.
  unit?: string | null;
  warranty_text?: string | null;
  // Full itemized cost-rate/charge-rate/margin split (price_book_itemized_
  // pricing migration) - the "later pass" the migration above deferred.
  // Same fields/meaning as LineItemInput's own itemized additions, with
  // one difference: quantity here is the benchmark denominator the
  // itemized total was priced at (e.g. "70" for a $X/70-per-lm rate), not
  // a document line's multiplier - see that migration's own comment.
  // crew/materials are fetched separately (price_book_item_crew/
  // price_book_item_materials), not embedded here, same split as
  // PriceBookItemCrew/PriceBookItemMaterial below.
  quantity?: number;
  gst_applicable?: boolean;
  pricing_model?: LineItemPricingModel;
  labour_cost_rate_cents?: number | null;
  labour_charge_out_rate_cents?: number | null;
  material_margin_percent?: number | null;
  subcontractor_margin_percent?: number | null;
  waste_percent?: number | null;
  contingency_percent?: number | null;
  tip_fees_cents?: number | null;
  equipment_hire_cents?: number | null;
  travel_cost_cents?: number | null;
  is_subcontracted?: boolean;
  subcontractor_cost_cents?: number;
  created_at: string;
  updated_at: string;
}

export interface PriceBookItemVariation {
  id: string;
  tenant_id: string;
  price_book_item_id: string;
  name: string;
  labour_rate_cents: number;
  labour_hours: number;
  material_cost_cents: number;
  markup_percent: number;
  sort_order: number;
  unit?: string | null;
  warranty_text?: string | null;
  // Same itemized fields as PriceBookItem above.
  quantity?: number;
  gst_applicable?: boolean;
  pricing_model?: LineItemPricingModel;
  labour_cost_rate_cents?: number | null;
  labour_charge_out_rate_cents?: number | null;
  material_margin_percent?: number | null;
  subcontractor_margin_percent?: number | null;
  waste_percent?: number | null;
  contingency_percent?: number | null;
  tip_fees_cents?: number | null;
  equipment_hire_cents?: number | null;
  travel_cost_cents?: number | null;
  is_subcontracted?: boolean;
  subcontractor_cost_cents?: number;
  created_at: string;
  updated_at: string;
}

// Crew/materials child rows for an itemized price book item or variation -
// mirrors LineItemCrewInput/LineItemMaterialInput's shape but as a real DB
// row (id/tenant_id/parent id), same split as quote_line_item_crew vs
// LineItemCrewInput. One pair of types per parent table, matching the
// price_book_itemized_pricing migration's own four child tables.
export interface PriceBookItemCrew {
  id: string;
  tenant_id: string;
  price_book_item_id: string;
  labour_cost_entry_id: string | null;
  worker_name: string;
  cost_rate_cents: number;
  charge_out_rate_cents: number;
  hours: number;
  sort_order: number;
}

export interface PriceBookItemMaterial {
  id: string;
  tenant_id: string;
  price_book_item_id: string;
  description: string;
  quantity: number;
  unit_cost_cents: number;
  sort_order: number;
}

export interface PriceBookItemVariationCrew {
  id: string;
  tenant_id: string;
  price_book_item_variation_id: string;
  labour_cost_entry_id: string | null;
  worker_name: string;
  cost_rate_cents: number;
  charge_out_rate_cents: number;
  hours: number;
  sort_order: number;
}

export interface PriceBookItemVariationMaterial {
  id: string;
  tenant_id: string;
  price_book_item_variation_id: string;
  description: string;
  quantity: number;
  unit_cost_cents: number;
  sort_order: number;
}

// A named, pre-built set of line items (e.g. everything a hot water system
// replacement needs) - see line_item_bundle_items below for the member
// lines. Inserted together into a quote/invoice from AddLineItemBar in one
// click, with every inserted item's bundle_name set to this bundle's name
// (see the optional_bundled_line_items migration) so they show grouped
// under a heading automatically.
export interface LineItemBundle {
  id: string;
  tenant_id: string;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// price_book_item_id set: a catalogue-linked item - description/
// labour_rate_cents/labour_hours/material_cost_cents/markup_percent are
// null and ignored, the CURRENT price_book_items row is used instead at
// insertion time (never a frozen copy). price_book_item_id null: a
// standalone custom item using those columns directly. quantity always
// lives here regardless (price_book_items has no quantity concept of its
// own - it's a unit template).
export interface LineItemBundleItem {
  id: string;
  tenant_id: string;
  bundle_id: string;
  price_book_item_id: string | null;
  description: string | null;
  labour_rate_cents: number;
  labour_hours: number;
  material_cost_cents: number;
  markup_percent: number;
  quantity: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// Reusable named terms/conditions text, picked from a dropdown on a quote/
// invoice - see the fine_print_templates migration's own comment for why
// picking one copies its body (quotes/invoices' own fine_print_text) rather
// than keeping a live reference to this row.
export interface FinePrintTemplate {
  id: string;
  tenant_id: string;
  name: string;
  body: string;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type CalendarEventSource = "app" | "google_personal";

// The four categories the calendar UI actually distinguishes with color -
// derived from an event's own fields (job_card_id -> "job", task_id ->
// "task", source='google_personal' -> "personal", anything else ->
// "general"), not a free-form field of its own. See
// packages/shared/src/calendar-recurrence.ts's categoryForEvent().
export type CalendarEventCategory = "job" | "task" | "personal" | "general";

export type CalendarCategoryColors = Record<CalendarEventCategory, string>;

export const DEFAULT_CALENDAR_CATEGORY_COLORS: CalendarCategoryColors = {
  job: "#1d4ed8",
  task: "#16a34a",
  personal: "#f59e0b",
  general: "#6b7280",
};

// Recurrence frequency + interval + how the series ends. Deliberately far
// simpler than an RFC 5545 RRULE string - this app only ever needs to
// generate a finite list of occurrence dates up front (see
// generateRecurrenceOccurrences in calendar-recurrence.ts), never parse
// an arbitrary externally-authored rule, so there's no value in the full
// RRULE grammar's complexity.
export type RecurrenceFrequency = "daily" | "weekly" | "monthly";

export interface RecurrenceRule {
  freq: RecurrenceFrequency;
  interval: number;
  // Only meaningful for freq: 'weekly' - 0 (Sunday) through 6 (Saturday).
  // Defaults to the start date's own weekday when omitted.
  byWeekday?: number[];
  endType: "never" | "on" | "after";
  // ISO date (yyyy-mm-dd), required when endType is 'on'.
  endDate?: string;
  // Occurrence count including the first, required when endType is 'after'.
  count?: number;
}

export interface CalendarEvent {
  id: string;
  tenant_id: string;
  title: string;
  description: string | null;
  location: string | null;
  guests: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  job_card_id: string | null;
  task_id: string | null;
  google_calendar_id: string | null;
  google_event_id: string | null;
  last_synced_at: string | null;
  // 'app': created in this app, two-way synced with Google when the
  // resolved assignee has connected their calendar. 'google_personal':
  // imported from a technician's own Google Calendar - title/description/
  // location/guests on this row are always "Busy"/null regardless of
  // source, since the real content only exists in
  // CalendarEventPersonalDetails, which RLS restricts to the owning
  // profile. See supabase/migrations/20260902000100_google_calendar_sync.sql.
  source: CalendarEventSource;
  owner_profile_id: string | null;
  google_calendar_connection_id: string | null;
  // Every occurrence of a recurring event is its own independent row with
  // the same recurrence_rule/recurrence_group_id (denormalized, not a
  // single "series master") - see the calendar_recurrence_and_colors
  // migration's own comment on why. Both null for a non-recurring event.
  recurrence_rule: RecurrenceRule | null;
  recurrence_group_id: string | null;
  // Directly overrides the derived category/color (see categoryForEvent
  // in calendar-recurrence.ts) - null means "derive it as usual from
  // job_card_id/task_id/source". Only 'job' | 'task' | 'general' are
  // valid here, never 'personal' - see the calendar_category_override
  // migration's own check constraint.
  category_override: Exclude<CalendarEventCategory, "personal"> | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// The real title/description/location/guests of a 'google_personal'
// CalendarEvent - only ever readable by its owner (RLS: owner_profile_id =
// auth.uid()), so an unfiltered fetch of this table always safely returns
// just the caller's own rows. The app merges these back onto the matching
// CalendarEvent client-side for events the viewer owns; every other
// google_personal row is displayed exactly as calendar_events itself has
// it (the "Busy" placeholder), with no further redaction needed.
export interface CalendarEventPersonalDetails {
  calendar_event_id: string;
  owner_profile_id: string;
  title: string;
  description: string | null;
  location: string | null;
  guests: string | null;
  created_at: string;
}

// Status shape returned by get_google_calendar_connection_status() -
// intentionally never includes tokens, only enough to drive a "Connect" vs
// "Connected as {email}" UI.
export interface GoogleCalendarConnectionStatus {
  connected: boolean;
  email?: string | null;
  connected_at?: string | null;
}

// Row shape returned by the admin-only list_google_calendar_connections()
// RPC - one row per tenant profile, connection fields null if not
// connected.
export interface GoogleCalendarConnectionListItem {
  profile_id: string;
  full_name: string;
  email: string;
  google_account_email: string | null;
  connected_at: string | null;
}

// A physical place stock lives - "Ute 1", "Main Warehouse", a shelf.
// Admin-managed setup data, same shape/RLS as ServiceCategory.
export interface InventoryLocation {
  id: string;
  tenant_id: string;
  name: string;
  type: string | null;
  created_at: string;
  updated_at: string;
}

// Inventory's own top-level category - "Material", "Tools", "First Aid
// Kit". Admin-managed setup data, same shape/RLS as InventoryLocation.
// Deliberately separate from ServiceCategory (job tagging) and
// PriceBookCategory (quote/invoice catalogue) - this hierarchy exists only
// to organise physical stock, see the inventory_material_categories
// migration.
export interface InventoryCategory {
  id: string;
  tenant_id: string;
  name: string;
  color: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// An optional second level under an InventoryCategory - "Roofing"/
// "Plumbing"/"Tapware" under "Material", say. Not every category needs
// one - an InventoryItem's subcategory_id is nullable for exactly that
// reason.
export interface InventorySubcategory {
  id: string;
  tenant_id: string;
  category_id: string;
  name: string;
  color: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// A named supplier an item is sourced from - "Bunnings", "Reece". Flat,
// admin-managed, tenant-wide read like InventoryCategory - no hierarchy
// needed here. See the inventory_suppliers_and_targets migration.
export interface InventorySupplier {
  id: string;
  tenant_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

// The actual thing being stocked - "Silicone tube - clear", "Cordless
// drill". Its own standalone catalogue, unrelated to PriceBookItem (see
// the inventory_material_categories migration for why those two turned
// out not to be the same thing). reorder_threshold/ideal_stock/
// supplier_id are properties of the item itself (not of any one location
// it's stocked at) - see the inventory_suppliers_and_targets migration,
// which moved reorder_threshold here from InventoryLevel.
export interface InventoryItem {
  id: string;
  tenant_id: string;
  category_id: string;
  subcategory_id: string | null;
  supplier_id: string | null;
  name: string;
  // The quantity at a location that triggers the Low-Stock queue.
  reorder_threshold: number;
  // The target quantity a reorder should bring a location back up to -
  // distinct from reorder_threshold (the alert point) - see
  // suggestedReorderQuantity in apps/mobile/lib/pdf.ts.
  ideal_stock: number;
  // Shown as the mobile inventory tile's background image (name overlaid
  // at the bottom), same treatment as price book category/item tiles.
  image_url: string | null;
  created_at: string;
  updated_at: string;
}

// The quantity of an InventoryItem held at a given InventoryLocation.
// Unlike InventoryLocation/InventoryCategory/InventorySubcategory/
// InventoryItem/InventorySupplier, this is tenant-wide *writable* - see
// the inventory_stock_control migration's RLS comment.
export interface InventoryLevel {
  id: string;
  tenant_id: string;
  location_id: string;
  item_id: string;
  quantity: number;
  created_at: string;
  updated_at: string;
}

// Not its own table - an InventoryLevel joined with its item/location/
// category/subcategory/supplier names for display in the Low-Stock queue
// and the shopping list PDF. Built client-side (see the inventory
// screen's join over the PowerSync-local tables), not a server view.
export interface LowStockItem {
  inventory_level_id: string;
  location_id: string;
  location_name: string;
  item_id: string;
  item_name: string;
  category_id: string | null;
  category_name: string | null;
  subcategory_id: string | null;
  subcategory_name: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  quantity: number;
  reorder_threshold: number;
  ideal_stock: number;
}

export interface Coordinate {
  lat: number;
  lng: number;
}

// One traced section of roof within a JobMeasurement - "Main House Roof",
// "Garage", "Rear Pergola". flat_area_sqm/true_area_sqm are computed
// client-side (see geo.ts's polygonFlatAreaSqm/trueAreaSqm) and persisted
// alongside the raw coordinates rather than recomputed on every read, so a
// saved measurement's numbers stay exactly what was shown/saved even if
// the area math is refined later.
export interface Facet {
  id: string;
  name: string;
  pitch_degrees: number;
  flat_area_sqm: number;
  true_area_sqm: number;
  coordinates: Coordinate[];
}

// A saved roof measurement against a job - append-style history (like
// JobNote), not a single mutable record per job, since a roof can
// legitimately be re-measured over time. total_flat_area_sqm/
// total_true_area_sqm are the sum of every facet's own area, stored
// redundantly so screens/reports can read one number without summing
// `facets` themselves - see the roof_measurements migration.
export interface JobMeasurement {
  id: string;
  tenant_id: string;
  job_card_id: string;
  title: string;
  facets: Facet[];
  total_flat_area_sqm: number;
  total_true_area_sqm: number;
  snapshot_path: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Job Card Quote Tools - mirrors the quote_tools migration. Alongside the
// existing roof measurement tool (JobMeasurement above): a linear-distance
// measurer, an on-site material tally counter, a concrete volume
// calculator, and a material order form.
// ---------------------------------------------------------------------------

// A single drawn run (e.g. one gutter length) within a named measurement
// set - no independent lifecycle of its own, see the migration's comment.
export interface LinearMeasurementSegment {
  id: string;
  label: string;
  coordinates: Coordinate[];
  length_meters: number;
}

export interface JobLinearMeasurement {
  id: string;
  tenant_id: string;
  job_card_id: string;
  title: string;
  segments: LinearMeasurementSegment[];
  total_length_meters: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaterialTallyItem {
  id: string;
  name: string;
  count: number;
  category: string;
}

export interface JobMaterialTally {
  id: string;
  tenant_id: string;
  job_card_id: string;
  tally_name: string | null;
  items: MaterialTallyItem[];
  saved_to_notes: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// No updated_at - a recalculation is a new row, not an edit-in-place, see
// the migration's own comment.
export interface JobConcreteCalculation {
  id: string;
  tenant_id: string;
  job_card_id: string;
  calculation_name: string;
  length_meters: number;
  width_meters: number;
  depth_meters: number;
  waste_percentage: number;
  total_cubic_meters: number;
  estimated_bags_20kg: number;
  created_by: string | null;
  created_at: string;
}

export type MaterialOrderStatus = "DRAFT" | "ORDERED" | "DELIVERED" | "CANCELLED";

export interface MaterialOrderLineItem {
  item_name: string;
  quantity: number;
  unit_type: string;
  notes: string;
}

export interface JobMaterialOrder {
  id: string;
  tenant_id: string;
  job_card_id: string;
  // Server-assigned on insert ("MAT-001", "MAT-002", ...) - see the
  // migration's assign_material_order_number trigger.
  order_number: string;
  supplier_name: string | null;
  delivery_date: string | null;
  line_items: MaterialOrderLineItem[];
  status: MaterialOrderStatus;
  // Populated only if/when a real PDF-generation-and-storage pipeline is
  // wired up for material orders - see the migration's own comment on why
  // that's out of scope for now (desktop's PDF "export" elsewhere is a
  // browser print dialog, not a stored file).
  pdf_url: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Leak Check Checklist - mirrors the leak_check_checklist migration. A
// residential plumbing leak inspection tool: a library of admin-managed
// templates (LeakCheckTemplate + categories/items) a technician picks from
// to start a job's own checklist (JobLeakCheck + categories/items), which is
// then freely customised per property - add/remove a fixture row, mark a
// result, add a category on the fly. See the migration's own header
// comment for why categories are part of the template rather than a fixed
// set, and why item_type is one table with mode-dependent columns rather
// than two.
// ---------------------------------------------------------------------------

export type LeakCheckItemType = "standard" | "water_meter";

export interface LeakCheckTemplate {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  is_archived: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeakCheckTemplateCategory {
  id: string;
  tenant_id: string;
  template_id: string;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface LeakCheckTemplateItem {
  id: string;
  tenant_id: string;
  template_id: string;
  category_id: string;
  item_type: LeakCheckItemType;
  label: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export type LeakCheckStatus = "in_progress" | "completed";

export interface JobLeakCheck {
  id: string;
  tenant_id: string;
  job_card_id: string;
  template_id: string | null;
  title: string;
  status: LeakCheckStatus;
  // Nullable, generated on demand by a dedicated RPC rather than at row
  // creation - see the migration's own comment (mirrors quotes/invoices'
  // own access_token pattern).
  share_token: string | null;
  shared_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobLeakCheckCategory {
  id: string;
  tenant_id: string;
  leak_check_id: string;
  job_card_id: string;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export type LeakCheckItemResult = "pass" | "fail" | "na";

export interface JobLeakCheckItem {
  id: string;
  tenant_id: string;
  leak_check_id: string;
  category_id: string;
  job_card_id: string;
  item_type: LeakCheckItemType;
  label: string;
  result: LeakCheckItemResult | null;
  notes: string | null;
  // water_meter rows only - see the migration's own comment. Null/unused
  // on a 'standard' row.
  meter_start_reading: number | null;
  meter_end_reading: number | null;
  meter_wait_minutes: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface JobLeakCheckItemFile {
  id: string;
  tenant_id: string;
  item_id: string;
  job_card_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  created_at: string;
}

// Mirrors supabase/migrations/20260804000100_communication_engine.sql.
export type CommunicationDelayUnit = "hours" | "days";
export type CommunicationDelayDirection = "before" | "after";
// "both" is only valid on a CommunicationRule (send via whichever channel
// has an active template); a rendered/scheduled message is always exactly
// one of "sms" | "email" - see CommunicationMessageChannel below.
export type CommunicationChannel = "sms" | "email" | "both";
export type CommunicationMessageChannel = "sms" | "email";
export type CommunicationTemplateCategory = "quote" | "invoice" | "booking" | "field";
export type ScheduledCommunicationEntityType =
  | "quote"
  | "invoice"
  | "job"
  | "calendar_event"
  | "client"
  | "property_asset"
  | "referral_partner"
  | "report"
  | "purchase_order"
  | "subcontractor"
  | "client_membership"
  | "knowledge_article";
export type ScheduledCommunicationStatus = "pending" | "sent" | "cancelled" | "failed";

// One row per seeded trigger_key (quote_stage_1, quote_stage_2,
// invoice_pre_due, invoice_overdue_1, job_review_request, job_on_the_way) -
// the mobile Automation & Messaging Settings screen edits these in place,
// it doesn't let a tenant define new trigger_keys of their own.
export interface CommunicationRule {
  id: string;
  tenant_id: string;
  trigger_key: string;
  is_enabled: boolean;
  delay_offset_value: number;
  delay_offset_unit: CommunicationDelayUnit;
  delay_direction: CommunicationDelayDirection;
  channel: CommunicationChannel;
  quiet_hours_start: string;
  quiet_hours_end: string;
  created_at: string;
  updated_at: string;
}

export interface CommunicationTemplate {
  id: string;
  tenant_id: string;
  trigger_key: string;
  name: string;
  type: CommunicationMessageChannel;
  category: CommunicationTemplateCategory;
  subject: string | null;
  body: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// content is a base64 data URI (e.g. "data:application/pdf;base64,...")
// exactly like accepted_signature_svg's convention, not raw base64 -
// keeping the MIME type folded into the string itself means Resend's
// `attachments[].content` field (which wants raw base64) needs a small
// strip-the-prefix step at send time (see process-scheduled-comms),
// rather than needing content_type carried as a second field here.
export interface EmailAttachment {
  filename: string;
  content: string;
}

// A single outbound message, auto-scheduled by a Postgres trigger (quote
// sent, invoice sent) or manually inserted from the mobile app ("On The
// Way", review request) - dispatched by the process-scheduled-comms Edge
// Function on its next cron sweep. rendered_subject/rendered_body start as
// a copy of the matching CommunicationTemplate at schedule time and get
// overwritten with the final token-substituted text at send time.
export interface ScheduledCommunication {
  id: string;
  tenant_id: string;
  entity_type: ScheduledCommunicationEntityType;
  entity_id: string;
  trigger_key: string;
  template_id: string | null;
  channel: CommunicationMessageChannel;
  recipient_phone_or_email: string;
  // CC/BCC recipients for email sends - populated by EmailComposeModal
  // (see apps/desktop/src/components/EmailComposeModal.tsx), empty arrays
  // for anything scheduled the older way (automated triggers that never go
  // through the composer).
  cc_emails: string[];
  bcc_emails: string[];
  // Base64-encoded attachments (a quote/invoice PDF, or anything else
  // picked in the composer) - see EmailAttachment.
  attachments: EmailAttachment[];
  rendered_subject: string | null;
  rendered_body: string;
  scheduled_for: string;
  status: ScheduledCommunicationStatus;
  sent_at: string | null;
  cancellation_reason: string | null;
  failure_reason: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// B2B Partner & Referral Tracking module - mirrors the
// b2b_referral_tracking migration.
// ---------------------------------------------------------------------------

export type ReferralGroupType = "bni_chapter" | "networking_group" | "trade_association" | "corporate_network";
export type ReferralPartnerType =
  | "bni_member"
  | "real_estate_agent"
  | "builder_contractor"
  | "architect"
  | "insurance_adjuster"
  | "existing_client"
  | "other_b2b";
export type ReferralPartnerTier = "bronze" | "silver" | "gold" | "vip";
export type ReferralRewardType = "none" | "commission_percent" | "flat_fee" | "gift_card";
export type ReferralPartnerStatus = "active" | "inactive";

export interface ReferralGroup {
  id: string;
  tenant_id: string;
  name: string;
  group_type: ReferralGroupType;
  meeting_day: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReferralPartner {
  id: string;
  tenant_id: string;
  group_id: string | null;
  company_name: string | null;
  contact_first_name: string;
  contact_last_name: string | null;
  email: string | null;
  mobile: string | null;
  partner_type: ReferralPartnerType;
  tier: ReferralPartnerTier;
  reward_type: ReferralRewardType;
  // reward_percent (e.g. 5.00 for 5%) when reward_type = 'commission_percent';
  // reward_flat_cents for 'flat_fee'/'gift_card' - see the migration's own
  // comment for why the spec's single decimal field was split in two.
  reward_percent: number | null;
  reward_flat_cents: number | null;
  status: ReferralPartnerStatus;
  created_at: string;
  updated_at: string;
}

// A referral passed OUT to a partner (Workflow 4) - the inverse of a
// referral_partner_id on a job/quote, which tracks referrals that came IN.
export interface ReferralReciprocityLog {
  id: string;
  tenant_id: string;
  partner_id: string;
  client_name: string;
  description: string | null;
  estimated_value_cents: number | null;
  date_passed: string;
  created_by: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Dynamic Reports & Safety Documentation Engine - mirrors the
// reports_safety_engine migration. See reports.ts for
// ReportStructureSchema/ReportFormData (the jsonb column shapes).
// ---------------------------------------------------------------------------

export interface ReportCategory {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  icon: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReportSubcategory {
  id: string;
  tenant_id: string;
  category_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface ReportTemplate {
  id: string;
  tenant_id: string;
  subcategory_id: string;
  title: string;
  description: string | null;
  is_swms: boolean;
  structure_schema: ReportStructureSchema;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type ReportInstanceStatus = "draft" | "completed" | "archived";

export interface ReportGeoLocation {
  lat: number;
  lng: number;
  captured_at: string;
}

export interface ReportInstance {
  id: string;
  tenant_id: string;
  template_id: string;
  job_card_id: string | null;
  client_id: string | null;
  created_by: string | null;
  status: ReportInstanceStatus;
  form_data: ReportFormData;
  geo_location: ReportGeoLocation | null;
  pdf_storage_path: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ReportSignerRole = "technician" | "client" | "sub_contractor" | "site_supervisor";

export interface ReportSignature {
  id: string;
  tenant_id: string;
  report_instance_id: string;
  signer_name: string;
  signer_role: ReportSignerRole;
  signature_svg_data: string;
  signed_at: string;
}

// ---------------------------------------------------------------------------
// Subcontractor Management & Procurement - mirrors the
// subcontractor_management migration.
// ---------------------------------------------------------------------------

export type SubcontractorTrade =
  | "plumber"
  | "roofer"
  | "electrician"
  | "hvac"
  | "painter"
  | "carpenter"
  | "plasterer"
  | "cleaner"
  | "other";

// "compliance_hold" is never set directly by the app - only
// recompute_subcontractor_compliance_status (trigger + the daily
// process-subcontractor-compliance sweep) writes it. See the migration's
// own comment.
export type SubcontractorStatus = "active" | "inactive" | "compliance_hold";

export interface SubcontractorCompany {
  id: string;
  tenant_id: string;
  company_name: string;
  abn: string | null;
  trades: SubcontractorTrade[];
  preference_tier: number;
  payment_terms_days: number;
  status: SubcontractorStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SubcontractorContact {
  id: string;
  tenant_id: string;
  subcontractor_id: string;
  first_name: string;
  last_name: string | null;
  role_title: string | null;
  email: string;
  mobile: string | null;
  work_phone: string | null;
  is_primary_contact: boolean;
  created_at: string;
  updated_at: string;
}

export type SubcontractorDocType = "public_liability" | "workers_comp" | "trade_license" | "white_card" | "safety_induction" | "other";

export interface SubcontractorComplianceDoc {
  id: string;
  tenant_id: string;
  subcontractor_id: string;
  doc_type: SubcontractorDocType;
  doc_number: string | null;
  storage_path: string;
  issue_date: string | null;
  expiry_date: string | null;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
}

// draft -> sent -> (quote requests only: quoted) -> accepted -> completed
// -> paid, or cancelled at any point before completed. See the migration's
// own comment for why one table covers both a Quote Request and a real
// Work Order/PO.
export type PurchaseOrderStatus = "draft" | "sent" | "quoted" | "accepted" | "completed" | "paid" | "cancelled";

export interface PurchaseOrderLineItem {
  description: string;
  quantity: number;
  unit_cost_cents: number;
}

export interface PurchaseOrder {
  id: string;
  tenant_id: string;
  po_number: string | null;
  job_card_id: string;
  subcontractor_id: string;
  contact_id: string | null;
  is_quote_request: boolean;
  status: PurchaseOrderStatus;
  line_items: PurchaseOrderLineItem[];
  total_cost_cents: number;
  billed_to_client_cents: number | null;
  access_token: string | null;
  token_expires_at: string | null;
  quoted_at: string | null;
  pdf_storage_path: string | null;
  issued_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Membership Module (Munus) - mirrors membership_plans_and_clients.sql,
// membership_discount_engine.sql, and membership_communications.sql. A
// layer on top of the existing client/job/quote/invoice schema, same shape
// as the Real Estate & Strata module - see those migrations' own header
// comments for the RLS reasoning behind each table.
// ---------------------------------------------------------------------------

export type MembershipStatus = "active" | "past_due" | "cancelled" | "expired";
export type MembershipBenefitType = "annual_roof_inspection" | "annual_plumbing_check";

// One row per tenant for now - is_active is enforced unique per tenant by
// a partial index (see the migration's own comment on how trivial it'd be
// to relax that into multi-tier support later).
export interface MembershipPlan {
  id: string;
  tenant_id: string;
  name: string;
  annual_price_cents: number;
  stripe_price_id: string | null;
  discount_percent: number;
  waive_callout_fee: boolean;
  priority_scheduling: boolean;
  same_day_response: boolean;
  annual_roof_inspections_included: number;
  annual_plumbing_checks_included: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// Point-in-time copy of the plan's benefit values at signup, stored on
// client_memberships.benefits_snapshot - see that column's own comment on
// why a later plan change shouldn't retroactively alter an existing
// member's terms mid-period.
export interface MembershipBenefitsSnapshot {
  discount_percent: number;
  waive_callout_fee: boolean;
  priority_scheduling: boolean;
  same_day_response: boolean;
  annual_roof_inspections_included: number;
  annual_plumbing_checks_included: number;
}

export interface ClientMembership {
  id: string;
  tenant_id: string;
  client_id: string;
  membership_plan_id: string;
  status: MembershipStatus;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  price_paid_cents: number;
  benefits_snapshot: MembershipBenefitsSnapshot;
  started_at: string;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

// The unique (client_membership_id, benefit_type, period_start) constraint
// is what actually prevents a client using the same included benefit
// twice in one billing year - see the migration's own comment.
export interface MembershipBenefitUsage {
  id: string;
  tenant_id: string;
  client_membership_id: string;
  benefit_type: MembershipBenefitType;
  job_card_id: string | null;
  period_start: string;
  period_end: string;
  used_at: string;
  created_by: string | null;
}

// ---------------------------------------------------------------------------
// Cost of Ops module - modelled on the "Cost of Operations Calculator"
// spreadsheet. Every number here is a raw input; the actual COO/labour-cost/
// profitability math is computed live in cost-of-ops.ts, never stored.
// ---------------------------------------------------------------------------

export type CostOfOpsRoleType = "owner" | "field_staff" | "apprentice" | "admin" | "subcontractor";
export type CostOfOpsPayType = "salary" | "hourly";

export interface CostOfOpsSettings {
  id: string;
  tenant_id: string;
  ordinary_hours_per_week: number;
  weekend_days_per_year: number;
  public_holidays_per_year: number;
  annual_leave_days: number;
  sick_days: number;
  rain_shutdown_days: number;
  estimated_efficiency_rate: number;
  target_labour_profit_margin: number;
  // "Actual Charge Rate (ex GST)" on the Profitability tab.
  actual_charge_rate_cents: number;
  materials_avg_monthly_spend_cents: number;
  materials_avg_markup: number;
  contractors_weekly_spend_cents: number;
  contractors_weekly_hours: number;
  vehicles_owned: number;
  vehicle_holding_cost_cents: number;
  buffer_percent: number;
  created_at: string;
  updated_at: string;
}

export interface OperatingExpense {
  id: string;
  tenant_id: string;
  account_name: string;
  monthly_amount_cents: number;
  budget_amount_cents: number | null;
  is_default_category: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface LabourCostEntry {
  id: string;
  tenant_id: string;
  role_type: CostOfOpsRoleType;
  // Link to a real Munus user where one exists; name is used instead for
  // entries without a linked profile (e.g. subcontractors).
  profile_id: string | null;
  name: string | null;
  pay_type: CostOfOpsPayType;
  annual_salary_cents: number | null;
  superannuation_cents: number | null;
  hourly_rate_cents: number | null;
  superannuation_rate: number | null;
  allowance_cents: number | null;
  billable_hours_per_week: number;
  non_billable_hours_per_week: number;
  apprentice_utilisation: number | null;
  subcontractor_charge_out_rate_cents: number | null;
  subcontractor_travel_allow_cents: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Knowledge base - mirrors the knowledge_base migration. See knowledge.ts
// for KnowledgeBlock (content_blocks' element shape).
// ---------------------------------------------------------------------------

export interface KnowledgeCategory {
  id: string;
  tenant_id: string;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeArticle {
  id: string;
  tenant_id: string;
  category_id: string | null;
  title: string;
  content_blocks: KnowledgeBlock[];
  is_published: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Inbox - mirrors the inbox migration. See inbox.ts for
// InboxJobSuggestion (parsed_job_suggestion's shape).
// ---------------------------------------------------------------------------

export type InboxMessageStatus = "unprocessed" | "needs_review" | "attached" | "dismissed";

export interface InboxMessage {
  id: string;
  tenant_id: string;
  from_email: string;
  from_name: string | null;
  subject: string | null;
  body_text: string | null;
  body_html: string | null;
  received_at: string;
  status: InboxMessageStatus;
  linked_job_id: string | null;
  parsed_job_suggestion: InboxJobSuggestion | null;
  parsed_at: string | null;
  created_at: string;
}

export interface InboxAttachment {
  id: string;
  tenant_id: string;
  message_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Channels - mirrors the channels migration. See channels.ts for
// ChannelTypeOrEmail (the UI-only widened type that also covers Email) and
// the toE164 phone helper.
// ---------------------------------------------------------------------------

export type ChannelType = "sms" | "whatsapp" | "messenger" | "instagram" | "missed_call";
export type ChannelConnectionStatus = "not_connected" | "connected";
export type ChannelMessageDirection = "inbound" | "outbound";
// "queued"/"sending" were added alongside "read"/"undelivered" by the
// channel_message_delivery_status migration - twilio-status-callback is
// what actually writes anything past the initial "sent"/"received" an
// outbound/inbound send already wrote.
export type ChannelMessageStatus = "queued" | "sending" | "sent" | "delivered" | "read" | "undelivered" | "failed" | "received";

export interface ChannelConnection {
  id: string;
  tenant_id: string;
  channel_type: ChannelType;
  status: ChannelConnectionStatus;
  config: Record<string, unknown>;
  connected_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelMediaItem {
  storage_path: string;
  file_name: string;
  mime_type: string | null;
}

export interface ChannelConversation {
  id: string;
  tenant_id: string;
  channel_type: ChannelType;
  // A phone number (E.164) for sms/whatsapp, a Page-Scoped ID for
  // messenger, an Instagram-Scoped ID for instagram - whatever that
  // channel's stable per-contact handle is.
  external_contact: string;
  contact_name: string | null;
  client_id: string | null;
  last_message_at: string;
  last_message_preview: string | null;
  unread_count: number;
  created_at: string;
}

// Inbound WhatsApp location message - see the channel_message_location
// migration for why this is its own column/type rather than folded into
// `media`, and why there's no equivalent for contact cards.
export interface ChannelLocation {
  latitude: number;
  longitude: number;
  address: string | null;
  label: string | null;
}

export interface ChannelMessage {
  id: string;
  conversation_id: string;
  tenant_id: string;
  direction: ChannelMessageDirection;
  body: string | null;
  media: ChannelMediaItem[];
  location: ChannelLocation | null;
  external_message_id: string | null;
  status: ChannelMessageStatus;
  sent_by: string | null;
  created_at: string;
  // The job this message was last attached to (attach_messages_to_jobs
  // migration). Set only by the attach_message_to_job function.
  linked_job_id: string | null;
}

// Reusable quick-compose text for Channels' SMS/WhatsApp sends -
// deliberately separate from CommunicationTemplate (the trigger_key-driven
// automated engine, whose SMS branch was removed after real Twilio
// reliability problems - see docs/SETUP.md's "SMS removed" section). This
// is plain admin-authored CRUD with no trigger/schedule machinery, meant
// for an admin manually composing a one-off message. body supports the
// same {token} placeholders as CommunicationTemplate (see placeholders.ts's
// renderTemplate).
export interface ChannelMessageTemplate {
  id: string;
  tenant_id: string;
  name: string;
  body: string;
  // At most one row per tenant - enforced by a partial unique index on
  // (tenant_id) where is_quote_default. The Quote detail screen's "Send
  // Quote via SMS" uses this row's body as its default (falling back to a
  // hardcoded string in code if no tenant has set one yet) instead of a
  // JS-only constant, so it's actually editable the same way the email
  // flow's quote_sent communication_templates row already is.
  is_quote_default: boolean;
  // Same idea, for the Invoice detail screen's "Send Invoice via SMS" - see
  // the channel_message_templates_invoice_default migration.
  is_invoice_default: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// WhatsApp approved message template ("Content Template" in Twilio's own
// terms) - see the whatsapp_templates migration's own comment for why this
// is a separate concept from ChannelMessageTemplate above: content_sid is
// a Meta-approved template Twilio sends by SID, required for messaging a
// contact outside the 24-hour session window (cold outreach, broadcasts),
// not a free-text body this app can render and send itself.
export interface WhatsappTemplate {
  id: string;
  tenant_id: string;
  name: string;
  content_sid: string;
  body_preview: string;
  // One label per positional {{n}} variable in the approved copy, in order.
  variable_labels: string[];
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Notes module - mirrors the notes_module migration. Deliberately separate
// from the Knowledge base module above (admin-authored published articles,
// no linking, no offline sync) - this is the general-purpose, bidirectionally-
// linked, offline-capable (mobile only - see notes_module migration's own
// comment) "second brain" notes system. See notes.ts for the wikilink/tag
// parsing helpers and placeholder-token substitution used by both apps.
// ---------------------------------------------------------------------------

export type NoteAccessLevel = "tenant" | "admin_only";
export type NotePropertyValueType = "text" | "number" | "checkbox" | "date" | "list";
export type NoteRevisionReason = "edit" | "conflict_lost";

export interface NoteNotebook {
  id: string;
  tenant_id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  visibility: NoteAccessLevel;
  edit_access: NoteAccessLevel;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Note {
  id: string;
  tenant_id: string;
  notebook_id: string | null;
  title: string;
  body: string;
  daily_note_date: string | null;
  visibility: NoteAccessLevel;
  edit_access: NoteAccessLevel;
  // Conflict-detection counter - every update must submit the revision it
  // last read (see notes_handle_revision() in the notes_module migration).
  revision: number;
  is_deleted: boolean;
  deleted_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface NoteRevision {
  id: string;
  tenant_id: string;
  note_id: string;
  title: string;
  body: string;
  revision: number;
  edited_by: string | null;
  edited_at: string;
  reason: NoteRevisionReason;
}

export interface NoteLink {
  id: string;
  tenant_id: string;
  source_note_id: string;
  target_note_id: string | null;
  target_title: string;
  created_at: string;
}

export interface NoteTag {
  id: string;
  tenant_id: string;
  name: string;
  created_at: string;
}

export interface NoteTagAssignment {
  note_id: string;
  tag_id: string;
}

export interface NoteProperty {
  id: string;
  tenant_id: string;
  note_id: string;
  key: string;
  value_type: NotePropertyValueType;
  value_text: string | null;
  value_number: number | null;
  value_checkbox: boolean | null;
  value_date: string | null;
  value_list: string[] | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface NoteTemplate {
  id: string;
  tenant_id: string;
  name: string;
  body: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface NoteAttachment {
  id: string;
  tenant_id: string;
  note_id: string;
  storage_path: string;
  filename: string;
  content_type: string | null;
  size_bytes: number | null;
  created_by: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Notifications - see the notifications migration's own comment for why
// this is a general-purpose primitive (not Channels-specific) and why it's
// Supabase-direct/polled rather than PowerSync-synced.
// ---------------------------------------------------------------------------

// New recurring visits waiting to be booked (recurring_jobs migration).
export interface RecurringJobsNotificationData {
  job_card_id: string;
  count: number;
}

export type NotificationType = "channel_message" | "inbox_message" | "quote_accepted" | "quote_viewed" | "invoice_accepted" | "lead_signup" | "recurring_jobs" | "gbp_draft" | "blog_draft" | "compliance_expiry" | "supplier_bill" | "quote_call_reminder";

// Per-type `data` shape - a union keyed by `type` so the app can route a
// tap without a runtime shape-guess. Add a member here alongside each new
// NotificationType as the rest of the roadmap (task_due, job_booking_
// reminder, stale_job) gets built.
export interface ChannelMessageNotificationData {
  conversation_id: string;
}

export interface InboxMessageNotificationData {
  message_id: string;
}

export interface QuoteAcceptedNotificationData {
  quote_id: string;
}

// A website checklist sign-up (checklist-signup function) - opens the lead.
export interface LeadSignupNotificationData {
  job_card_id: string;
}

export interface InvoiceAcceptedNotificationData {
  invoice_id: string;
}

// A new Google Business Profile post draft is waiting for review (gbp-draft).
export interface GbpDraftNotificationData {
  post_id: string;
}

interface NotificationBase {
  id: string;
  tenant_id: string;
  profile_id: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export type Notification =
  | (NotificationBase & { type: "channel_message"; data: ChannelMessageNotificationData })
  | (NotificationBase & { type: "inbox_message"; data: InboxMessageNotificationData })
  | (NotificationBase & { type: "quote_accepted"; data: QuoteAcceptedNotificationData })
  // The client opened their quote link (first time, or back after a day).
  | (NotificationBase & { type: "quote_viewed"; data: QuoteAcceptedNotificationData })
  | (NotificationBase & { type: "invoice_accepted"; data: InvoiceAcceptedNotificationData })
  | (NotificationBase & { type: "lead_signup"; data: LeadSignupNotificationData })
  | (NotificationBase & { type: "recurring_jobs"; data: RecurringJobsNotificationData })
  | (NotificationBase & { type: "gbp_draft"; data: GbpDraftNotificationData })
  // A new website blog post draft is waiting for review (blog-draft).
  | (NotificationBase & { type: "blog_draft"; data: GbpDraftNotificationData })
  // A compliance document is 60/30/7 days from expiry, or has expired.
  | (NotificationBase & { type: "compliance_expiry"; data: ComplianceExpiryNotificationData })
  // A supplier bill came in from the phone or by email (supplier-bill-read).
  | (NotificationBase & { type: "supplier_bill"; data: { bill_id: string } })
  // A quote over $3,000 with no answer yet: phone them (process-follow-ups).
  | (NotificationBase & { type: "quote_call_reminder"; data: { job_card_id?: string } });

export interface ComplianceExpiryNotificationData {
  document_id: string;
  category: "company" | "staff" | "vehicle" | "equipment";
}

export interface PushToken {
  id: string;
  tenant_id: string;
  profile_id: string;
  token: string;
  platform: "ios" | "android";
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Timesheets (see the timesheets migration)
// ---------------------------------------------------------------------------

export type TimesheetActivityType = "job" | "travel" | "break" | "admin";

export const TIMESHEET_ACTIVITY_TYPES: TimesheetActivityType[] = ["job", "travel", "break", "admin"];

export const TIMESHEET_ACTIVITY_LABELS: Record<TimesheetActivityType, string> = {
  job: "Job",
  travel: "Travel",
  break: "Break",
  admin: "Admin / yard",
};

// timer: the phone's buttons. desktop: the desktop app's buttons (no
// location). manual: typed in afterwards.
export type TimesheetSource = "timer" | "desktop" | "manual";

interface TimesheetEntryBase {
  id: string;
  tenant_id: string;
  profile_id: string;
  started_at: string;
  // Null while the timer is still running.
  ended_at: string | null;
  start_latitude: number | null;
  start_longitude: number | null;
  start_accuracy_m: number | null;
  end_latitude: number | null;
  end_longitude: number | null;
  end_accuracy_m: number | null;
  source: TimesheetSource;
  note: string | null;
  // Stamped by the database when a recorded time is changed afterwards.
  edited_at: string | null;
  edited_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TimesheetShift extends TimesheetEntryBase {}

export interface TimesheetActivity extends TimesheetEntryBase {
  activity_type: TimesheetActivityType;
  job_card_id: string | null;
}

export interface TimesheetWeekApproval {
  id: string;
  tenant_id: string;
  profile_id: string;
  // The Monday the approved week starts on.
  week_start: string;
  approved_by: string | null;
  approved_at: string;
}
