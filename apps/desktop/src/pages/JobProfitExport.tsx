import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  averageLabourCostPerHourCents,
  buildJobExport,
  calculateCostOfOperations,
  calculateLabour,
  calculateOperatingExpenses,
  formatCentsAsAud,
  type CostOfOpsSettings,
  type ExportDoc,
  type ExportJob,
  type ExportLine,
  type JobExportFilters,
  type JobExportPeriod,
  type JobExportRow,
  type LabourCostEntry,
  type LineItemCrewInput,
  type LineItemMaterialInput,
  type OperatingExpense,
  type TimesheetActivity,
} from "@jmssaas/shared";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth-context";
import { fetchAllRows } from "../lib/fetch-all-rows";
import { downloadJobExportXlsx } from "../lib/job-export-xlsx";
import { getErrorMessage } from "../lib/errors";
import { ThemedButton } from "../components/theme/ThemedButton";
import { ThemedPanel } from "../components/theme/ThemedPanel";

// Jobs > Profit export: pick jobs (all, the last N, created or invoiced
// between dates, by status), see what each made or lost, and download it
// as an Excel workbook. The figures are packages/shared's job-profit-export
// (invoices, every part of their line items, timesheets, supplier bills).

type JobRow = { id: string; number: string | null; title: string; created_at: string; completed_at: string | null; lifecycle_stage_id: string | null; clients: { name: string } | null };
type Stage = { id: string; name: string; position: number };
type DocRow = { id: string; job_card_id: string; status: string; issue_date: string | null; total_cents: number; gst_cents: number; membership_discount_cents: number | null; amount_paid_cents?: number | null };
type InvoiceRow = DocRow & { invoice_number: string };
type QuoteRow = DocRow & { quote_number: string };
type LineRow = ExportLine & { id: string; invoice_id?: string; quote_id?: string };

function attach<T extends { id: string }, K extends string>(
  lines: T[],
  crew: (LineItemCrewInput & Record<K, string>)[],
  materials: (LineItemMaterialInput & Record<K, string>)[],
  key: K
) {
  const crewBy = new Map<string, LineItemCrewInput[]>();
  for (const c of crew) crewBy.set(c[key], [...(crewBy.get(c[key]) ?? []), c]);
  const matsBy = new Map<string, LineItemMaterialInput[]>();
  for (const m of materials) matsBy.set(m[key], [...(matsBy.get(m[key]) ?? []), m]);
  return lines.map((l) => ({ ...l, crew: crewBy.get(l.id) ?? [], materials: matsBy.get(l.id) ?? [] }));
}

async function fetchExportData() {
  const [jobs, stages, invoices, quotes, invoiceLines, quoteLines, invoiceCrew, invoiceMaterials, quoteCrew, quoteMaterials, activities, profiles, settings, labourEntries, expenses, billLines] =
    await Promise.all([
      fetchAllRows<JobRow>("job_cards", "id, number, title, created_at, completed_at, lifecycle_stage_id, clients(name)"),
      fetchAllRows<Stage>("job_lifecycle_stages", "id, name, position"),
      fetchAllRows<InvoiceRow>("invoices", "id, job_card_id, invoice_number, status, issue_date, total_cents, gst_cents, membership_discount_cents, amount_paid_cents", (q) => q.not("job_card_id", "is", null)),
      fetchAllRows<QuoteRow>("quotes", "id, job_card_id, quote_number, status, issue_date, total_cents, gst_cents, membership_discount_cents", (q) => q.not("job_card_id", "is", null).eq("status", "accepted")),
      fetchAllRows<LineRow>("invoice_line_items", "*"),
      // Only the option each quote counts as.
      fetchAllRows<LineRow>("quote_line_items", "*, quotes!inner(status)", (q) => q.eq("in_quote_total", true).eq("quotes.status", "accepted")),
      fetchAllRows<LineItemCrewInput & { invoice_line_item_id: string }>("invoice_line_item_crew", "*"),
      fetchAllRows<LineItemMaterialInput & { invoice_line_item_id: string }>("invoice_line_item_materials", "*"),
      fetchAllRows<LineItemCrewInput & { quote_line_item_id: string }>("quote_line_item_crew", "*"),
      fetchAllRows<LineItemMaterialInput & { quote_line_item_id: string }>("quote_line_item_materials", "*"),
      fetchAllRows<TimesheetActivity>("timesheet_activities", "id, profile_id, job_card_id, activity_type, started_at, ended_at", (q) => q.eq("activity_type", "job")),
      fetchAllRows<{ id: string; full_name: string }>("profiles", "id, full_name"),
      supabase.from("cost_of_ops_settings").select("*").maybeSingle().then(({ data, error }) => {
        if (error) throw error;
        return data as CostOfOpsSettings | null;
      }),
      fetchAllRows<LabourCostEntry>("labour_cost_entries", "*"),
      fetchAllRows<OperatingExpense>("operating_expenses", "*"),
      fetchAllRows<{ id: string; job_card_id: string; line_total_cents: number }>("supplier_bill_lines", "id, job_card_id, line_total_cents, supplier_bills!inner(status)", (q) =>
        q.not("job_card_id", "is", null).eq("supplier_bills.status", "approved")
      ),
    ]);
  return { jobs, stages, invoices, quotes, invoiceLines, quoteLines, invoiceCrew, invoiceMaterials, quoteCrew, quoteMaterials, activities, profiles, settings, labourEntries, expenses, billLines };
}

