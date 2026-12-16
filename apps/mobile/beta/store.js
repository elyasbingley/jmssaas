// All tables are local SQLite tables in the beta sandbox. No sync connector.
const filename = "pixel-trial-v1.sqlite";
const fixtures = [
  ["B01", "Alex Sample", "Blacktown", "Quote request", "Check a ceiling stain after rain. Inspect the valley and quote the repair."],
  ["B02", "Sam Example", "Mount Druitt", "Accepted", "Replace two cracked roof tiles and check the ridge pointing."],
  ["B03", "Casey Demo", "Seven Hills", "Inspection", "Photograph gutters and flashing for an inspection report."]
];
async function initialise(db) {
  await db.execute("CREATE TABLE IF NOT EXISTS beta_jobs (id TEXT PRIMARY KEY, client TEXT NOT NULL, suburb TEXT NOT NULL, stage TEXT NOT NULL, summary TEXT NOT NULL)");
  await db.execute("CREATE TABLE IF NOT EXISTS beta_notes (id INTEGER PRIMARY KEY, job TEXT NOT NULL REFERENCES beta_jobs(id), body TEXT NOT NULL CHECK(length(trim(body)) > 0))");
  for (const job of fixtures) await db.execute("INSERT OR IGNORE INTO beta_jobs VALUES (?,?,?,?,?)",job);
  return db.getAll("SELECT * FROM beta_jobs ORDER BY id");
}
async function addNote(db, job, body) {
  if (!fixtures.some(row => row[0] === job) || !body.trim()) throw Error("Invalid trial note");
  await db.execute("INSERT INTO beta_notes(job,body) VALUES (?,?)",[job,body.trim()]);
}
function allNotes(db) { return db.getAll("SELECT * FROM beta_notes ORDER BY id DESC"); }
module.exports = { filename, initialise, addNote, allNotes };
