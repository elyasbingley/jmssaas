// Compliance (see COMPLIANCE.md and the compliance migration): the
// company's insurances and licences, staff tickets, and vehicle and
// equipment due dates. Shared by the desktop page, the phone screens and
// the Dispatch warning.

export type ComplianceCategory = "company" | "staff" | "vehicle" | "equipment";

export interface ComplianceDocument {
  id: string;
  tenant_id: string;
  category: ComplianceCategory;
  profile_id: string | null;
  subject: string | null;
  doc_type: string;
  title: string;
  reference_number: string | null;
  issuer: string | null;
  cover_amount: string | null;
  issue_date: string | null;
  expiry_date: string | null;
  notes: string | null;
  last_alert_stage: number | null;
  archived_at: string | null;
  replaced_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ComplianceFile {
  id: string;
  tenant_id: string;
  document_id: string;
  category: ComplianceCategory;
  profile_id: string | null;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface ComplianceShare {
  id: string;
  tenant_id: string;
  document_ids: string[];
  document_titles: string[];
  recipient_name: string | null;
  recipient_email: string;
  client_id: string | null;
  message: string | null;
  status: "sent" | "failed";
  error: string | null;
  sent_by: string | null;
  sent_at: string;
}

export const COMPLIANCE_CATEGORIES: { key: ComplianceCategory; label: string; subjectLabel?: string }[] = [
  { key: "company", label: "Company" },
  { key: "staff", label: "Staff" },
  { key: "vehicle", label: "Vehicles", subjectLabel: "Vehicle" },
  { key: "equipment", label: "Equipment", subjectLabel: "Equipment" },
];

/** Preset document types per category; "other" is always allowed. */
export const COMPLIANCE_DOC_TYPES: Record<ComplianceCategory, { key: string; label: string }[]> = {
  company: [
    { key: "public_liability", label: "Public liability insurance" },
    { key: "workers_comp", label: "Workers compensation" },
    { key: "professional_indemnity", label: "Professional indemnity insurance" },
    { key: "contract_works", label: "Contract works insurance" },
    { key: "tools_insurance", label: "Tools and equipment insurance" },
    { key: "vehicle_fleet_insurance", label: "Commercial vehicle insurance" },
    { key: "contractor_licence", label: "Contractor licence" },
    { key: "business_registration", label: "ABN / business name registration" },
    { key: "whs_policy", label: "WHS policy / safety system" },
    { key: "other", label: "Other" },
  ],
  staff: [
    { key: "trade_licence", label: "Trade licence (plumbing, gasfitting, roofing...)" },
    { key: "white_card", label: "White Card (construction induction)" },
    { key: "working_at_heights", label: "Working at heights" },
    { key: "first_aid", label: "First aid / CPR" },
    { key: "asbestos_awareness", label: "Asbestos awareness / removal" },
    { key: "confined_space", label: "Confined space" },
    { key: "ewp", label: "EWP / scissor lift" },
    { key: "backflow", label: "Backflow prevention accreditation" },
    { key: "drivers_licence", label: "Driver's licence" },
    { key: "wwcc", label: "Working with Children Check" },
    { key: "police_check", label: "Police check" },
    { key: "other", label: "Other" },
  ],
  vehicle: [
    { key: "registration", label: "Registration" },
    { key: "ctp", label: "CTP (green slip)" },
    { key: "vehicle_insurance", label: "Insurance" },
    { key: "safety_inspection", label: "Safety inspection (pink slip)" },
    { key: "vehicle_service", label: "Service due" },
    { key: "other", label: "Other" },
  ],
  equipment: [
    { key: "test_and_tag", label: "Test and tag" },
    { key: "harness_inspection", label: "Harness / height safety inspection" },
    { key: "ladder_inspection", label: "Ladder inspection" },
    { key: "gas_detector_calibration", label: "Gas detector calibration" },
    { key: "fire_extinguisher", label: "Fire extinguisher service" },
    { key: "calibration", label: "Calibration" },
    { key: "equipment_service", label: "Service due" },
    { key: "other", label: "Other" },
  ],
};

export function complianceDocTypeLabel(category: ComplianceCategory, docType: string): string {
  return COMPLIANCE_DOC_TYPES[category]?.find((t) => t.key === docType)?.label ?? "Other";
}

export type ComplianceStatus = "expired" | "due_soon" | "due" | "current" | "no_expiry";

/** Whole days from `today` to `expiry` (negative once it's passed). */
export function complianceDaysLeft(expiry: string, today: string): number {
  const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const b = Date.UTC(+expiry.slice(0, 4), +expiry.slice(5, 7) - 1, +expiry.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/**
 * Where a document stands, using the same stages as the alerts: expired
 * (after its expiry date), due_soon (7 days or less), due (60 days or less),
 * current, or no_expiry.
 */
export function complianceStatus(expiry: string | null, today: string): { status: ComplianceStatus; daysLeft: number | null } {
  if (!expiry) return { status: "no_expiry", daysLeft: null };
  const daysLeft = complianceDaysLeft(expiry, today);
  if (daysLeft < 0) return { status: "expired", daysLeft };
  if (daysLeft <= 7) return { status: "due_soon", daysLeft };
  if (daysLeft <= 60) return { status: "due", daysLeft };
  return { status: "current", daysLeft };
}

/** "Expired 3 days ago", "Expires today", "Expires in 12 days", "No expiry". */
export function complianceStatusText(expiry: string | null, today: string): string {
  const { daysLeft } = complianceStatus(expiry, today);
  if (daysLeft === null) return "No expiry";
  if (daysLeft < -1) return `Expired ${-daysLeft} days ago`;
  if (daysLeft === -1) return "Expired yesterday";
  if (daysLeft === 0) return "Expires today";
  if (daysLeft === 1) return "Expires tomorrow";
  return `Expires in ${daysLeft} days`;
}

/** Today's date (YYYY-MM-DD) in Sydney, which is what the alerts use. */
export function complianceToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(now);
}

/**
 * Each person's staff documents that have expired, for the Dispatch
 * warning: profile id -> titles. Archived (renewed) documents are ignored.
 */
export function expiredStaffTickets(docs: Pick<ComplianceDocument, "category" | "profile_id" | "title" | "expiry_date" | "archived_at">[], today: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const d of docs) {
    if (d.category !== "staff" || !d.profile_id || d.archived_at || !d.expiry_date) continue;
    if (complianceDaysLeft(d.expiry_date, today) >= 0) continue;
    out.set(d.profile_id, [...(out.get(d.profile_id) ?? []), d.title]);
  }
  return out;
}

/** Sort for lists: expired first, then soonest expiry, then no expiry, then title. */
export function compareCompliance(a: Pick<ComplianceDocument, "expiry_date" | "title">, b: Pick<ComplianceDocument, "expiry_date" | "title">): number {
  if (a.expiry_date && b.expiry_date && a.expiry_date !== b.expiry_date) return a.expiry_date < b.expiry_date ? -1 : 1;
  if (!!a.expiry_date !== !!b.expiry_date) return a.expiry_date ? -1 : 1;
  return a.title.localeCompare(b.title);
}