const STORAGE_KEY = "jms.jobProfitExport";
type PeriodKind = JobExportPeriod["kind"];
interface Saved {
  kind: PeriodKind;
  count: string;
  from: string;
  to: string;
  stageIds: string[];
  includeQuoted: boolean;
  target: string;
}
function loadSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Saved>;
  } catch {
    return {};
  }
}
const todayKey = () => new Date().toLocaleDateString("en-CA");
const monthsAgoKey = (n: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return d.toLocaleDateString("en-CA");
};
const pctText = (n: number) => `${n.toFixed(1)}%`;
const fmtDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });

export default function JobProfitExportPage() {
  const { profile } = useAuth();
  const { data, error, isLoading } = useQuery({ queryKey: ["job-profit-export"], queryFn: fetchExportData, staleTime: 60_000 });
  const { data: companyName } = useQuery({
    queryKey: ["tenant-name", profile?.tenant_id],
    enabled: !!profile,
    queryFn: async () => {
      const { data: t } = await supabase.from("tenants").select("name").eq("id", profile!.tenant_id).single();
      return (t?.name as string | undefined) ?? "JMS";
    },
  });

  const saved = useMemo(loadSaved, []);
  const [kind, setKind] = useState<PeriodKind>(saved.kind ?? "last");
  const [count, setCount] = useState(saved.count ?? "20");
  const [from, setFrom] = useState(saved.from ?? monthsAgoKey(3));
  const [to, setTo] = useState(saved.to ?? todayKey());
  const [stageIds, setStageIds] = useState<string[]>(saved.stageIds ?? []);
  const [includeQuoted, setIncludeQuoted] = useState(saved.includeQuoted ?? false);
  const [target, setTarget] = useState(saved.target ?? "");
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Default target margin: Cost of Ops' target labour margin.
  useEffect(() => {
    if (target === "" && data) setTarget(String(Math.round((data.settings?.target_labour_profit_margin ?? 0.3) * 1000) / 10));
  }, [data, target]);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ kind, count, from, to, stageIds, includeQuoted, target } satisfies Saved));
    } catch {
      /* private window */
    }
  }, [kind, count, from, to, stageIds, includeQuoted, target]);

  const stages = useMemo(() => [...(data?.stages ?? [])].sort((a, b) => a.position - b.position), [data]);

  const rates = useMemo(() => {
    if (!data) return null;
    const byProfile = new Map<string, number>();
    let average = 0;
    let breakEven = 0;
    if (data.settings) {
      const labour = calculateLabour(data.labourEntries, data.settings);
      for (const e of labour.entries) if (e.entry.profile_id && e.costPerHourCents > 0) byProfile.set(e.entry.profile_id, e.costPerHourCents);
      average = averageLabourCostPerHourCents(labour);
      const coo = calculateCostOfOperations(calculateOperatingExpenses(data.expenses, data.settings), labour, data.settings);
      breakEven = Number.isFinite(coo.hourlyCooAdjustedCents) ? Math.round(coo.hourlyCooAdjustedCents) : 0;
    }
    return { byProfile, average, breakEven };
  }, [data]);

  const period: JobExportPeriod =
    kind === "last" ? { kind, count: Math.max(1, Number(count) || 1) } : kind === "created" || kind === "invoiced" ? { kind, from, to } : { kind: "all" };
  const filters: JobExportFilters = { period, stageIds, includeQuoted };
  const targetMargin = Number(target) || 0;

  const result = useMemo(() => {
    if (!data || !rates) return null;
    const stageName = new Map(stages.map((s) => [s.id, s.name]));
    const jobs: ExportJob[] = data.jobs.map((j) => ({
      id: j.id,
      number: j.number,
      title: j.title,
      client_name: j.clients?.name ?? "",
      stage_id: j.lifecycle_stage_id,
      stage_name: (j.lifecycle_stage_id && stageName.get(j.lifecycle_stage_id)) || "",
      created_at: j.created_at,
      completed_at: j.completed_at,
    }));
    const doc = (d: DocRow, number: string): ExportDoc => ({ ...d, number, membership_discount_cents: Number(d.membership_discount_cents) || 0, amount_paid_cents: Number(d.amount_paid_cents) || 0 });
    return buildJobExport(
      {
        jobs,
        invoices: data.invoices.map((i) => doc(i, i.invoice_number)),
        quotes: data.quotes.map((q) => doc(q, q.quote_number)),
        invoiceLines: attach(data.invoiceLines, data.invoiceCrew, data.invoiceMaterials, "invoice_line_item_id").map((l) => ({ ...l, doc_id: l.invoice_id! })),
        quoteLines: attach(data.quoteLines, data.quoteCrew, data.quoteMaterials, "quote_line_item_id").map((l) => ({ ...l, doc_id: l.quote_id! })),
        timesheetActivities: data.activities,
        peopleNames: new Map(data.profiles.map((p) => [p.id, p.full_name])),
        costPerHourCentsByProfile: rates.byProfile,
        averageLabourCostPerHourCents: rates.average,
        breakEvenPerHourCents: rates.breakEven,
        billLines: data.billLines,
        targetMarginPercent: targetMargin,
        now: new Date().toISOString(),
      },
      filters
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, rates, stages, kind, count, from, to, stageIds.join(","), includeQuoted, targetMargin]);

  const describeFilters = () => {
    const which =
      kind === "all" ? "All jobs" : kind === "last" ? `Last ${period.kind === "last" ? period.count : count} jobs` : `${kind === "created" ? "Created" : "Invoiced"} ${fmtDate(from)} to ${fmtDate(to)}`;
    const st = stageIds.length ? `status: ${stages.filter((s) => stageIds.includes(s.id)).map((s) => s.name).join(", ")}` : "any status";
    return `${which}, ${st}, ${includeQuoted ? "including jobs not invoiced yet (from the accepted quote)" : "invoiced jobs only"}.`;
  };

  const download = async () => {
    if (!result || !rates) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadJobExportXlsx(
        result,
        {
          companyName: companyName ?? "JMS",
          filterDescription: describeFilters(),
          targetMarginPercent: targetMargin,
          averageLabourCostPerHourCents: rates.average,
          breakEvenPerHourCents: rates.breakEven,
          generatedAt: new Date(),
        },
        `Job profit ${todayKey()}.xlsx`
      );
    } catch (e) {
      setDownloadError(getErrorMessage(e, "Couldn't create the spreadsheet"));
    } finally {
      setDownloading(false);
    }
  };

  const muted = { color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" } as const;
  const inputStyle = { border: "1px solid var(--jms-border)", backgroundColor: "var(--jms-bg)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" } as const;
  const chip = (on: boolean) =>
    on
      ? { borderColor: "var(--jms-accent)", color: "var(--jms-accent)", backgroundColor: "var(--jms-accent-glow)", fontSize: "var(--jms-font-label)" }
      : { borderColor: "var(--jms-border)", color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" };
  const statusColour = (s: JobExportRow["status"]) =>
    s === "Lost money" ? "var(--jms-danger)" : s === "Below target" || s === "Missing costs" ? "var(--jms-warning)" : s === "On target" ? "var(--jms-accent)" : "var(--jms-text-muted)";
  const t = result?.totals;
  const preview = useMemo(() => [...(result?.rows ?? [])].sort((a, b) => a.marginPercent - b.marginPercent), [result]);

  const tile = (label: string, value: string, sub?: string, colour?: string) => (
    <div className="rounded p-3" style={{ border: "1px solid var(--jms-border)", backgroundColor: "var(--jms-bg)" }}>
      <p className="uppercase tracking-wide" style={muted}>
        {label}
      </p>
      <p className="text-xl font-bold" style={{ color: colour ?? "var(--jms-text)" }}>
        {value}
      </p>
      {sub ? <p style={muted}>{sub}</p> : null}
    </div>
  );

  return (
    <div className="p-8" style={{ fontFamily: "var(--jms-font)" }}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/jobs" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
            ← Jobs
          </Link>
          <h1 className="uppercase tracking-widest" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-title)" }}>
            Job profit export
          </h1>
          <p style={muted}>
            What each job was charged, what it really cost (timesheet hours, supplier bills and every part of the invoice lines) and whether you made or lost
            money. Download it as an Excel spreadsheet.
          </p>
        </div>
        <ThemedButton onClick={() => void download()} disabled={!result || !result.rows.length || downloading} data-testid="download-xlsx">
          {downloading ? "Preparing..." : "Download Excel"}
        </ThemedButton>
      </div>
      {downloadError ? <p style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>{downloadError}</p> : null}

      <ThemedPanel title="Which jobs" className="mb-4">
        <div className="space-y-4 p-4" style={{ fontSize: "var(--jms-font-body)", color: "var(--jms-text)" }}>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["last", "Last jobs"],
                ["all", "All jobs"],
                ["created", "Created between"],
                ["invoiced", "Invoiced between"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setKind(k)} className="rounded border px-3 py-1" style={chip(kind === k)} data-testid={`period-${k}`}>
                {label}
              </button>
            ))}
            {kind === "last" ? (
              <label className="ml-2 flex items-center gap-2">
                <span style={muted}>Number of jobs</span>
                <input type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} className="w-24 rounded px-2 py-1" style={inputStyle} data-testid="last-count" />
              </label>
            ) : null}
            {kind === "created" || kind === "invoiced" ? (
              <span className="ml-2 flex items-center gap-2">
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded px-2 py-1" style={inputStyle} />
                <span style={muted}>to</span>
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded px-2 py-1" style={inputStyle} />
              </span>
            ) : null}
          </div>

          <div>
            <p className="mb-1" style={muted}>
              Status {stageIds.length ? "" : "(all)"}
            </p>
            <div className="flex flex-wrap gap-2">
              {stages.map((s) => {
                const on = stageIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStageIds(on ? stageIds.filter((id) => id !== s.id) : [...stageIds, s.id])}
                    className="rounded border px-3 py-1"
                    style={chip(on)}
                  >
                    {s.name}
                  </button>
                );
              })}
              {stageIds.length ? (
                <button type="button" onClick={() => setStageIds([])} className="px-2" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
                  Clear
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={includeQuoted} onChange={(e) => setIncludeQuoted(e.target.checked)} />
              <span>Include jobs not invoiced yet (uses the accepted quote)</span>
            </label>
            <label className="flex items-center gap-2">
              <span style={muted}>Target margin %</span>
              <input type="number" value={target} onChange={(e) => setTarget(e.target.value)} className="w-20 rounded px-2 py-1" style={inputStyle} data-testid="target-margin" />
            </label>
          </div>
        </div>
      </ThemedPanel>

      {error ? (
        <p style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>Couldn't load jobs: {getErrorMessage(error, "unknown error")}</p>
      ) : isLoading || !t ? (
        <p style={muted}>Loading jobs, invoices and timesheets...</p>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="export-totals">
            {tile("Jobs", String(t.jobs), `${t.lostMoney} lost money · ${t.belowTarget} below target${t.missingCosts ? ` · ${t.missingCosts} missing costs` : ""}`, t.lostMoney ? "var(--jms-danger)" : undefined)}
            {tile("Charged (ex GST)", formatCentsAsAud(t.chargedCents), `Cost ${formatCentsAsAud(t.totalCostCents)}`)}
            {tile("Profit", formatCentsAsAud(t.profitCents), `${pctText(t.marginPercent)} margin (target ${pctText(targetMargin)})`, t.profitCents < 0 ? "var(--jms-danger)" : t.marginPercent < targetMargin ? "var(--jms-warning)" : "var(--jms-accent)")}
            {tile(
              "Labour hours",
              `${t.hoursWorked} worked / ${t.hoursCharged} charged`,
              t.noTimesheets ? `${t.noTimesheets} job${t.noTimesheets === 1 ? "" : "s"} with no timesheet hours` : "All jobs have timesheet hours",
              t.hoursWorked > t.hoursCharged ? "var(--jms-warning)" : undefined
            )}
          </div>
          {rates && rates.breakEven > 0 ? (
            <p className="mb-3" style={muted}>
              Your break-even is {formatCentsAsAud(rates.breakEven)} per hour worked (wages plus overheads, from Cost of Ops). Jobs where labour came to less than that per
              hour worked are noted.
            </p>
          ) : (
            <p className="mb-3" style={muted}>
              Set up <Link to="/settings/cost-of-ops" style={{ color: "var(--jms-accent)" }}>Cost of Ops</Link> to cost labour at each person's real rate and see your break-even per hour.
            </p>
          )}

          <ThemedPanel title={`Worst margin first${preview.length > 100 ? " (first 100; the spreadsheet has them all)" : ""}`}>
            {!preview.length ? (
              <p className="p-4" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
                No jobs match. Try a different date range or status{includeQuoted ? "" : ", or include jobs not invoiced yet"}.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full" style={{ fontSize: "var(--jms-font-body)", color: "var(--jms-text)" }} data-testid="export-preview">
                  <thead>
                    <tr className="uppercase tracking-wide" style={muted}>
                      {["Job", "Client", "Charged", "Cost", "Profit", "Margin", "Hours worked / charged", "Result"].map((h, i) => (
                        <th key={h} className={`px-3 py-2 font-semibold ${i >= 2 && i <= 5 ? "text-right" : "text-left"}`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.slice(0, 100).map((r) => (
                      <tr key={r.job.id} style={{ borderTop: "1px solid var(--jms-border)" }}>
                        <td className="px-3 py-2">
                          <Link to={`/jobs/${r.job.id}`} className="hover:underline" style={{ color: "var(--jms-text)" }}>
                            <span style={{ color: "var(--jms-accent)" }}>{r.job.number}</span> {r.job.title}
                          </Link>
                          <p style={muted}>
                            {r.job.stage_name}
                            {r.basis === "Quoted" ? " · not invoiced yet" : ""}
                          </p>
                        </td>
                        <td className="px-3 py-2">{r.job.client_name}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCentsAsAud(r.chargedCents)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCentsAsAud(r.totalCostCents)}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: r.profitCents < 0 ? "var(--jms-danger)" : undefined }}>
                          {formatCentsAsAud(r.profitCents)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{pctText(r.marginPercent)}</td>
                        <td className="px-3 py-2 tabular-nums">{r.hasTimesheets ? `${r.hoursWorked} / ${r.hoursCharged}` : `— / ${r.hoursCharged}`}</td>
                        <td className="px-3 py-2">
                          <span className="font-semibold" style={{ color: statusColour(r.status) }}>
                            {r.status}
                          </span>
                          {r.notes.length ? <p style={muted}>{r.notes.join(". ")}</p> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </ThemedPanel>
        </>
      )}
    </div>
  );
}
