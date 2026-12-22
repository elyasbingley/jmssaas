import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutCalendarDay, moveCalendarEvent } from "../src/calendar-grid.ts";

const ev = (s, e, x = {}) => ({ start_at: new Date(s).toISOString(), end_at: new Date(e).toISOString(), all_day: false, ...x });
const at = (iso) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const nine = ev("2026-12-22T09:00", "2026-12-22T10:30");

test("snaps to every quarter hour and keeps the length", () => {
  for (const [delta, want] of [[-180, "6:00"], [-165, "6:15"], [-150, "6:30"], [-135, "6:45"], [-120, "7:00"], [22, "9:15"], [23, "9:30"]]) {
    const m = moveCalendarEvent(nine, 0, delta);
    assert.equal(at(m.start_at), `12/22 ${want}`);
    assert.equal(new Date(m.end_at) - new Date(m.start_at), 90 * 60_000);
  }
});

test("a wobble is not a move, and stays inside the day", () => {
  assert.equal(moveCalendarEvent(nine, 0, 5), null);
  assert.equal(at(moveCalendarEvent(nine, 0, -9999).start_at), "12/22 0:00");
  assert.equal(at(moveCalendarEvent(nine, 0, 9999).start_at), "12/22 23:45");
});

test("moves across days and months; a level drag keeps an off-grid time", () => {
  assert.equal(at(moveCalendarEvent(nine, 10, 0).start_at), "1/1 9:00");
  assert.equal(at(moveCalendarEvent(ev("2026-12-22T09:07", "2026-12-22T10:00"), 1, 3).start_at), "12/23 9:07");
});

test("daylight saving: dropping on 9 AM means 9 AM, and draws there", () => {
  const sat = ev("2026-10-03T09:00", "2026-10-03T10:00");
  const m = moveCalendarEvent(sat, 1, 0);
  assert.equal(at(m.start_at), "10/4 9:00");
  const [b] = layoutCalendarDay(new Date(2026, 9, 4), [{ ...m, all_day: false }]);
  assert.deepEqual([b.startMin, b.endMin], [540, 600]);
});

test("layout: overlaps share width, overnight shows on both days, all-day is left out", () => {
  const d = new Date(2026, 11, 22);
  const blocks = layoutCalendarDay(d, [nine, ev("2026-12-22T10:00", "2026-12-22T11:00"), ev("2026-12-22T11:00", "2026-12-22T12:00"), ev("2026-12-22T00:00", "2026-12-23T00:00", { all_day: true })]);
  assert.deepEqual(blocks.map((b) => [b.column, b.totalColumns]), [[0, 2], [1, 2], [0, 1]]);
  const night = ev("2026-12-22T22:00", "2026-12-23T07:00");
  assert.deepEqual([d, new Date(2026, 11, 23)].map((x) => layoutCalendarDay(x, [night]).map((b) => [b.startMin, b.endMin])), [[[1320, 1440]], [[0, 420]]]);
});
