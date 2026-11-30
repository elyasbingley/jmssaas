import { test } from "node:test";
import assert from "node:assert/strict";
import {
  billCostsByJob,
  billTotalsProblems,
  diffPriceList,
  guessPriceListColumns,
  matchJobByReference,
  parseDelimited,
  parsePriceCents,
  readPriceListRows,
} from "../src/suppliers.ts";

test("CSV: quotes, commas and line breaks inside quotes, CRLF, BOM", () => {
  const text = '﻿Item No,Description,Nett Price\r\nDP100,"Downpipe, 100mm ""round""",12.00\r\nBRK,"Bracket\nheavy",1.5\r\n\r\n';
  assert.deepEqual(parseDelimited(text), [
    ["Item No", "Description", "Nett Price"],
    ["DP100", 'Downpipe, 100mm "round"', "12.00"],
    ["BRK", "Bracket\nheavy", "1.5"],
  ]);
});

test("tab and semicolon separated files", () => {
  assert.deepEqual(parseDelimited("Code\tPrice\nA\t1"), [["Code", "Price"], ["A", "1"]]);
  assert.deepEqual(parseDelimited("Code;Price\nA;1,50"), [["Code", "Price"], ["A", "1,50"]]);
});

test("prices", () => {
  assert.equal(parsePriceCents("$1,234.50"), 123450);
  assert.equal(parsePriceCents(" 12 "), 1200);
  assert.equal(parsePriceCents("12.345"), 1235);
  assert.equal(parsePriceCents(9.99), 999);
  assert.equal(parsePriceCents("POA"), null);
  assert.equal(parsePriceCents("-5"), null);
  assert.equal(parsePriceCents(""), null);
});

test("guesses the header row and columns, preferring nett over RRP", () => {
  const rows = [
    ["Reece Price List", "", "", "", ""],
    ["Valid from 1 Jan 2027"],
    ["Product Code", "Product Description", "UOM", "RRP", "Nett Price"],
    ["DP100", "Downpipe", "m", "20.00", "12.00"],
  ];
  const { headerRow, columns } = guessPriceListColumns(rows);
  assert.equal(headerRow, 2);
  assert.deepEqual(columns, { code: "Product Code", cost: "Nett Price", unit: "UOM", description: "Product Description" });
});

test("uses the supplier's remembered columns when they're in the file", () => {
  const rows = [["Code", "Thing", "Each", "Buy"], ["A", "x", "ea", "1"]];
  const remembered = { code: "Code", description: "Thing", unit: "Each", cost: "Buy" };
  assert.deepEqual(guessPriceListColumns(rows, remembered), { headerRow: 0, columns: remembered });
});

test("reads rows: skips headings and bad prices, GST-inclusive prices are converted", () => {
  const rows = [
    ["Code", "Description", "Unit", "Price"],
    ["DP100", "Downpipe", "m", "$12.00"],
    ["", "GUTTERS", "", ""],
    ["GT1", "", "", "POA"],
    ["", "orphan", "", "5"],
    ["BRK", "", "ea", "1.10"],
  ];
  const cols = { code: "Code", description: "Description", unit: "Unit", cost: "Price" };
  const out = readPriceListRows(rows, 0, cols);
  assert.deepEqual(out.rows, [
    { code: "DP100", description: "Downpipe", unit: "m", cost_cents: 1200 },
    { code: "BRK", description: "BRK", unit: "ea", cost_cents: 110 },
  ]);
  assert.deepEqual(out.skipped, [
    { row: 4, reason: 'price "POA"' },
    { row: 5, reason: "no code" },
  ]);
  assert.equal(readPriceListRows(rows, 0, { ...cols, includes_gst: true }).rows[1].cost_cents, 100);
  assert.throws(() => readPriceListRows(rows, 0, { ...cols, code: "Nope" }), /columns/);
});

test("diff: new, changed (biggest first), unchanged, missing; last duplicate wins", () => {
  const existing = [
    { code: "A", description: "a", cost_cents: 1000, discontinued_at: null },
    { code: "B", description: "b", cost_cents: 1000, discontinued_at: null },
    { code: "C", description: "c", cost_cents: 500, discontinued_at: null },
    { code: "D", description: "d", cost_cents: 500, discontinued_at: null },
    { code: "E", description: "e", cost_cents: 500, discontinued_at: "2026-01-01" },
  ];
  const rows = [
    { code: "A", description: "a", unit: null, cost_cents: 1050 },
    { code: "B", description: "b", unit: null, cost_cents: 999 },
    { code: "B", description: "b", unit: null, cost_cents: 1200 },
    { code: "C", description: "c", unit: null, cost_cents: 500 },
    { code: "N", description: "n", unit: null, cost_cents: 100 },
  ];
  const d = diffPriceList(rows, existing);
  assert.deepEqual(d.added.map((r) => r.code), ["N"]);
  assert.deepEqual(d.changed.map((c) => [c.row.code, c.previous, c.changePercent]), [["B", 1000, 20], ["A", 1000, 5]]);
  assert.equal(d.unchanged, 1);
  assert.deepEqual(d.missing.map((m) => m.code), ["D"]);
});

test("job from a bill's order reference", () => {
  const jobs = [
    { id: "j12", number: "J012" },
    { id: "j120", number: "J120" },
    { id: "none", number: null },
  ];
  assert.equal(matchJobByReference("J012", jobs), "j12");
  assert.equal(matchJobByReference("Order: job #12 Castle Hill", jobs), "j12");
  assert.equal(matchJobByReference("J-120", jobs), "j120");
  assert.equal(matchJobByReference("PO 4471", jobs), null);
  assert.equal(matchJobByReference("J12 and J120", jobs), null); // two jobs: leave it to a person
  assert.equal(matchJobByReference(null, jobs), null);
});

test("bill totals checks", () => {
  const lines = [
    { line_total_cents: 8100, gst_applicable: true },
    { line_total_cents: 1900, gst_applicable: true },
  ];
  assert.deepEqual(billTotalsProblems({ subtotal_cents: 10000, gst_cents: 1000, total_cents: 11000 }, lines), []);
  const bad = billTotalsProblems({ subtotal_cents: 9000, gst_cents: 900, total_cents: 11000 }, lines);
  assert.equal(bad.length, 3);
  assert.match(bad[0], /lines add up to \$100\.00/);
  // a GST-free line
  assert.deepEqual(billTotalsProblems({ subtotal_cents: 10000, gst_cents: 810, total_cents: 10810 }, [lines[0], { line_total_cents: 1900, gst_applicable: false }]), []);
});

test("costs per job", () => {
  const m = billCostsByJob([
    { job_card_id: "a", line_total_cents: 100 },
    { job_card_id: "b", line_total_cents: 50 },
    { job_card_id: "a", line_total_cents: 25 },
    { job_card_id: null, line_total_cents: 999 },
  ]);
  assert.deepEqual([...m], [["a", 125], ["b", 50]]);
});
