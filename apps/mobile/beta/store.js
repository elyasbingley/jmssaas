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
  await db.execute("CREATE TABLE IF NOT EXISTS beta_review (id INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL REFERENCES beta_jobs(id), uri TEXT NOT NULL UNIQUE, decision TEXT CHECK(decision IN ('keep','delete')))");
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

async function queuePhoto(db,job,uri) {
  if (!fixtures.some(row=>row[0]===job) || !uri.startsWith("file:///") || !uri.split("/").pop().startsWith("capture-"+job+"-")) throw Error("Invalid capture");
  return db.execute("INSERT INTO beta_review(job,uri) VALUES (?,?)",[job,uri]);
}
function pending(db) {
  return db.getAll("SELECT * FROM beta_review ORDER BY id");
}
async function decide(db,job,id,choice) {
  if(!["keep","delete"].includes(choice)) throw Error("Invalid decision");
  const r=await db.execute("UPDATE beta_review SET decision=? WHERE id=? AND job=?",[choice,id,job]);
  if(r.changes!==1) throw Error("Missing photo");
}
async function finish(db,job,expected) {
  await db.execute("BEGIN IMMEDIATE");
  try {
    const rows=(await pending(db)).filter(row=>row.job===job);
    if(!rows.length || rows.length!==expected.length || rows.some((p,i)=>!p.decision || p.id!==expected[i].id || p.decision!==expected[i].decision)) throw Error("Review incomplete");
    for(const p of rows) if(p.decision==="keep") await addPhoto(db,job,p.uri);
    await db.execute("DELETE FROM beta_review WHERE job=?",[job]);
    await db.execute("COMMIT");
    return rows.filter(p=>p.decision==="delete").map(p=>p.uri);
  } catch(e) {
    await db.execute("ROLLBACK");
    throw e;
  }
}
Object.assign(module.exports,{queuePhoto,pending,decide,finish});
