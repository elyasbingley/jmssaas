// Job profit export (desktop Jobs > Export profit report): which jobs made
// or lost money, and whether labour was charged right, from the invoices,
// every part of their line items, timesheets and supplier bills. Pure, so
// the figures are unit tested; the page fetches the rows and writes the
// spreadsheet.
//
// For each job:
// - Charged: its invoices (not void), ex GST, after membership discounts,
//   split into labour / materials / subcontractors / other the same way the
//   quote profit board does (lineProfitParts). A job with no invoice yet
//   can be included from its accepted quote instead ("Quoted").
// - Labour cost: hours actually worked from timesheets, at each person's
//   own cost per hour (Cost of Ops labour roster). With no timesheet hours
//   it falls back to the hours charged at the average labour cost, and
//   says so.
// - Materials cost: approved supplier bills on the job (actual spend);
//   without any, the line items' own material costs (estimate).
// - Subcontractor cost: from the line items.
// - Profit and margin: charged minus those costs. This is before overheads;
//   the break-even rate (Cost of Ops, wages plus overheads per billable
//   hour) is what labour charged per hour worked is compared against.

import { toDayKey } from "./analytics";
import { lineProfitParts, type ProfitLine, type ProfitPart } from "./job-profit";
import type { TimesheetActivity } from "./types";

export type JobExportPeriod =
  | { kind: "all" }
  | { kind: "last"; count: number }
  | { kind: "created"; from: string; to: string }
  | { kind: "invoiced"; from: string; to: string };

export interface JobExportFilters {
  period: JobExportPeriod;
  // Lifecycle stage ids to include; empty = every stage.
  stageIds: string[];
  // Include jobs not invoiced yet, priced from their accepted quote.
  includeQuoted: boolean;
}

export interface ExportJob {
  id: string;
  number: string | null;
  title: string;
  client_name: string;
  stage_id: string | null;
  stage_name: string;
  created_at: string;
  completed_at: string | null;
}

export interface ExportDoc {
  id: string;
  job_card_id: string;
  number: string;
  status: string;
  issue_date: string | null;
  total_cents: number;
  gst_cents: number;
  membership_discount_cents: number;
  amount_paid_cents?: number;
}

// A quote or invoice line, with its crew and materials attached.
export type ExportLine = ProfitLine & { doc_id: string; description: string; unit?: string | null; sort_order?: number | null };

export interface JobExportInput {
  jobs: ExportJob[];
  invoices: ExportDoc[];
  invoiceLines: ExportLine[];
  // Accepted quotes not yet invoiced (only used with includeQuoted).
  quotes: ExportDoc[];
  quoteLines: ExportLine[];
  timesheetActivities: Pick<TimesheetActivity, "profile_id" | "job_card_id" | "activity_type" | "started_at" | "ended_at">[];
  peopleNames: Map<string, string>;
  // Each person's labour cost per hour (Cost of Ops roster).
  costPerHourCentsByProfile: Map<string, number>;
  // Average labour cost per hour, for anyone not on the roster and for
  // jobs with no timesheet hours.
  averageLabourCostPerHourCents: number;
  // Wages plus overheads per billable hour (Cost of Ops); 0 if not set up.
  breakEvenPerHourCents: number;
  // Approved supplier bill lines, ex GST.
  billLines: { job_card_id: string; line_total_cents: number }[];
  targetMarginPercent: number;
  now: string;
}

export interface JobExportRow {
  job: ExportJob;
  basis: "Invoiced" | "Quoted";
  docNumbers: string;
  docStatuses: string;
  lastIssueDate: string | null;
  chargedIncGstCents: number;
  gstCents: number;
  paidCents: number;
  // Ex GST, after discounts.
  chargedCents: number;
  labour: ProfitPart;
  materials: ProfitPart;
  subcontractors: ProfitPart;
  other: ProfitPart;
  discountCents: number;
  hoursCharged: number;
  hoursWorked: number;
  hasTimesheets: boolean;
  materialsFromBills: boolean;
  labourCostCents: number;
  materialsCostCents: number;
  subcontractorCostCents: number;
  totalCostCents: number;
  profitCents: number;
  marginPercent: number;
  labourProfitCents: number;
  // Labour charged / hours worked (or hours charged without timesheets).
  labourChargedPerHourWorkedCents: number;
  // Extra hours worked over what was charged, valued at the rate charged.
  underchargedLabourCents: number;
  status: "Lost money" | "Below target" | "On target" | "Missing costs" | "No charge";
  notes: string[];
}

