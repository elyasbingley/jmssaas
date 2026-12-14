// Quote profit board: what a quote (or one of its options) costs us and
// what we charge, split into labour, materials and subcontractors, and the
// profit on the job. All figures are ex GST.
//
// Costs:
// - Itemised lines: their own breakdown (crew cost rates, material costs
//   plus waste/contingency/allowances, subcontractor cost), as
//   computeItemizedLinePricing works it out.
// - Legacy lines: labour hours at the business's true labour cost per hour
//   (Cost of Ops), materials and subcontractor cost as entered. Without a
//   Cost of Ops labour rate, labour is costed at the line's own rate, the
//   same fallback Job Costing uses (labourCostEstimated says so).
//
// Charged: each part's share of the line price (a legacy line's markup
// applies to labour, materials and subcontractors alike). Anything in the
// line total that isn't explained by its parts (a price typed straight in,
// or rounding) is "other" with no cost against it, so the board always adds
// up to the quote's subtotal.

import { computeItemizedLinePricing, lineItemLabourCostCents, lineItemLabourHours } from "./money";
import type { LineItemInput } from "./types";

export interface ProfitPart {
  costCents: number;
  chargedCents: number;
}

export interface QuoteProfit {
  labour: ProfitPart & { hours: number };
  materials: ProfitPart;
  subcontractors: ProfitPart;
  other: ProfitPart;
  // Membership waivers on lines plus the quote's membership discount, ex GST.
  discountCents: number;
  totalCostCents: number;
  totalChargedCents: number;
  profitCents: number;
  // Profit as a % of the price.
  marginPercent: number;
  labourCostEstimated: boolean;
}

export type ProfitLine = Pick<
  LineItemInput,
  | "quantity"
  | "unit_price_cents"
  | "waived_amount_cents"
  | "gst_applicable"
  | "is_optional"
  | "is_included"
  | "pricing_model"
  | "labour_rate_cents"
  | "markup_percent"
  | "labour_hours"
  | "labour_cost_rate_cents"
  | "labour_charge_out_rate_cents"
  | "crew"
  | "material_cost_cents"
  | "materials"
  | "material_margin_percent"
  | "waste_percent"
  | "contingency_percent"
  | "tip_fees_cents"
  | "equipment_hire_cents"
  | "travel_cost_cents"
  | "is_subcontracted"
  | "subcontractor_cost_cents"
  | "subcontractor_margin_percent"
>;

const pct = (part: number, whole: number) => (whole !== 0 ? (part / whole) * 100 : 0);

export interface LineProfitParts {
  hours: number;
  labour: ProfitPart;
  materials: ProfitPart;
  subcontractors: ProfitPart;
  // Line price not explained by its parts (a typed-in price, rounding).
  other: ProfitPart;
  // quantity x unit price, before any membership waiver.
  lineChargedCents: number;
  waivedCents: number;
  labourCostEstimated: boolean;
}

// One line's cost and charge, split into labour, materials and
// subcontractors (see the header comment for how each is worked out).
export function lineProfitParts(item: ProfitLine, trueLabourRateCents: number): LineProfitParts {
  const q = Number(item.quantity) || 0;
  const lineChargedCents = Math.round(q * (Number(item.unit_price_cents) || 0));
  const hours = lineItemLabourHours(item);
  let labour: ProfitPart, materials: ProfitPart, subcontractors: ProfitPart;
  let labourCostEstimated = false;
  if (item.pricing_model === "itemized") {
    const p = computeItemizedLinePricing(item);
    labour = { costCents: p.labourCostCents, chargedCents: p.labourChargeCents };
    materials = { costCents: p.materialCostCents, chargedCents: p.materialChargeCents };
    subcontractors = { costCents: p.subcontractorCostCents, chargedCents: p.subcontractorChargeCents };
  } else {
    const markup = 1 + (Number(item.markup_percent) || 0) / 100;
    labour = { costCents: lineItemLabourCostCents(item, trueLabourRateCents), chargedCents: Math.round(q * item.labour_rate_cents * item.labour_hours * markup) };
    materials = { costCents: Math.round(q * item.material_cost_cents), chargedCents: Math.round(q * item.material_cost_cents * markup) };
    const sub = item.subcontractor_cost_cents ?? 0;
    subcontractors = { costCents: Math.round(q * sub), chargedCents: Math.round(q * sub * markup) };
    if (item.labour_hours > 0 && !(trueLabourRateCents > 0)) labourCostEstimated = true;
  }
  const partsCharged = labour.chargedCents + materials.chargedCents + subcontractors.chargedCents;
  return {
    hours,
    labour,
    materials,
    subcontractors,
    other: { costCents: 0, chargedCents: lineChargedCents - partsCharged },
    lineChargedCents,
    waivedCents: Number(item.waived_amount_cents) || 0,
    labourCostEstimated,
  };
}

export function quoteProfit(
  items: ProfitLine[],
  opts: { trueLabourRateCents: number; membershipDiscountCents?: number }
): QuoteProfit {
  const labour = { costCents: 0, chargedCents: 0, hours: 0 };
  const materials = { costCents: 0, chargedCents: 0 };
  const subcontractors = { costCents: 0, chargedCents: 0 };
  const other = { costCents: 0, chargedCents: 0 };
  let waivedCents = 0;
  let labourCostEstimated = false;
  let anyGst = false;

  for (const item of items) {
    if (item.is_optional && !item.is_included) continue;
    const parts = lineProfitParts(item, opts.trueLabourRateCents);
    waivedCents += parts.waivedCents;
    if (item.gst_applicable) anyGst = true;
    if (parts.labourCostEstimated) labourCostEstimated = true;
    labour.hours += parts.hours;
    labour.costCents += parts.labour.costCents;
    labour.chargedCents += parts.labour.chargedCents;
    materials.costCents += parts.materials.costCents;
    materials.chargedCents += parts.materials.chargedCents;
    subcontractors.costCents += parts.subcontractors.costCents;
    subcontractors.chargedCents += parts.subcontractors.chargedCents;
    other.chargedCents += parts.other.chargedCents;
  }

  // The membership discount comes off the GST-inclusive total.
  const docDiscount = opts.membershipDiscountCents ?? 0;
  const discountCents = waivedCents + (anyGst ? Math.round(docDiscount / 1.1) : docDiscount);

  const totalCostCents = labour.costCents + materials.costCents + subcontractors.costCents + other.costCents;
  const totalChargedCents = labour.chargedCents + materials.chargedCents + subcontractors.chargedCents + other.chargedCents - discountCents;
  const profitCents = totalChargedCents - totalCostCents;
  labour.hours = Math.round(labour.hours * 100) / 100;
  return {
    labour,
    materials,
    subcontractors,
    other,
    discountCents,
    totalCostCents,
    totalChargedCents,
    profitCents,
    marginPercent: pct(profitCents, totalChargedCents),
    labourCostEstimated,
  };
}

// Margin on a part: its profit as a % of what's charged for it.
export function partMarginPercent(part: ProfitPart): number {
  return pct(part.chargedCents - part.costCents, part.chargedCents);
}
