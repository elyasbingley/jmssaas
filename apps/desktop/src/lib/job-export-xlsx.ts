import writeXlsxFile, { type Cell, type Row, type SheetData } from "write-excel-file/browser";
import type { JobExport, JobExportRow } from "@jmssaas/shared";

// The job profit export as an Excel workbook: Summary, Jobs (one row per
// job), Invoice lines (every line, broken into labour/materials/subbies)
// and Labour (timesheet hours per person per job). Money is written as
// real numbers in dollars so Excel can sum and sort them.

const MONEY = "$#,##0.00;[Red]-$#,##0.00";
const PCT = "0.0%";
const HOURS = "0.00";
const RED = "#C0392B";
const AMBER = "#B9770E";
const GREEN = "#1E8449";

const head = (text: string): Cell => ({ value: text, fontWeight: "bold", backgroundColor: "#E8EEF4", wrap: true, alignVertical: "top" });
const money = (cents: number): Cell => ({ value: Math.round(cents) / 100, type: Number, format: MONEY });
const pct = (percent: number): Cell => ({ value: Math.round(percent * 10) / 1000, type: Number, format: PCT });
const hours = (h: number): Cell => ({ value: h, type: Number, format: HOURS });
const text = (value: string | null | undefined): Cell => (value ? { value, type: String } : null);
// A plain date ("2026-11-15") stays as is; a timestamp becomes the local
// (Australian) day it falls on. Written as UTC midnight, which is how Excel
// reads dates, so the day never shifts.
const date = (iso: string | null | undefined): Cell => {
  if (!iso) return null;
  const key = iso.length <= 10 ? iso : new Date(iso).toLocaleDateString("en-CA");
  const [y, m, d] = key.split("-").map(Number);
  return { value: new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)), type: Date, format: "dd/mm/yyyy" };
};

const statusColour = (status: JobExportRow["status"]) =>
  status === "Lost money" ? RED : status === "Below target" || status === "Missing costs" ? AMBER : status === "On target" ? GREEN : undefined;

export interface JobExportMeta {
  companyName: string;
  filterDescription: string;
  targetMarginPercent: number;
  averageLabourCostPerHourCents: number;
  breakEvenPerHourCents: number;
  generatedAt: Date;
}

