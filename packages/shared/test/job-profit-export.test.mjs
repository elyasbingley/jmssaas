import { test } from "node:test";
import assert from "node:assert/strict";
import { computeLineItemUnitPriceCents } from "../src/money.ts";
import { buildJobExport, selectJobs } from "../src/job-profit-export.ts";

const job = (id, over = {}) => ({ id, number: id.toUpperCase(), title: `Job ${id}`, client_name: "Client", stage_id: "done", stage_name: "Completed", created_at: "2026-11-01T00:00:00Z", completed_at: null, ...over });
const inv = (id, jobId, over = {}) => ({ id, job_card_id: jobId, number: `INV-${id}`, status: "paid", issue_date: "2026-11-10", total_cents: 0, gst_cents: 0, membership_discount_cents: 0, amount_paid_cents: 0, ...over });
const legacy = (docId, over) => {
  const l = { doc_id: docId, description: "Work", quantity: 1, labour_rate_cents: 0, labour_hours: 0, material_cost_cents: 0, markup_percent: 0, gst_applicable: true, ...over };
  return { ...l, unit_price_cents: computeLineItemUnitPriceCents(l) };
};
const base = (over = {}) => ({
  jobs: [], invoices: [], invoiceLines: [], quotes: [], quoteLines: [], timesheetActivities: [],
  peopleNames: new Map([["p1", "Sam"], ["p2", "Alex"]]),
  costPerHourCentsByProfile: new Map([["p1", 4000], ["p2", 5000]]),
  averageLabourCostPerHourCents: 4500, breakEvenPerHourCents: 9000, billLines: [], targetMarginPercent: 30,
  now: "2026-12-14T00:00:00Z", ...over,
});
const all = { period: { kind: "all" }, stageIds: [], includeQuoted: false };
const shift = (profile, jobId, from, to) => ({ profile_id: profile, job_card_id: jobId, activity_type: "job", started_at: from, ended_at: to });

