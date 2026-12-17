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
  await db.execute("CREATE TABLE IF NOT EXISTS beta_photos (id INTEGER PRIMARY KEY, job TEXT NOT NULL REFERENCES beta_jobs(id), uri TEXT NOT NULL UNIQUE)");
  for (const job of fixtures) await db.execute("INSERT OR IGNORE INTO beta_jobs VALUES (?,?,?,?,?)",job);
  return db.getAll("SELECT * FROM beta_jobs ORDER BY id");
}
async function addNote(db, job, body) {
  if (!fixtures.some(row => row[0] === job) || !body.trim()) throw Error("Invalid trial note");
  await db.execute("INSERT INTO beta_notes(job,body) VALUES (?,?)",[job,body.trim()]);
}
function allNotes(db) { return db.getAll("SELECT * FROM beta_notes ORDER BY id DESC"); }
const details = {
  B01: ["Roof leak assessment", "0491 570 006", "Max Webber Library, Alpha St", "2148"],
  B02: ["Cracked tile repair", "0491 570 156", "9 Ayres Grove", "2770"],
  B03: ["Gutter inspection", "0491 570 157", "Reserve 60, Vera St", "2147"]
};
function contact(job) {
  const [title, phone, street, postcode] = details[job.id];
  const address = street + ", " + job.suburb + " NSW " + postcode;
  return { title, phone, address, dial: "tel:" + phone.replace(/ /g,""),
    directions: "google.navigation:q=" + encodeURIComponent(address),
    map: "geo:0,0?q=" + encodeURIComponent(address) };
}
async function addPhoto(db,job,uri) {
  if (!fixtures.some(row => row[0] === job) || !uri.startsWith("file:///")) throw Error("Invalid local photo");
  await db.execute("INSERT INTO beta_photos(job,uri) VALUES (?,?)",[job,uri]);
}
function allPhotos(db) { return db.getAll("SELECT * FROM beta_photos ORDER BY id DESC"); }
module.exports = { filename, initialise, addNote, allNotes, contact, addPhoto, allPhotos };
