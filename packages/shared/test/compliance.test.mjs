import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareCompliance,
  complianceDaysLeft,
  complianceDocTypeLabel,
  complianceStatus,
  complianceStatusText,
  complianceToday,
  expiredStaffTickets,
} from "../src/compliance.ts";

test("days left counts whole calendar days, across months and daylight saving", () => {
  assert.equal(complianceDaysLeft("2026-12-01", "2026-11-30"), 1);
  assert.equal(complianceDaysLeft("2026-11-30", "2026-11-30"), 0);
  assert.equal(complianceDaysLeft("2026-11-27", "2026-11-30"), -3);
  assert.equal(complianceDaysLeft("2027-04-10", "2027-04-01"), 9); // daylight saving ends 4 April
});

test("status uses the alert stages: expired after the date, 7 and 60 days", () => {
  const today = "2026-11-30";
  assert.deepEqual(complianceStatus(null, today), { status: "no_expiry", daysLeft: null });
  assert.equal(complianceStatus("2026-11-29", today).status, "expired");
  assert.equal(complianceStatus("2026-11-30", today).status, "due_soon"); // last valid day
  assert.equal(complianceStatus("2026-12-07", today).status, "due_soon");
  assert.equal(complianceStatus("2026-12-08", today).status, "due");
  assert.equal(complianceStatus("2027-01-29", today).status, "due");
  assert.equal(complianceStatus("2027-01-30", today).status, "current");
});

test("status text", () => {
  const today = "2026-11-30";
  assert.equal(complianceStatusText(null, today), "No expiry");
  assert.equal(complianceStatusText("2026-11-27", today), "Expired 3 days ago");
  assert.equal(complianceStatusText("2026-11-29", today), "Expired yesterday");
  assert.equal(complianceStatusText("2026-11-30", today), "Expires today");
  assert.equal(complianceStatusText("2026-12-01", today), "Expires tomorrow");
  assert.equal(complianceStatusText("2026-12-12", today), "Expires in 12 days");
});

test("today is Sydney's date", () => {
  // 2026-11-30 14:30 UTC is 1:30am on 1 December in Sydney (AEDT, +11)
  assert.equal(complianceToday(new Date("2026-11-30T14:30:00Z")), "2026-12-01");
  assert.equal(complianceToday(new Date("2026-11-30T12:30:00Z")), "2026-11-30");
});

test("doc type labels, with Other for anything unknown", () => {
  assert.equal(complianceDocTypeLabel("company", "public_liability"), "Public liability insurance");
  assert.equal(complianceDocTypeLabel("staff", "white_card"), "White Card (construction induction)");
  assert.equal(complianceDocTypeLabel("vehicle", "nonsense"), "Other");
});

test("expired staff tickets per person, ignoring renewed, company and current ones", () => {
  const today = "2026-11-30";
  const docs = [
    { category: "staff", profile_id: "tess", title: "First aid", expiry_date: "2026-11-01", archived_at: null },
    { category: "staff", profile_id: "tess", title: "White Card", expiry_date: "2026-10-01", archived_at: null },
    { category: "staff", profile_id: "tess", title: "Old heights", expiry_date: "2026-01-01", archived_at: "2026-01-02T00:00:00Z" },
    { category: "staff", profile_id: "tom", title: "Licence", expiry_date: "2026-11-30", archived_at: null },
    { category: "staff", profile_id: "tom", title: "No expiry", expiry_date: null, archived_at: null },
    { category: "company", profile_id: null, title: "PL", expiry_date: "2026-01-01", archived_at: null },
  ];
  const out = expiredStaffTickets(docs, today);
  assert.deepEqual([...out.entries()], [["tess", ["First aid", "White Card"]]]);
});

test("sort: soonest expiry first, no expiry last", () => {
  const list = [
    { title: "B", expiry_date: null },
    { title: "A", expiry_date: "2027-01-01" },
    { title: "C", expiry_date: "2026-01-01" },
    { title: "A", expiry_date: null },
  ].sort(compareCompliance);
  assert.deepEqual(list.map((d) => `${d.title}${d.expiry_date ?? ""}`), ["C2026-01-01", "A2027-01-01", "A", "B"]);
});