test("labour from timesheets: more hours worked than charged shows the shortfall", () => {
  // Charged 4 h at $100/h + $200 materials with no markup.
  const line = legacy("i1", { labour_rate_cents: 10000, labour_hours: 4, material_cost_cents: 20000 });
  const out = buildJobExport(base({
    jobs: [job("j1")],
    invoices: [inv("i1", "j1", { total_cents: 66000, gst_cents: 6000 })],
    invoiceLines: [line],
    // Sam 4 h, Alex 2 h = 6 h worked.
    timesheetActivities: [shift("p1", "j1", "2026-11-05T08:00:00Z", "2026-11-05T12:00:00Z"), shift("p2", "j1", "2026-11-05T08:00:00Z", "2026-11-05T10:00:00Z"), { ...shift("p1", "j1", "2026-11-05T12:00:00Z", "2026-11-05T13:00:00Z"), activity_type: "break" }],
  }), all);
  const r = out.rows[0];
  assert.equal(r.chargedCents, 60000);
  assert.equal(r.labour.chargedCents, 40000);
  assert.equal(r.materials.chargedCents, 20000);
  assert.equal(r.hoursCharged, 4);
  assert.equal(r.hoursWorked, 6);
  assert.equal(r.labourCostCents, 4 * 4000 + 2 * 5000);
  assert.equal(r.materialsCostCents, 20000);
  assert.equal(r.profitCents, 60000 - 26000 - 20000);
  assert.equal(r.underchargedLabourCents, 20000); // 2 h x $100
  assert.equal(r.labourChargedPerHourWorkedCents, Math.round(40000 / 6));
  assert.equal(r.status, "Below target"); // 23.3% margin
  assert.match(r.notes.join(" | "), /Worked 2 h more than charged \(about \$200\.00/);
  assert.match(r.notes.join(" | "), /under your break-even \$90\.00\/h/);
  assert.equal(out.labour.length, 2);
  assert.deepEqual(out.labour.map((l) => [l.personName, l.hours, l.costCents]), [["Sam", 4, 16000], ["Alex", 2, 10000]]);
  assert.equal(out.lines.length, 1);
  assert.equal(out.lines[0].lineTotalCents, 60000);
});

test("no timesheets: labour cost estimated from hours charged; supplier bills replace the materials estimate", () => {
  const line = legacy("i1", { labour_rate_cents: 10000, labour_hours: 2, material_cost_cents: 10000, markup_percent: 20 });
  const out = buildJobExport(base({
    jobs: [job("j1")],
    invoices: [inv("i1", "j1")],
    invoiceLines: [line],
    billLines: [{ job_card_id: "j1", line_total_cents: 15000 }],
  }), all);
  const r = out.rows[0];
  assert.equal(r.hasTimesheets, false);
  assert.equal(r.labourCostCents, 2 * 4500);
  assert.equal(r.materialsFromBills, true);
  assert.equal(r.materialsCostCents, 15000);
  assert.equal(r.chargedCents, 36000);
  assert.equal(r.profitCents, 36000 - 9000 - 15000);
  assert.match(r.notes.join(" | "), /No timesheet hours/);
  assert.doesNotMatch(r.notes.join(" | "), /No supplier bills/);
});

test("lost money, void invoices ignored, membership discount and waivers come off", () => {
  const line = legacy("i1", { material_cost_cents: 50000 });
  const callout = { ...legacy("i1", {}), unit_price_cents: 12000, waived_amount_cents: 12000 };
  const out = buildJobExport(base({
    jobs: [job("j1")],
    invoices: [inv("i1", "j1", { membership_discount_cents: 5500 }), inv("i0", "j1", { status: "void" })],
    invoiceLines: [line, callout, legacy("i0", { material_cost_cents: 999999 })],
    billLines: [{ job_card_id: "j1", line_total_cents: 60000 }],
  }), all);
  const r = out.rows[0];
  assert.equal(r.docNumbers, "INV-i1");
  assert.equal(r.discountCents, 12000 + 5000);
  assert.equal(r.chargedCents, 50000 + 12000 - 17000);
  assert.equal(r.status, "Lost money");
});

test("a typed-in price with no costs is flagged, not shown as 100% profit", () => {
  const out = buildJobExport(base({ jobs: [job("j1")], invoices: [inv("i1", "j1")], invoiceLines: [{ ...legacy("i1", {}), unit_price_cents: 68000 }] }), all);
  const r = out.rows[0];
  assert.equal(r.status, "Missing costs");
  assert.equal(r.other.chargedCents, 68000);
  assert.match(r.notes.join(" | "), /\$680\.00 of the price has no cost breakdown/);
  assert.equal(out.totals.missingCosts, 1);
});

test("filters: stage, last N, created and invoiced dates, quoted jobs", () => {
  const input = base({
    jobs: [job("a", { created_at: "2026-10-01T00:00:00Z", stage_id: "open" }), job("b", { created_at: "2026-11-01T00:00:00Z" }), job("c", { created_at: "2026-12-01T00:00:00Z" }), job("q", { created_at: "2026-12-05T00:00:00Z" })],
    invoices: [inv("ia", "a", { issue_date: "2026-10-03" }), inv("ib", "b", { issue_date: "2026-12-02" }), inv("ic", "c", { issue_date: "2026-12-03" })],
    quotes: [{ id: "qq", job_card_id: "q", number: "Q-1", status: "accepted", issue_date: "2026-12-05", total_cents: 0, gst_cents: 0, membership_discount_cents: 0 }],
  });
  const ids = (f) => selectJobs(input, { ...all, ...f }).map((j) => j.id).join(",");
  assert.equal(ids({}), "c,b,a");
  assert.equal(ids({ includeQuoted: true }), "q,c,b,a");
  assert.equal(ids({ stageIds: ["open"] }), "a");
  assert.equal(ids({ period: { kind: "last", count: 2 } }), "c,b");
  assert.equal(ids({ period: { kind: "created", from: "2026-11-01", to: "2026-11-30" } }), "b");
  // 2026-10-31T20:00Z is 1 Nov in Sydney.
  input.jobs[0].created_at = "2026-10-31T20:00:00Z";
  assert.equal(ids({ period: { kind: "created", from: "2026-11-01", to: "2026-11-30" } }), "b,a");
  input.jobs[0].created_at = "2026-10-01T00:00:00Z";
  assert.equal(ids({ period: { kind: "invoiced", from: "2026-12-01", to: "2026-12-31" } }), "c,b");
  const quoted = buildJobExport(input, { ...all, includeQuoted: true, period: { kind: "last", count: 1 } });
  assert.equal(quoted.rows[0].basis, "Quoted");
});
