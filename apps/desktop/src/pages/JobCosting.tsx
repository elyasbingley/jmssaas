import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  averageLabourCostPerHourCents,
  calculateLabour,
  formatCentsAsAud,
  lineItemLabourCostCents,
  lineItemMaterialCostCents,
  lineItemSubcontractorCostCents,
  type Client,
  type CostOfOpsSettings,
  type InvoiceLineItem,
  type JobCard,
  type LabourCostEntry,
  type LineItemCrewInput,
  type LineItemMaterialInput,
  type Quote,
  type QuoteLineItem,
} from "@jmssaas/shared";
import { supabase } from "../lib/supabase";

// Cross-job costing report - the desktop equivalent of mobile's per-job
// "Job Costing" tab (apps/mobile/app/(tabs)/sales/jobs/[id].tsx), built as
// its own screen instead of a tab per the brief's own note that "a bigger
// screen suits a denser report layout": rather than opening one job at a
// time to see its margin, this surfaces every job's margin at once - the
// kind of business-wide view mobile's small screen was never going to fit.
// Same underlying math as mobile, not a redesign of it (including the same
// known caveats - see the comment above marginCents below).

type JobCardRow = JobCard & { clients: Client | null };
type QuoteRow = Pick<Quote, "id" | "job_card_id" | "quote_number" | "status" | "subtotal_cents" | "total_cents">;
type InvoiceRow = {
  id: string;
  job_card_id: string | null;
  quote_id: string | null;
  invoice_number: string;
  status: string;
  subtotal_cents: number;
  total_cents: number;
};

async function fetchJobCards(): Promise<JobCardRow[]> {
  const { data, error } = await supabase.from("job_cards").select("*, clients(*)");
  if (error) throw error;
  return data as JobCardRow[];
}
async function fetchQuotes(): Promise<QuoteRow[]> {
  const { data, error } = await supabase
    .from("quotes")
    .select("id, job_card_id, quote_number, status, subtotal_cents, total_cents")
    .not("job_card_id", "is", null);
  if (error) throw error;
  return data as QuoteRow[];
}
async function fetchInvoices(): Promise<InvoiceRow[]> {
  const { data, error } = await supabase
    .from("invoices")
    .select("id, job_card_id, quote_id, invoice_number, status, subtotal_cents, total_cents")
    .not("job_card_id", "is", null);
  if (error) throw error;
  return data as InvoiceRow[];
}
// Supplier bill lines costed to jobs (Bills): when a job has approved
// bills, its material cost is what was actually spent, not the quote's
// estimate.
async function fetchBillLines(): Promise<{ job_card_id: string; line_total_cents: number }[]> {
  const { data, error } = await supabase
    .from("supplier_bill_lines")
    .select("job_card_id, line_total_cents, supplier_bills!inner(status)")
    .not("job_card_id", "is", null)
    .eq("supplier_bills.status", "approved");
  if (error) throw error;
  return (data ?? []) as unknown as { job_card_id: string; line_total_cents: number }[];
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
// itself - fetched separately here, keyed by the parent line item's id,
// and attached below before costing so an itemized line using crew rows
// (rather than the simple labour_cost_rate_cents fallback) still costs
// correctly.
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
function groupById<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!map.has(id)) map.set(id, []);
    map.get(id)!.push(row);
  }
  return map;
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

interface JobCostingRow {
  job: JobCardRow;
  docs: { id: string; type: "quote" | "invoice"; number: string; status: string; total_cents: number }[];
  labourCents: number;
  materialCents: number;
  materialsFromBills: boolean;
  subcontractorCents: number;
  chargedCents: number;
  marginCents: number;
  marginPercent: number;
}

type SortKey = "margin_percent" | "margin" | "charged" | "job_number";