export interface JobExportLineRow {
  job: ExportJob;
  docNumber: string;
  basis: "Invoiced" | "Quoted";
  line: ExportLine;
  lineTotalCents: number;
  hours: number;
  labour: ProfitPart;
  materials: ProfitPart;
  subcontractors: ProfitPart;
  other: ProfitPart;
  plannedProfitCents: number;
  plannedMarginPercent: number;
}

export interface JobExportLabourRow {
  job: ExportJob;
  personName: string;
  hours: number;
  costPerHourCents: number;
  costCents: number;
}

export interface JobExportTotals {
  jobs: number;
  chargedCents: number;
  totalCostCents: number;
  profitCents: number;
  marginPercent: number;
  labourChargedCents: number;
  labourCostCents: number;
  hoursCharged: number;
  hoursWorked: number;
  lostMoney: number;
  belowTarget: number;
  noTimesheets: number;
  missingCosts: number;
}

export interface JobExport {
  rows: JobExportRow[];
  lines: JobExportLineRow[];
  labour: JobExportLabourRow[];
  totals: JobExportTotals;
}

const pct = (part: number, whole: number) => (whole !== 0 ? (part / whole) * 100 : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;
const emptyPart = (): ProfitPart => ({ costCents: 0, chargedCents: 0 });
const addPart = (a: ProfitPart, b: ProfitPart) => {
  a.costCents += b.costCents;
  a.chargedCents += b.chargedCents;
};
// The local day a date or timestamp falls on.
const day = (iso: string | null) => (iso ? toDayKey(iso) : "");
const money = (cents: number) => `$${(Math.abs(cents) / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function groupBy<T>(rows: T[], key: (row: T) => string | null | undefined): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (!k) continue;
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

// Which jobs the filters pick, newest first.
export function selectJobs(input: Pick<JobExportInput, "jobs" | "invoices" | "quotes">, filters: JobExportFilters): ExportJob[] {
  const invoicesByJob = groupBy(
    input.invoices.filter((i) => i.status !== "void"),
    (i) => i.job_card_id
  );
  const quotedJobs = new Set(input.quotes.map((q) => q.job_card_id));
  const stages = new Set(filters.stageIds);
  let jobs = input.jobs.filter((job) => {
    if (stages.size && !(job.stage_id && stages.has(job.stage_id))) return false;
    const invoiced = invoicesByJob.has(job.id);
    if (!invoiced && !(filters.includeQuoted && quotedJobs.has(job.id))) return false;
    const p = filters.period;
    if (p.kind === "created") {
      const d = day(job.created_at);
      return d >= p.from && d <= p.to;
    }
    if (p.kind === "invoiced") {
      return (invoicesByJob.get(job.id) ?? []).some((i) => {
        const d = day(i.issue_date);
        return d !== "" && d >= p.from && d <= p.to;
      });
    }
    return true;
  });
  jobs = jobs.sort((a, b) => b.created_at.localeCompare(a.created_at) || (b.number ?? "").localeCompare(a.number ?? ""));
  if (filters.period.kind === "last") jobs = jobs.slice(0, Math.max(0, Math.floor(filters.period.count)));
  return jobs;
}

export function buildJobExport(input: JobExportInput, filters: JobExportFilters): JobExport {
  const jobs = selectJobs(input, filters);
  const invoicesByJob = groupBy(
    input.invoices.filter((i) => i.status !== "void"),
    (i) => i.job_card_id
  );
  const quotesByJob = groupBy(input.quotes, (q) => q.job_card_id);
  const invoiceLinesByDoc = groupBy(input.invoiceLines, (l) => l.doc_id);
  const quoteLinesByDoc = groupBy(input.quoteLines, (l) => l.doc_id);
  const billsByJob = new Map<string, number>();
  for (const b of input.billLines) billsByJob.set(b.job_card_id, (billsByJob.get(b.job_card_id) ?? 0) + Number(b.line_total_cents));

  // Timesheet minutes per job and person.
  const minutesByJobPerson = new Map<string, Map<string, number>>();
  const nowMs = new Date(input.now).getTime();
  for (const a of input.timesheetActivities) {
    if (a.activity_type !== "job" || !a.job_card_id) continue;
    const minutes = Math.max(0, ((a.ended_at ? new Date(a.ended_at).getTime() : nowMs) - new Date(a.started_at).getTime()) / 60000);
    let people = minutesByJobPerson.get(a.job_card_id);
    if (!people) minutesByJobPerson.set(a.job_card_id, (people = new Map()));
    people.set(a.profile_id, (people.get(a.profile_id) ?? 0) + minutes);
  }

  const rows: JobExportRow[] = [];
  const lines: JobExportLineRow[] = [];
  const labourRows: JobExportLabourRow[] = [];

  for (const job of jobs) {
    const invoices = (invoicesByJob.get(job.id) ?? []).sort((a, b) => (a.issue_date ?? "").localeCompare(b.issue_date ?? ""));
    const basis: "Invoiced" | "Quoted" = invoices.length ? "Invoiced" : "Quoted";
    const docs = invoices.length ? invoices : quotesByJob.get(job.id) ?? [];
    const linesByDoc = invoices.length ? invoiceLinesByDoc : quoteLinesByDoc;

    const labour = emptyPart();
    const materials = emptyPart();
    const subcontractors = emptyPart();
    const other = emptyPart();
    let hoursCharged = 0;
    let discountCents = 0;
    let estimatedLabourCost = 0;

    for (const doc of docs) {
      let anyGst = false;
      let waived = 0;
      const docLines = (linesByDoc.get(doc.id) ?? []).slice().sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      for (const line of docLines) {
        if (line.is_optional && !line.is_included) continue;
        const parts = lineProfitParts(line, input.averageLabourCostPerHourCents);
        if (line.gst_applicable) anyGst = true;
        waived += parts.waivedCents;
        hoursCharged += parts.hours;
        estimatedLabourCost += parts.labour.costCents;
        addPart(labour, parts.labour);
        addPart(materials, parts.materials);
        addPart(subcontractors, parts.subcontractors);
        addPart(other, parts.other);
        const lineTotalCents = parts.lineChargedCents - parts.waivedCents;
        const plannedCost = parts.labour.costCents + parts.materials.costCents + parts.subcontractors.costCents;
        lines.push({
          job,
          docNumber: doc.number,
          basis,
          line,
          lineTotalCents,
          hours: round2(parts.hours),
          labour: parts.labour,
          materials: parts.materials,
          subcontractors: parts.subcontractors,
          other: parts.other,
          plannedProfitCents: lineTotalCents - plannedCost,
          plannedMarginPercent: pct(lineTotalCents - plannedCost, lineTotalCents),
        });
      }
      const docDiscount = Number(doc.membership_discount_cents) || 0;
      discountCents += waived + (anyGst ? Math.round(docDiscount / 1.1) : docDiscount);
    }

    const chargedCents = labour.chargedCents + materials.chargedCents + subcontractors.chargedCents + other.chargedCents - discountCents;

    // Labour actually worked.
    const people = minutesByJobPerson.get(job.id);
    let workedMinutes = 0;
    let timesheetCost = 0;
    for (const [profileId, minutes] of people ?? []) {
      const rate = input.costPerHourCentsByProfile.get(profileId) ?? input.averageLabourCostPerHourCents;
      const cost = Math.round((minutes / 60) * rate);
      workedMinutes += minutes;
      timesheetCost += cost;
      labourRows.push({ job, personName: input.peopleNames.get(profileId) ?? "Unknown", hours: round2(minutes / 60), costPerHourCents: Math.round(rate), costCents: cost });
    }
    const hasTimesheets = workedMinutes > 0;
    const hoursWorked = round2(workedMinutes / 60);
    const labourCostCents = hasTimesheets ? timesheetCost : estimatedLabourCost;

    const billed = billsByJob.get(job.id);
    const materialsFromBills = billed !== undefined;
    const materialsCostCents = materialsFromBills ? billed : materials.costCents;
    const subcontractorCostCents = subcontractors.costCents;
    const totalCostCents = labourCostCents + materialsCostCents + subcontractorCostCents;
    const profitCents = chargedCents - totalCostCents;
    const marginPercent = pct(profitCents, chargedCents);

    hoursCharged = round2(hoursCharged);
    const hoursForRate = hasTimesheets ? hoursWorked : hoursCharged;
    const labourChargedPerHourWorkedCents = hoursForRate > 0 ? Math.round(labour.chargedCents / hoursForRate) : 0;
    const chargedRatePerHour = hoursCharged > 0 ? labour.chargedCents / hoursCharged : 0;
    const extraHours = hasTimesheets ? hoursWorked - hoursCharged : 0;
    const underchargedLabourCents = extraHours > 0 && chargedRatePerHour > 0 ? Math.round(extraHours * chargedRatePerHour) : 0;

    const notes: string[] = [];
    if (hasTimesheets && hoursCharged > 0 && extraHours > Math.max(0.5, hoursCharged * 0.1)) {
      notes.push(`Worked ${round2(extraHours)} h more than charged (about ${money(underchargedLabourCents)} of labour not charged)`);
    } else if (hasTimesheets && hoursCharged === 0 && hoursWorked > 0) {
      notes.push(`${hoursWorked} h worked but no labour hours on the ${basis === "Invoiced" ? "invoice" : "quote"}`);
    } else if (hasTimesheets && hoursCharged > 0 && -extraHours > Math.max(0.5, hoursCharged * 0.1)) {
      notes.push(`Finished ${round2(-extraHours)} h quicker than charged`);
    }
    if (input.breakEvenPerHourCents > 0 && labourChargedPerHourWorkedCents > 0 && labourChargedPerHourWorkedCents < input.breakEvenPerHourCents) {
      notes.push(`Labour came to ${money(labourChargedPerHourWorkedCents)}/h worked, under your break-even ${money(input.breakEvenPerHourCents)}/h`);
    }
    if (other.chargedCents >= 100) notes.push(`${money(other.chargedCents)} of the price has no cost breakdown on the line items (a typed-in price), so its costs aren't counted`);
    if (!hasTimesheets) notes.push("No timesheet hours: labour cost is estimated from hours charged");
    if (!materialsFromBills && materials.costCents > 0) notes.push("No supplier bills: materials cost is the estimate on the line items");
    if (basis === "Quoted") notes.push("Not invoiced yet: figures are from the accepted quote");

    const status: JobExportRow["status"] =
      chargedCents <= 0 && totalCostCents <= 0
        ? "No charge"
        : profitCents < 0
          ? "Lost money"
          : totalCostCents <= 0
            ? "Missing costs"
            : marginPercent < input.targetMarginPercent
              ? "Below target"
              : "On target";

    rows.push({
      job,
      basis,
      docNumbers: docs.map((d) => d.number).join(", "),
      docStatuses: [...new Set(docs.map((d) => d.status))].join(", "),
      lastIssueDate: docs.reduce<string | null>((latest, d) => (d.issue_date && (!latest || d.issue_date > latest) ? d.issue_date : latest), null),
      chargedIncGstCents: docs.reduce((s, d) => s + Number(d.total_cents), 0),
      gstCents: docs.reduce((s, d) => s + Number(d.gst_cents), 0),
      paidCents: docs.reduce((s, d) => s + Number(d.amount_paid_cents ?? 0), 0),
      chargedCents,
      labour,
      materials,
      subcontractors,
      other,
      discountCents,
      hoursCharged,
      hoursWorked,
      hasTimesheets,
      materialsFromBills,
      labourCostCents,
      materialsCostCents,
      subcontractorCostCents,
      totalCostCents,
      profitCents,
      marginPercent,
      labourProfitCents: labour.chargedCents - labourCostCents,
      labourChargedPerHourWorkedCents,
      underchargedLabourCents,
      status,
      notes,
    });
  }

  const sum = (f: (r: JobExportRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  const chargedCents = sum((r) => r.chargedCents);
  const totalCostCents = sum((r) => r.totalCostCents);
  return {
    rows,
    lines,
    labour: labourRows,
    totals: {
      jobs: rows.length,
      chargedCents,
      totalCostCents,
      profitCents: chargedCents - totalCostCents,
      marginPercent: pct(chargedCents - totalCostCents, chargedCents),
      labourChargedCents: sum((r) => r.labour.chargedCents),
      labourCostCents: sum((r) => r.labourCostCents),
      hoursCharged: round2(sum((r) => r.hoursCharged)),
      hoursWorked: round2(sum((r) => r.hoursWorked)),
      lostMoney: rows.filter((r) => r.status === "Lost money").length,
      belowTarget: rows.filter((r) => r.status === "Below target").length,
      noTimesheets: rows.filter((r) => !r.hasTimesheets).length,
      missingCosts: rows.filter((r) => r.status === "Missing costs").length,
    },
  };
}