export async function downloadJobExportXlsx(data: JobExport, meta: JobExportMeta, fileName: string): Promise<void> {
  const t = data.totals;
  const summary: SheetData = [
    [{ value: `${meta.companyName} - job profit report`, fontWeight: "bold", fontSize: 14 }],
    [text(`Generated ${meta.generatedAt.toLocaleString("en-AU")}`)],
    [text(meta.filterDescription)],
    [],
    [head("Jobs"), { value: t.jobs, type: Number }],
    [head("Charged (ex GST)"), money(t.chargedCents)],
    [head("Cost"), money(t.totalCostCents)],
    [head("Profit"), money(t.profitCents)],
    [head("Margin"), pct(t.marginPercent)],
    [head("Target margin"), pct(meta.targetMarginPercent)],
    [head("Jobs that lost money"), { value: t.lostMoney, type: Number }],
    [head("Jobs below target margin"), { value: t.belowTarget, type: Number }],
    [head("Jobs with no costs on their lines"), { value: t.missingCosts, type: Number }],
    [],
    [head("Labour charged"), money(t.labourChargedCents)],
    [head("Labour cost"), money(t.labourCostCents)],
    [head("Hours charged"), hours(t.hoursCharged)],
    [head("Hours worked (timesheets)"), hours(t.hoursWorked)],
    [head("Jobs with no timesheet hours"), { value: t.noTimesheets, type: Number }],
    [head("Average labour cost per hour"), money(meta.averageLabourCostPerHourCents)],
    [head("Break-even per hour (wages + overheads)"), meta.breakEvenPerHourCents > 0 ? money(meta.breakEvenPerHourCents) : text("Set up Cost of Ops")],
    [],
    [{ value: "How it's worked out", fontWeight: "bold" }],
    [text("Charged: the job's invoices (not void), ex GST, after membership discounts. Jobs not invoiced yet use the accepted quote, if you included them.")],
    [text("Labour cost: hours on the job from timesheets, at each person's cost per hour from Cost of Ops. With no timesheet hours, the hours charged at the average labour cost.")],
    [text("Materials cost: approved supplier bills on the job. Without any, the material costs on the invoice lines (an estimate).")],
    [text("Subcontractor cost: from the invoice lines. Profit is before overheads; compare 'Labour charged per hour worked' with the break-even rate to see whether labour covers wages and overheads.")],
  ];

  const jobsHeader: Row = [
    "Job #", "Job", "Client", "Status", "Created", "Completed", "Based on", "Invoices / quote", "Invoice status", "Last invoice date",
    "Charged inc GST", "GST", "Paid", "Charged ex GST",
    "Labour charged", "Materials charged", "Subcontractors charged", "Other charges", "Discounts",
    "Hours charged", "Hours worked", "Hours over (+) / under (-)",
    "Labour cost", "Labour profit", "Labour charged per hour worked",
    "Materials cost", "Materials cost from", "Materials profit",
    "Subcontractor cost", "Total cost", "Profit", "Margin", "Result", "Labour not charged (est.)", "Notes",
  ].map(head);
  const jobsRows: Row[] = data.rows.map((r) => [
    text(r.job.number), text(r.job.title), text(r.job.client_name), text(r.job.stage_name), date(r.job.created_at), date(r.job.completed_at), text(r.basis), text(r.docNumbers), text(r.docStatuses), date(r.lastIssueDate),
    money(r.chargedIncGstCents), money(r.gstCents), money(r.paidCents), money(r.chargedCents),
    money(r.labour.chargedCents), money(r.materials.chargedCents), money(r.subcontractors.chargedCents), money(r.other.chargedCents), money(-r.discountCents),
    hours(r.hoursCharged), r.hasTimesheets ? hours(r.hoursWorked) : text("No timesheets"), r.hasTimesheets ? hours(Math.round((r.hoursWorked - r.hoursCharged) * 100) / 100) : null,
    money(r.labourCostCents), money(r.labourProfitCents), r.labourChargedPerHourWorkedCents ? money(r.labourChargedPerHourWorkedCents) : null,
    money(r.materialsCostCents), text(r.materialsFromBills ? "Supplier bills" : "Estimate"), money(r.materials.chargedCents - r.materialsCostCents),
    money(r.subcontractorCostCents), money(r.totalCostCents), money(r.profitCents), pct(r.marginPercent),
    { value: r.status, type: String, fontWeight: "bold", textColor: statusColour(r.status) },
    r.underchargedLabourCents ? money(r.underchargedLabourCents) : null,
    { value: r.notes.join(". "), type: String, wrap: true },
  ]);

  const linesHeader: Row = [
    "Job #", "Job", "Invoice / quote", "Line", "Qty", "Unit", "Unit price", "Line total ex GST",
    "Labour hours", "Labour charged", "Labour cost (est.)", "Materials charged", "Materials cost", "Subcontractors charged", "Subcontractor cost", "Other charges",
    "Profit as priced", "Margin as priced", "Pricing",
  ].map(head);
  const linesRows: Row[] = data.lines.map((l) => [
    text(l.job.number), text(l.job.title), text(l.docNumber), { value: l.line.description || "", type: String, wrap: true }, { value: Number(l.line.quantity), type: Number },
    text(l.line.unit ?? ""), money(Number(l.line.unit_price_cents)), money(l.lineTotalCents),
    hours(l.hours), money(l.labour.chargedCents), money(l.labour.costCents), money(l.materials.chargedCents), money(l.materials.costCents),
    money(l.subcontractors.chargedCents), money(l.subcontractors.costCents), money(l.other.chargedCents),
    money(l.plannedProfitCents), pct(l.plannedMarginPercent), text(l.line.pricing_model === "itemized" ? "Itemised" : "Simple"),
  ]);

  const labourHeader: Row = ["Job #", "Job", "Person", "Hours worked", "Cost per hour", "Labour cost"].map(head);
  const labourRows: Row[] = data.labour.map((l) => [text(l.job.number), text(l.job.title), text(l.personName), hours(l.hours), money(l.costPerHourCents), money(l.costCents)]);

  const widths = (list: number[]) => list.map((width) => ({ width }));
  await writeXlsxFile(
    [
      { sheet: "Summary", data: summary, columns: widths([40, 18]) },
      {
        sheet: "Jobs",
        data: [jobsHeader, ...jobsRows],
        stickyRowsCount: 1,
        stickyColumnsCount: 2,
        columns: widths([9, 28, 22, 14, 11, 11, 10, 18, 12, 11, 13, 11, 11, 13, 13, 13, 13, 12, 11, 9, 9, 10, 12, 12, 13, 12, 13, 12, 12, 12, 12, 9, 13, 13, 60]),
      },
      { sheet: "Invoice lines", data: [linesHeader, ...linesRows], stickyRowsCount: 1, columns: widths([9, 24, 14, 40, 7, 8, 11, 13, 9, 12, 12, 12, 12, 12, 12, 11, 12, 9, 9]) },
      { sheet: "Labour", data: [labourHeader, ...labourRows], stickyRowsCount: 1, columns: widths([9, 28, 22, 12, 12, 12]) },
    ],
    {}
  ).toFile(fileName);
}