export default function JobCostingPage() {
  const { data: jobCards } = useQuery({ queryKey: ["job-costing-jobs"], queryFn: fetchJobCards });
  const { data: quotes } = useQuery({ queryKey: ["job-costing-quotes"], queryFn: fetchQuotes });
  const { data: invoices } = useQuery({ queryKey: ["job-costing-invoices"], queryFn: fetchInvoices });

  const quoteIds = useMemo(() => (quotes ?? []).map((q) => q.id), [quotes]);
  const invoiceIds = useMemo(() => (invoices ?? []).map((i) => i.id), [invoices]);

  const { data: quoteLineItems } = useQuery({
    queryKey: ["job-costing-quote-line-items", quoteIds.join(",")],
    queryFn: () => fetchQuoteLineItems(quoteIds),
    enabled: !!quotes,
  });
  const { data: invoiceLineItems } = useQuery({
    queryKey: ["job-costing-invoice-line-items", invoiceIds.join(",")],
    queryFn: () => fetchInvoiceLineItems(invoiceIds),
    enabled: !!invoices,
  });
  const { data: billLines } = useQuery({ queryKey: ["job-costing-bill-lines"], queryFn: fetchBillLines });
  const { data: costOfOpsSettings } = useQuery({ queryKey: ["job-costing-cost-of-ops-settings"], queryFn: fetchCostOfOpsSettings });
  const { data: labourCostEntries } = useQuery({ queryKey: ["job-costing-labour-cost-entries"], queryFn: fetchLabourCostEntries });

  const quoteLineItemIds = useMemo(() => (quoteLineItems ?? []).map((i) => i.id), [quoteLineItems]);
  const invoiceLineItemIds = useMemo(() => (invoiceLineItems ?? []).map((i) => i.id), [invoiceLineItems]);

  const { data: quoteLineItemCrew } = useQuery({
    queryKey: ["job-costing-quote-line-item-crew", quoteLineItemIds.join(",")],
    queryFn: () => fetchQuoteLineItemCrew(quoteLineItemIds),
    enabled: !!quoteLineItems,
  });
  const { data: quoteLineItemMaterials } = useQuery({
    queryKey: ["job-costing-quote-line-item-materials", quoteLineItemIds.join(",")],
    queryFn: () => fetchQuoteLineItemMaterials(quoteLineItemIds),
    enabled: !!quoteLineItems,
  });
  const { data: invoiceLineItemCrew } = useQuery({
    queryKey: ["job-costing-invoice-line-item-crew", invoiceLineItemIds.join(",")],
    queryFn: () => fetchInvoiceLineItemCrew(invoiceLineItemIds),
    enabled: !!invoiceLineItems,
  });
  const { data: invoiceLineItemMaterials } = useQuery({
    queryKey: ["job-costing-invoice-line-item-materials", invoiceLineItemIds.join(",")],
    queryFn: () => fetchInvoiceLineItemMaterials(invoiceLineItemIds),
    enabled: !!invoiceLineItems,
  });

  const trueLabourRateCents = useMemo(() => {
    if (!costOfOpsSettings || !labourCostEntries) return 0;
    return averageLabourCostPerHourCents(calculateLabour(labourCostEntries, costOfOpsSettings));
  }, [costOfOpsSettings, labourCostEntries]);

  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("margin_percent");

  const rows: JobCostingRow[] = useMemo(() => {
    if (
      !jobCards ||
      !quotes ||
      !invoices ||
      !quoteLineItems ||
      !invoiceLineItems ||
      !quoteLineItemCrew ||
      !quoteLineItemMaterials ||
      !invoiceLineItemCrew ||
      !invoiceLineItemMaterials
    )
      return [];

    const billedByJob = new Map<string, number>();
    for (const l of billLines ?? []) billedByJob.set(l.job_card_id, (billedByJob.get(l.job_card_id) ?? 0) + Number(l.line_total_cents));
    const quoteCrewByItem = groupById(quoteLineItemCrew, (r) => r.quote_line_item_id);
    const quoteMaterialsByItem = groupById(quoteLineItemMaterials, (r) => r.quote_line_item_id);
    const invoiceCrewByItem = groupById(invoiceLineItemCrew, (r) => r.invoice_line_item_id);
    const invoiceMaterialsByItem = groupById(invoiceLineItemMaterials, (r) => r.invoice_line_item_id);

    const quotesByJob = new Map<string, QuoteRow[]>();
    for (const q of quotes) {
      if (!q.job_card_id) continue;
      if (!quotesByJob.has(q.job_card_id)) quotesByJob.set(q.job_card_id, []);
      quotesByJob.get(q.job_card_id)!.push(q);
    }
    const invoicesByJob = new Map<string, InvoiceRow[]>();
    for (const inv of invoices) {
      if (!inv.job_card_id) continue;
      if (!invoicesByJob.has(inv.job_card_id)) invoicesByJob.set(inv.job_card_id, []);
      invoicesByJob.get(inv.job_card_id)!.push(inv);
    }
    const quoteLineItemsByQuote = new Map<string, QuoteLineItem[]>();
    for (const rawItem of quoteLineItems) {
      const item = { ...rawItem, crew: quoteCrewByItem.get(rawItem.id) ?? [], materials: quoteMaterialsByItem.get(rawItem.id) ?? [] };
      if (!quoteLineItemsByQuote.has(item.quote_id)) quoteLineItemsByQuote.set(item.quote_id, []);
      quoteLineItemsByQuote.get(item.quote_id)!.push(item);
    }
    const invoiceLineItemsByInvoice = new Map<string, InvoiceLineItem[]>();
    for (const rawItem of invoiceLineItems) {
      const item = { ...rawItem, crew: invoiceCrewByItem.get(rawItem.id) ?? [], materials: invoiceMaterialsByItem.get(rawItem.id) ?? [] };
      if (!invoiceLineItemsByInvoice.has(item.invoice_id)) invoiceLineItemsByInvoice.set(item.invoice_id, []);
      invoiceLineItemsByInvoice.get(item.invoice_id)!.push(item);
    }

    const result: JobCostingRow[] = [];
    for (const job of jobCards) {
      const jobQuotes = quotesByJob.get(job.id) ?? [];
      const jobInvoices = invoicesByJob.get(job.id) ?? [];
      const billedMaterials = billedByJob.get(job.id);
      if (jobQuotes.length === 0 && jobInvoices.length === 0 && billedMaterials === undefined) continue;

      // docs is the full document history for this job (every quote and
      // invoice, regardless of status) - used for the row's document list
      // only. The financial totals below are computed from a deduped
      // subset instead: a quote that's since been converted to an invoice
      // (invoices.quote_id points back at it) stays linked to the job as
      // BOTH rows, so counting every quote and every invoice double
      // counted its labour/material/charged - the invoice wins once
      // converted. A void invoice never actually billed anything, so it's
      // dropped too, same convention Analytics.tsx's own revenue calc uses.
      const docs = [
        ...jobQuotes.map((q) => ({ id: q.id, type: "quote" as const, number: q.quote_number, status: q.status, total_cents: q.total_cents })),
        ...jobInvoices.map((inv) => ({
          id: inv.id,
          type: "invoice" as const,
          number: inv.invoice_number,
          status: inv.status,
          total_cents: inv.total_cents,
        })),
      ];

      const convertedQuoteIds = new Set(jobInvoices.map((inv) => inv.quote_id).filter((qid): qid is string => qid != null));
      const costingQuotes = jobQuotes.filter((q) => !convertedQuoteIds.has(q.id));
      const costingInvoices = jobInvoices.filter((inv) => inv.status !== "void");

      const allLineItems = [
        ...costingQuotes.flatMap((q) => quoteLineItemsByQuote.get(q.id) ?? []),
        ...costingInvoices.flatMap((inv) => invoiceLineItemsByInvoice.get(inv.id) ?? []),
      ];

      const labourCents = allLineItems.reduce((sum, item) => sum + lineItemLabourCostCents(item, trueLabourRateCents), 0);
      const materialsFromBills = billedMaterials !== undefined;
      const materialCents = materialsFromBills ? billedMaterials : allLineItems.reduce((sum, item) => sum + lineItemMaterialCostCents(item), 0);
      const subcontractorCents = allLineItems.reduce((sum, item) => sum + lineItemSubcontractorCostCents(item), 0);
      // GST-inclusive - what was actually billed, shown in the Charged
      // column. Margin is computed separately below from the GST-exclusive
      // equivalent (subtotal_cents), so it isn't comparing a tax-inclusive
      // figure against GST-exclusive labour/material/subcontractor cost.
      const chargedCents =
        costingQuotes.reduce((sum, q) => sum + q.total_cents, 0) + costingInvoices.reduce((sum, inv) => sum + inv.total_cents, 0);
      const chargedExGstCents =
        costingQuotes.reduce((sum, q) => sum + q.subtotal_cents, 0) + costingInvoices.reduce((sum, inv) => sum + inv.subtotal_cents, 0);
      const marginCents = chargedExGstCents - (labourCents + materialCents + subcontractorCents);
      const marginPercent = chargedExGstCents > 0 ? (marginCents / chargedExGstCents) * 100 : 0;

      result.push({ job, docs, labourCents, materialCents, materialsFromBills, subcontractorCents, chargedCents, marginCents, marginPercent });
    }
    return result;
  }, [
    jobCards,
    quotes,
    invoices,
    quoteLineItems,
    invoiceLineItems,
    quoteLineItemCrew,
    quoteLineItemMaterials,
    invoiceLineItemCrew,
    invoiceLineItemMaterials,
    trueLabourRateCents,
    billLines,
  ]);

  const filteredRows = rows.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return r.job.title.toLowerCase().includes(q) || (r.job.clients?.name ?? "").toLowerCase().includes(q);
  });

  const sortedRows = [...filteredRows].sort((a, b) => {
    switch (sortKey) {
      case "margin":
        return b.marginCents - a.marginCents;
      case "charged":
        return b.chargedCents - a.chargedCents;
      case "job_number":
        return (a.job.number ?? "").localeCompare(b.job.number ?? "");
      case "margin_percent":
      default:
        return b.marginPercent - a.marginPercent;
    }
  });

  const totals = sortedRows.reduce(
    (acc, r) => ({
      labourCents: acc.labourCents + r.labourCents,
      materialCents: acc.materialCents + r.materialCents,
      subcontractorCents: acc.subcontractorCents + r.subcontractorCents,
      chargedCents: acc.chargedCents + r.chargedCents,
      marginCents: acc.marginCents + r.marginCents,
    }),
    { labourCents: 0, materialCents: 0, subcontractorCents: 0, chargedCents: 0, marginCents: 0 }
  );
  const totalMarginPercent = totals.chargedCents > 0 ? (totals.marginCents / totals.chargedCents) * 100 : 0;

  const isLoading =
    !jobCards ||
    !quotes ||
    !invoices ||
    !quoteLineItems ||
    !invoiceLineItems ||
    !quoteLineItemCrew ||
    !quoteLineItemMaterials ||
    !invoiceLineItemCrew ||
    !invoiceLineItemMaterials;

  return (
    <div className="p-8" style={{ fontFamily: "var(--jms-font)" }}>
      <div className="mb-6">
        <h1 className="uppercase tracking-widest" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-title)" }}>
          Job Costing
        </h1>
        <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
          Labour + material + subcontractor cost vs. total charged, across every job with a linked quote or invoice. Material cost marked{" "}
          <span style={{ color: "var(--jms-accent)" }}>●</span> is from approved supplier bills (actual spend); the rest is the quote's estimate.
        </p>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          type="text"
          placeholder="Search by job title or client..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-72 rounded-md px-3 py-2 focus:outline-none"
          style={{ border: "1px solid var(--jms-border)", backgroundColor: "var(--jms-surface)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
        />
        <div className="ml-auto flex items-center gap-2" style={{ fontSize: "var(--jms-font-body)" }}>
          <span style={{ color: "var(--jms-text-muted)" }}>Sort:</span>
          {(
            [
              { value: "margin_percent", label: "Margin %" },
              { value: "margin", label: "Margin $" },
              { value: "charged", label: "Charged" },
              { value: "job_number", label: "Job #" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              onClick={() => setSortKey(opt.value)}
              className="rounded-full border px-3 py-1 font-semibold"
              style={
                sortKey === opt.value
                  ? { backgroundColor: "var(--jms-accent-glow)", borderColor: "var(--jms-accent)", color: "var(--jms-accent)" }
                  : { backgroundColor: "transparent", borderColor: "var(--jms-border)", color: "var(--jms-text-muted)" }
              }
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg" style={{ border: "1px solid var(--jms-border)", backgroundColor: "var(--jms-surface)" }}>
        {isLoading ? (
          <p className="p-6" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            Loading...
          </p>
        ) : sortedRows.length === 0 ? (
          <p className="p-6" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
            No jobs with a linked quote or invoice yet.
          </p>
        ) : (
          <table className="w-full text-left" style={{ fontSize: "var(--jms-font-body)" }}>
            <thead className="uppercase" style={{ borderBottom: "1px solid var(--jms-border)", backgroundColor: "var(--jms-bg)", color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
              <tr>
                <th className="px-4 py-2 font-semibold">Job</th>
                <th className="px-4 py-2 font-semibold">Client</th>
                <th className="px-4 py-2 text-right font-semibold">Labour</th>
                <th className="px-4 py-2 text-right font-semibold">Material</th>
                <th className="px-4 py-2 text-right font-semibold">Subcontractor</th>
                <th className="px-4 py-2 text-right font-semibold">Charged</th>
                <th className="px-4 py-2 text-right font-semibold">Margin</th>
                <th className="px-4 py-2 text-right font-semibold">Margin %</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row) => (
                <tr key={row.job.id} className="jms-nav-link last:border-0" style={{ borderBottom: "1px solid var(--jms-border)" }}>
                  <td className="px-4 py-3">
                    <Link to={`/jobs/${row.job.id}`} className="font-medium hover:underline" style={{ color: "var(--jms-accent)" }}>
                      {row.job.number ?? "Pending"} - {row.job.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3" style={{ color: "var(--jms-text-muted)" }}>
                    {row.job.clients?.name ?? "Unknown"}
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {formatCentsAsAud(row.labourCents)}
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {formatCentsAsAud(row.materialCents)}
                    {row.materialsFromBills ? (
                      <span className="ml-1" title="From supplier bills (what was actually spent)" style={{ color: "var(--jms-accent)" }}>
                        ●
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {formatCentsAsAud(row.subcontractorCents)}
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {formatCentsAsAud(row.chargedCents)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold" style={{ color: row.marginCents < 0 ? "var(--jms-danger)" : "var(--jms-text)" }}>
                    {formatCentsAsAud(row.marginCents)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold" style={{ color: row.marginPercent < 0 ? "var(--jms-danger)" : "var(--jms-text)" }}>
                    {row.marginPercent.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
            {sortedRows.length > 0 ? (
              <tfoot className="font-bold" style={{ borderTop: "2px solid var(--jms-border)", backgroundColor: "var(--jms-bg)" }}>
                <tr>
                  <td className="px-4 py-3" colSpan={2} style={{ color: "var(--jms-text)" }}>
                    Total ({sortedRows.length} job{sortedRows.length === 1 ? "" : "s"})
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {formatCentsAsAud(totals.labourCents)}
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {formatCentsAsAud(totals.materialCents)}
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {formatCentsAsAud(totals.subcontractorCents)}
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {formatCentsAsAud(totals.chargedCents)}
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {formatCentsAsAud(totals.marginCents)}
                  </td>
                  <td className="px-4 py-3 text-right" style={{ color: "var(--jms-text)" }}>
                    {totalMarginPercent.toFixed(1)}%
                  </td>
                </tr>
              </tfoot>
            ) : null}
          </table>
        )}
      </div>

      <p className="mt-3" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
        Charged is GST-inclusive (what was actually billed); Margin and Margin % are computed from the GST-exclusive
        equivalent instead, so they compare like with like against labour/material/subcontractor cost. A quote that's
        since been converted to an invoice, or a voided invoice, is only counted once - same basis as mobile's own Job
        Costing tab.
        {trueLabourRateCents > 0 ? (
          <>
            {" "}
            A legacy (non-itemised) line is costed at {formatCentsAsAud(trueLabourRateCents)}/hr (the blended true
            cost from Settings &gt; Cost of Ops &gt; Labour), not whatever rate it was priced at - so quoting labour
            above that true cost shows up here as extra margin.
          </>
        ) : (
          <>
            {" "}
            A legacy (non-itemised) line is costed at its own quoted rate - set up a roster in Settings &gt; Cost of
            Ops &gt; Labour to cost it against your real labour cost instead.
          </>
        )}{" "}
        An itemised line is always costed from its own crew/labour cost rate and materials, regardless of the above.
      </p>
    </div>
  );
}
