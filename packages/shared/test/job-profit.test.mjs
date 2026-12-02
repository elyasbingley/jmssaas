import { test } from "node:test";
import assert from "node:assert/strict";
import { computeItemizedLinePricing, computeLineItemUnitPriceCents, calculateDocumentTotals } from "../src/money.ts";
import { quoteProfit, partMarginPercent } from "../src/job-profit.ts";

const legacy = (over) => {
  const item = { quantity: 1, labour_rate_cents: 0, labour_hours: 0, material_cost_cents: 0, markup_percent: 0, gst_applicable: true, ...over };
  return { ...item, unit_price_cents: computeLineItemUnitPriceCents(item) };
};

test("legacy line: labour at the true cost rate, the line's percentage split over labour and materials", () => {
  // 2 lines of 3 hrs at $90 charge + $50 material, 20% markup; true labour cost $45/hr.
  const line = legacy({ quantity: 2, labour_rate_cents: 9000, labour_hours: 3, material_cost_cents: 5000, markup_percent: 20 });
  const p = quoteProfit([line], { trueLabourRateCents: 4500 });
  assert.equal(p.labour.hours, 6);
  assert.equal(p.labour.costCents, 27000); // 6 h x $45
  assert.equal(p.labour.chargedCents, 64800); // 6 h x $90 x 1.2
  assert.equal(p.materials.costCents, 10000);
  assert.equal(p.materials.chargedCents, 12000);
  assert.equal(Math.round(partMarginPercent(p.materials) * 100) / 100, 16.67); // $20 profit on $120 charged
  assert.equal(p.totalChargedCents, calculateDocumentTotals([line]).subtotal_cents);
  assert.equal(p.profitCents, 76800 - 37000);
  assert.equal(p.labourCostEstimated, false);
});

test("legacy labour without Cost of Ops is costed at its own rate and flagged", () => {
  const p = quoteProfit([legacy({ labour_rate_cents: 9000, labour_hours: 2 })], { trueLabourRateCents: 0 });
  assert.equal(p.labour.costCents, 18000);
  assert.equal(p.labourCostEstimated, true);
});

test("itemised line uses its own breakdown; board adds up to the subtotal", () => {
  const item = {
    quantity: 70, pricing_model: "itemized", labour_hours: 0, labour_rate_cents: 0, markup_percent: 0, gst_applicable: true,
    crew: [{ worker_name: "A", cost_rate_cents: 5000, charge_out_rate_cents: 9500, hours: 17.5, sort_order: 0 }],
    materials: [{ description: "Capping", quantity: 77, unit_cost_cents: 1800, sort_order: 0 }],
    material_cost_cents: 0, material_margin_percent: 30, waste_percent: 5, contingency_percent: 0,
    is_subcontracted: true, subcontractor_cost_cents: 20000, subcontractor_margin_percent: 20,
  };
  item.unit_price_cents = computeItemizedLinePricing(item).unitPriceCents;
  const pricing = computeItemizedLinePricing(item);
  const p = quoteProfit([item], { trueLabourRateCents: 4500 });
  assert.equal(p.labour.costCents, 87500);
  assert.equal(p.labour.chargedCents, 166250);
  assert.equal(p.materials.costCents, pricing.materialCostCents);
  assert.equal(p.materials.chargedCents, pricing.materialChargeCents);
  assert.equal(p.subcontractors.costCents, 20000);
  assert.equal(p.subcontractors.chargedCents, 25000);
  assert.equal(p.labour.hours, 17.5);
  // unit price rounding lands in "other", so the total is the real subtotal
  assert.equal(p.totalChargedCents, calculateDocumentTotals([item]).subtotal_cents);
  assert.ok(Math.abs(p.other.chargedCents) < 70);
});

test("typed-in price with no costing is 'other'; unticked optional extras and waivers", () => {
  const callout = { ...legacy({}), unit_price_cents: 12000, waived_amount_cents: 12000 };
  const typed = { ...legacy({}), unit_price_cents: 30000 };
  const extra = { ...legacy({ material_cost_cents: 99900 }), is_optional: true, is_included: false };
  const p = quoteProfit([callout, typed, extra], { trueLabourRateCents: 4500, membershipDiscountCents: 1100 });
  assert.equal(p.other.chargedCents, 42000);
  assert.equal(p.materials.costCents, 0);
  assert.equal(p.discountCents, 12000 + 1000);
  assert.equal(p.totalChargedCents, 29000);
  assert.equal(p.profitCents, 29000);
});
