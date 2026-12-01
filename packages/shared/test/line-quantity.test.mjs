import { test } from "node:test";
import assert from "node:assert/strict";
import { computeItemizedLinePricing, scaleItemizedLineForQuantity } from "../src/money.ts";

// A "per metre" price book line: 1 m of ridge capping.
const perMetre = {
  quantity: 1,
  pricing_model: "itemized",
  labour_hours: 0,
  crew: [{ worker_name: "Tradie", cost_rate_cents: 5000, charge_out_rate_cents: 9500, hours: 0.25, sort_order: 0 }],
  materials: [{ description: "Ridge capping", quantity: 1.1, unit_cost_cents: 1800, sort_order: 0 }],
  material_cost_cents: 0,
  material_margin_percent: 30,
  waste_percent: 5,
  contingency_percent: 0,
  tip_fees_cents: 100,
  equipment_hire_cents: 0,
  travel_cost_cents: null,
  is_subcontracted: false,
  subcontractor_cost_cents: 0,
  subcontractor_margin_percent: null,
  labour_cost_rate_cents: null,
  labour_charge_out_rate_cents: null,
};

test("changing an itemised line's quantity scales its total, price each stays the same", () => {
  const one = computeItemizedLinePricing(perMetre);
  const seventy = { ...perMetre, ...scaleItemizedLineForQuantity(perMetre, 70), quantity: 70 };
  const p70 = computeItemizedLinePricing(seventy);
  assert.equal(seventy.crew[0].hours, 17.5);
  assert.equal(seventy.materials[0].quantity, 77);
  assert.equal(seventy.tip_fees_cents, 7000);
  assert.equal(seventy.travel_cost_cents, null);
  // within rounding of 70 x the one-metre price
  assert.ok(Math.abs(p70.totalChargeCents - one.totalChargeCents * 70) <= 70, `${p70.totalChargeCents} vs ${one.totalChargeCents * 70}`);
  assert.ok(Math.abs(p70.unitPriceCents - one.unitPriceCents) <= 1);
  // and back down
  const back = { ...seventy, ...scaleItemizedLineForQuantity(seventy, 1), quantity: 1 };
  assert.equal(back.crew[0].hours, 0.25);
  assert.equal(back.materials[0].quantity, 1.1);
});

test("a line with no crew or materials scales its hours and flat costs", () => {
  const flat = { ...perMetre, crew: [], materials: [], labour_hours: 2, material_cost_cents: 5000, subcontractor_cost_cents: 1000 };
  assert.deepEqual(scaleItemizedLineForQuantity(flat, 3), {
    labour_hours: 6,
    material_cost_cents: 15000,
    tip_fees_cents: 300,
    equipment_hire_cents: 0,
    travel_cost_cents: null,
    subcontractor_cost_cents: 3000,
  });
});

test("nothing to scale from a zero or blank quantity, or to one", () => {
  assert.deepEqual(scaleItemizedLineForQuantity({ ...perMetre, quantity: 0 }, 5), {});
  assert.deepEqual(scaleItemizedLineForQuantity(perMetre, 0), {});
  assert.deepEqual(scaleItemizedLineForQuantity(perMetre, Number.NaN), {});
  assert.deepEqual(scaleItemizedLineForQuantity(perMetre, 1), {});
});
