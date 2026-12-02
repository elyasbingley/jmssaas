import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  averageLabourCostPerHourCents,
  calculateLabour,
  formatCentsAsAud,
  optionLines,
  partMarkupPercent,
  quoteProfit,
  type CostOfOpsSettings,
  type LabourCostEntry,
  type LineItemFormInput,
  type ProfitPart,
  type QuoteOptionInput,
} from "@jmssaas/shared";
import { supabase } from "../lib/supabase";
import { ThemedPanel } from "./theme/ThemedPanel";

// Job profit board on a quote (admins only): labour cost vs charged,
// material cost vs charged with the markup in % and $, subcontractors, and
// the profit on the job. Live from the lines on screen (see
// packages/shared/src/job-profit.ts for how each figure is worked out).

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

const pctText = (n: number) => `${n.toFixed(1)}%`;

export function QuoteProfitBoard({
  items,
  options,
  initialOptionId,
  membershipDiscountCents,
}: {
  items: LineItemFormInput[];
  options: QuoteOptionInput[];
  initialOptionId: string | null;
  membershipDiscountCents: number;
}) {
  const { data: costOfOpsSettings } = useQuery({ queryKey: ["job-cost-of-ops-settings"], queryFn: fetchCostOfOpsSettings });
  const { data: labourCostEntries } = useQuery({ queryKey: ["job-labour-cost-entries"], queryFn: fetchLabourCostEntries });
  const trueLabourRateCents = useMemo(() => {
    if (!costOfOpsSettings || !labourCostEntries) return 0;
    return averageLabourCostPerHourCents(calculateLabour(labourCostEntries, costOfOpsSettings));
  }, [costOfOpsSettings, labourCostEntries]);

  const sorted = [...options].sort((a, b) => a.sort_order - b.sort_order);
  const [picked, setPicked] = useState<string | null>(initialOptionId);
  const optionId = sorted.find((o) => o.id === picked)?.id ?? sorted[0]?.id ?? null;
  const lines = optionId ? optionLines(items, optionId) : items;
  const p = quoteProfit(lines, { trueLabourRateCents, membershipDiscountCents });

  const muted = { color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" } as const;
  const cell = "px-3 py-2 text-right tabular-nums";
  const profitColour = (cents: number) => (cents < 0 ? "var(--jms-danger)" : "var(--jms-text)");

  const row = (label: string, part: ProfitPart, key: string, sub?: string) => {
    const profit = part.chargedCents - part.costCents;
    return (
      <tr key={key} data-testid={`profit-${key}`} style={{ borderTop: "1px solid var(--jms-border)" }}>
        <td className="px-3 py-2" style={{ color: "var(--jms-text)" }}>
          {label}
          {sub ? <span style={muted}> · {sub}</span> : null}
        </td>
        <td className={cell}>{formatCentsAsAud(part.costCents)}</td>
        <td className={cell}>{formatCentsAsAud(part.chargedCents)}</td>
        <td className={cell} style={{ color: profitColour(profit) }}>
          {formatCentsAsAud(profit)}
        </td>
        <td className={cell} style={muted}>
          {part.costCents > 0 ? pctText(partMarkupPercent(part)) : "—"}
        </td>
      </tr>
    );
  };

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

  const hasSubbies = p.subcontractors.costCents !== 0 || p.subcontractors.chargedCents !== 0;
  // Rounding leaves a few cents in "other" on itemised lines; only show it
  // when it's real money (a price typed straight in).
  const hasOther = Math.abs(p.other.chargedCents) >= 100;
  const roundingCents = hasOther ? 0 : p.other.chargedCents;

  return (
    <ThemedPanel title="Job profit" status="Only admins see this" className="mt-4">
      <div className="space-y-3 p-4" data-testid="quote-profit">
        {sorted.length > 1 ? (
          <div className="flex flex-wrap gap-2">
            {sorted.map((o, i) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setPicked(o.id)}
                className="rounded border px-3 py-1"
                style={
                  o.id === optionId
                    ? { borderColor: "var(--jms-accent)", color: "var(--jms-accent)", backgroundColor: "var(--jms-accent-glow)", fontSize: "var(--jms-font-label)" }
                    : { borderColor: "var(--jms-border)", color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }
                }
              >
                Option {i + 1}: {o.name || "Untitled"}
              </button>
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {tile("Price (ex GST)", formatCentsAsAud(p.totalChargedCents))}
          {tile("Cost", formatCentsAsAud(p.totalCostCents))}
          {tile("Profit", formatCentsAsAud(p.profitCents), `${pctText(p.marginPercent)} margin · ${pctText(p.markupPercent)} markup`, p.profitCents < 0 ? "var(--jms-danger)" : "var(--jms-accent)")}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full" style={{ fontSize: "var(--jms-font-body)", color: "var(--jms-text)" }}>
            <thead>
              <tr className="uppercase tracking-wide" style={muted}>
                <th className="px-3 py-2 text-left font-semibold"></th>
                <th className="px-3 py-2 text-right font-semibold">Cost</th>
                <th className="px-3 py-2 text-right font-semibold">Charged</th>
                <th className="px-3 py-2 text-right font-semibold">Profit</th>
                <th className="px-3 py-2 text-right font-semibold">Markup</th>
              </tr>
            </thead>
            <tbody>
              {row("Labour", p.labour, "labour", `${p.labour.hours} hrs`)}
              {row("Materials", p.materials, "materials")}
              {hasSubbies ? row("Subcontractors", p.subcontractors, "subcontractors") : null}
              {hasOther ? row("Price adjustments", p.other, "other", "line prices that differ from their cost breakdown") : null}
              {p.discountCents !== 0 ? (
                <tr data-testid="profit-discount" style={{ borderTop: "1px solid var(--jms-border)" }}>
                  <td className="px-3 py-2">Membership discounts</td>
                  <td className={cell}></td>
                  <td className={cell}>−{formatCentsAsAud(p.discountCents)}</td>
                  <td className={cell} style={{ color: "var(--jms-danger)" }}>
                    −{formatCentsAsAud(p.discountCents)}
                  </td>
                  <td className={cell}></td>
                </tr>
              ) : null}
              <tr className="font-bold" data-testid="profit-total" style={{ borderTop: "2px solid var(--jms-border)" }}>
                <td className="px-3 py-2">Total</td>
                <td className={cell}>{formatCentsAsAud(p.totalCostCents)}</td>
                <td className={cell}>{formatCentsAsAud(p.totalChargedCents)}</td>
                <td className={cell} style={{ color: p.profitCents < 0 ? "var(--jms-danger)" : "var(--jms-accent)" }}>
                  {formatCentsAsAud(p.profitCents)}
                </td>
                <td className={cell}>{p.totalCostCents > 0 ? pctText(p.markupPercent) : "—"}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p style={muted}>
          {!p.labourCostEstimated && trueLabourRateCents <= 0
            ? ""
            : trueLabourRateCents > 0
            ? `Labour on simple lines is costed at ${formatCentsAsAud(trueLabourRateCents)}/hr, your average labour cost from Cost of Ops. Itemised lines use their own cost rates.`
            : "Labour on simple lines is costed at the hourly rate on each line, because Cost of Ops has no labour set up. Add your staff there for the real labour cost."}
          {roundingCents !== 0 ? ` Includes ${formatCentsAsAud(roundingCents)} of rounding.` : ""} Unsaved changes are included. Ex GST.
        </p>
      </div>
    </ThemedPanel>
  );
}
