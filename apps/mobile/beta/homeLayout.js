const { key, timeline, clock, relative } = require("./schedule");
const { completed } = require("./completion");
const labels = {
  next: "Next visit",
  today: "Today’s schedule",
  business: "Business overview",
  pending: "Unfinished entries",
  jobs: "Practice jobs",
};
const defaults = {
  Owner: ["next", "business", "today", "pending", "jobs"],
  Technician: ["next", "today", "pending", "jobs"],
};
function normalise(input) {
  const out = { role: input?.role === "Technician" ? "Technician" : "Owner" };
  for (const role of Object.keys(defaults)) {
    const list = input?.[role];
    const clean = Array.isArray(list)
      ? [...new Set(list.filter((k) => defaults[role].includes(k)))]
      : [];
    out[role] = clean.length ? clean : [...defaults[role]];
  }
  return out;
}
async function loadHome(db) {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS beta_home (id INTEGER PRIMARY KEY CHECK(id=1), layout TEXT NOT NULL)",
  );
  const [row] = await db.getAll("SELECT layout FROM beta_home WHERE id=1");
  let input;
  try {
    input = JSON.parse(row?.layout || "{}");
  } catch {}
  return { layout: normalise(input), done: await completed(db) };
}
async function saveHome(db, input) {
  const layout = normalise(input);
  await db.execute("INSERT OR REPLACE INTO beta_home(id,layout) VALUES(1,?)", [
    JSON.stringify(layout),
  ]);
  return layout;
}
function adjust(list, key, step) {
  const result = list.slice();
  const index = result.indexOf(key);
  if (!step) {
    if (index < 0) result.push(key);
    else if (result.length > 1) result.splice(index, 1);
  } else if (index >= 0 && index + step >= 0 && index + step < list.length) {
    result.splice(index, 1);
    result.splice(index + step, 0, key);
  }
  return result;
}
function visits(date, jobs, done) {
  const today = key(date);
  const plan = timeline(jobs, today)
    .filter((v) => v.day >= today)
    .map((v) => ({
      ...v,
      time: clock(v.start),
      when: relative(v.day, today),
      finished: done.includes(v.job.id),
    }));
  const rows = plan.filter((v) => v.day === today);
  return {
    rows,
    next: plan.find((v) => !v.finished),
    finished: rows.filter((r) => r.finished).length,
  };
}
module.exports = {
  labels,
  defaults,
  normalise,
  loadHome,
  saveHome,
  adjust,
  visits,
};
