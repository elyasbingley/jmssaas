const modes = ["Optional", "Remind", "Required"];
async function initCompletion(db) {
  const constraint = "TEXT NOT NULL CHECK";
  await db.execute(
    "CREATE TABLE IF NOT EXISTS beta_rules (id INTEGER PRIMARY KEY CHECK(id=1), photos " +
      constraint +
      "(photos IN ('Optional','Remind','Required')), notes " +
      constraint +
      "(notes IN ('Optional','Remind','Required')))",
  );
  await db.execute(
    "INSERT OR IGNORE INTO beta_rules VALUES (1,'Remind','Remind')",
  );
  await db.execute(
    "CREATE TABLE IF NOT EXISTS beta_completed (job TEXT PRIMARY KEY REFERENCES beta_jobs(id), finished INTEGER NOT NULL)",
  );
}
async function rulesForJobs(db) {
  const [rules] = await db.getAll(
    "SELECT photos,notes FROM beta_rules WHERE id=1",
  );
  return rules;
}
async function saveRules(db, { photos, notes }) {
  if (!modes.includes(photos) || !modes.includes(notes))
    throw Error("Invalid option");
  await db.execute("UPDATE beta_rules SET photos=?,notes=? WHERE id=1", [
    photos,
    notes,
  ]);
}
function assess(rules, counts) {
  const missing = ["photos", "notes"].filter((k) => !counts[k]);
  return {
    blocked: missing.some((k) => rules[k] === "Required"),
    warn: missing.some((k) => rules[k] === "Remind"),
  };
}
async function completed(db) {
  return (await db.getAll("SELECT job FROM beta_completed")).map((r) => r.job);
}
async function finish(db, job, confirmReminder = false) {
  // Check the current settings and saved evidence in the same statement as the write.
  const result = await db.execute(
    `INSERT OR IGNORE INTO beta_completed(job,finished)
 SELECT j.id,? FROM beta_jobs j CROSS JOIN beta_rules r WHERE j.id=?
 AND (r.photos='Optional' OR (r.photos='Remind' AND ?=1) OR EXISTS(SELECT 1 FROM beta_photos WHERE job=j.id))
 AND (r.notes='Optional' OR (r.notes='Remind' AND ?=1) OR EXISTS(SELECT 1 FROM beta_notes WHERE job=j.id))`,
    [
      Date.now(),
      job,
      Number(confirmReminder === true),
      Number(confirmReminder === true),
    ],
  );
  if (result.changes !== 1) throw Error("Check job status and requirements");
}
async function reopen(db, job) {
  await db.execute("DELETE FROM beta_completed WHERE job=?", [job]);
}
module.exports = {
  modes,
  initCompletion,
  rulesForJobs,
  saveRules,
  assess,
  completed,
  finish,
  reopen,
};

// More has no selected job. Only evaluate a checklist when it is opened.
function panelState(settingsOnly, page, rules, counts) {
  const settings = settingsOnly && page === "settings";
  const check = !settingsOnly && page === "check";
  return {
    settings,
    visible: settings || check,
    ...(check ? assess(rules, counts) : { blocked: false, warn: false }),
  };
}
module.exports.panelState = panelState;
