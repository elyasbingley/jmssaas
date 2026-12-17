const { sorts, initial } = require("./jobListModel");
const choices = {
  launch: ["Home", "Jobs", "Calendar"],
  mode: ["Day", "Week", "Month", "Year"],
  sort: sorts,
  start: [
    360, 390, 420, 450, 480, 510, 540, 570, 600, 630, 660, 690, 720, 750, 780,
    810, 840, 870, 900, 930, 960, 990, 1020,
  ],
  duration: [15, 30, 45, 60, 90, 120, 180, 240, 480],
  motion: ["System", "Reduced"],
  vibrate: ["On", "Off"],
};
const standard = {
  launch: "Home",
  mode: "Week",
  sort: initial.sort,
  start: 480,
  duration: 60,
  motion: "System",
  vibrate: "On",
};
function clean(value) {
  const result = { ...standard };
  for (const k of Object.keys(choices))
    if (choices[k].includes(value?.[k])) result[k] = value[k];
  if (result.start + result.duration > 1440) result.start = standard.start;
  return result;
}
async function loadPreferences(db) {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS beta_preferences(id INTEGER PRIMARY KEY CHECK(id=1), settings TEXT NOT NULL)",
  );
  const [row] = await db.getAll(
    "SELECT settings FROM beta_preferences WHERE id=1",
  );
  try {
    return clean(JSON.parse(row?.settings || "{}"));
  } catch {
    return { ...standard };
  }
}
async function savePreferences(db, input) {
  const result = clean(input);
  if (input.start + input.duration > 1440)
    throw Error("Visit ends after midnight");
  await db.execute(
    "INSERT OR REPLACE INTO beta_preferences(id,settings) VALUES(1,?)",
    [JSON.stringify(result)],
  );
  return result;
}
function visitDefaults(day, job, prefs = standard) {
  return { day, job, start: prefs.start, duration: prefs.duration };
}
function listDefaults(prefs = standard) {
  return { ...initial, sort: prefs.sort };
}
module.exports = {
  choices,
  standard,
  clean,
  loadPreferences,
  savePreferences,
  visitDefaults,
  listDefaults,
};
