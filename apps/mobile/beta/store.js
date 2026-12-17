const {initVersions,allNotes}=require("./versions");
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
  await db.execute("CREATE TABLE IF NOT EXISTS beta_markup (job TEXT NOT NULL, uri TEXT NOT NULL, marks TEXT NOT NULL, PRIMARY KEY(job,uri))");
  await db.execute("CREATE TABLE IF NOT EXISTS beta_folders (id INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL REFERENCES beta_jobs(id), name TEXT NOT NULL COLLATE NOCASE, position INTEGER NOT NULL, UNIQUE(job,name))");
  await db.execute("CREATE TABLE IF NOT EXISTS beta_album (job TEXT NOT NULL, uri TEXT NOT NULL, folder INTEGER NOT NULL REFERENCES beta_folders(id), PRIMARY KEY(job,uri))");
  await initVersions(db);
  await require("./billing").initBilling(db);
  await require("./completion").initCompletion(db);
  for (const job of fixtures) await db.execute("INSERT OR IGNORE INTO beta_jobs VALUES (?,?,?,?,?)",job);
  await require("./field").initField(db);
  return require("./field").rows(db);
}
async function addNote(db, job, body) {
  if (!(await db.getAll("SELECT id FROM beta_jobs WHERE id=?",[job])).length || !body.trim() || body.length>4000) throw Error("Invalid trial note");
  await db.execute("INSERT INTO beta_notes(job,body) VALUES (?,?)",[job,body.trim()]);
}

const details = {
  B01: ["Roof leak assessment", "0491 570 006", "Max Webber Library, Alpha St", "2148"],
  B02: ["Cracked tile repair", "0491 570 156", "9 Ayres Grove", "2770"],
  B03: ["Gutter inspection", "0491 570 157", "Reserve 60, Vera St", "2147"]
};
function contact(job) {
  const [baseTitle, basePhone, street, postcode] = details[job.id] || [job.title||job.summary,job.phone||'',job.suburb,''];
  const title=job.title||baseTitle,phone=job.phone??basePhone;
  const address = !details[job.id]||job.suburb!==fixtures.find(x=>x[0]===job.id)?.[2]?job.suburb:street + ", " + job.suburb + " NSW " + postcode;
  return { title, phone, address, dial: "tel:" + phone.replace(/ /g,""),
    directions: "google.navigation:q=" + encodeURIComponent(address),
    map: "geo:0,0?q=" + encodeURIComponent(address) };
}
async function addPhoto(db,job,uri) {
  if (!(await db.getAll("SELECT id FROM beta_jobs WHERE id=?",[job])).length || !uri.startsWith("file:///")) throw Error("Invalid local photo");
  await db.execute("INSERT INTO beta_photos(job,uri) VALUES (?,?)",[job,uri]);
}
function allPhotos(db) { return db.getAll("SELECT p.*, a.folder, m.uri IS NOT NULL AS marked FROM beta_photos p LEFT JOIN beta_album a ON a.job=p.job AND a.uri=p.uri LEFT JOIN beta_markup m ON m.job=p.job AND m.uri=p.uri ORDER BY p.id DESC"); }
module.exports = { filename, initialise, addNote, allNotes, contact, addPhoto, allPhotos };

async function queuePhoto(db,job,uri) {
  if (!(await db.getAll("SELECT id FROM beta_jobs WHERE id=?",[job])).length || !uri.startsWith("file:///") || !uri.split("/").pop().startsWith("capture-"+job+"-")) throw Error("Invalid capture");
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
    await db.execute("DELETE FROM beta_markup WHERE job=? AND uri IN (SELECT uri FROM beta_review WHERE job=? AND decision='delete')",[job,job]);
    await db.execute("DELETE FROM beta_review WHERE job=?",[job]);
    await db.execute("COMMIT");
    return rows.filter(p=>p.decision==="delete").map(p=>p.uri);
  } catch(e) {
    await db.execute("ROLLBACK");
    throw e;
  }
}
Object.assign(module.exports,{queuePhoto,pending,decide,finish});

async function readMarks(db,job,uri){
  const [row]=await db.getAll("SELECT marks FROM beta_markup WHERE job=? AND uri=?",[job,uri]);
  return row?JSON.parse(row.marks):[];
}
async function writeMarks(db,job,uri,marks){
  if(!Array.isArray(marks))throw Error("Invalid marks");
  if(!marks.length)return db.execute("DELETE FROM beta_markup WHERE job=? AND uri=?",[job,uri]);
  const result=await db.execute("INSERT OR REPLACE INTO beta_markup(job,uri,marks) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM beta_photos WHERE job=? AND uri=? UNION ALL SELECT 1 FROM beta_review WHERE job=? AND uri=?)",[job,uri,JSON.stringify(marks),job,uri,job,uri]);
  if(result.changes!==1)throw Error("Photo missing");
}
function folders(db,job){
  return db.getAll("SELECT * FROM beta_folders WHERE job=? ORDER BY position,id",[job]);
}
async function folderName(db,job,id,name){
  name=name.trim();
  if(!name||name.length>48)throw Error("Invalid name");
  if(id==null)return db.execute("INSERT INTO beta_folders(job,name,position) SELECT ?,?,COALESCE(MAX(position),0)+1 FROM beta_folders WHERE job=?",[job,name,job]);
  const result=await db.execute("UPDATE beta_folders SET name=? WHERE job=? AND id=?",[name,job,id]);
  if(result.changes!==1)throw Error("Folder missing");
}
async function swap(db,job,a,b){
  const rows=await folders(db,job),left=rows.find(r=>r.id===a),right=rows.find(r=>r.id===b);
  if(!left||!right)throw Error("Folder missing");
  await db.execute("UPDATE beta_folders SET position=CASE WHEN id=? THEN ? ELSE ? END WHERE job=? AND id IN (?,?)",[a,right.position,left.position,job,a,b]);
}
async function move(db,job,uris,folder){
  if(!uris.length)return;
  await db.execute("BEGIN IMMEDIATE");
  try {
    if(folder!=null&&!(await folders(db,job)).some(f=>f.id===folder))throw Error("Folder missing");
    for(const uri of uris){
      if(folder==null)await db.execute("DELETE FROM beta_album WHERE job=? AND uri=?",[job,uri]);
      else {
        const result=await db.execute("INSERT OR REPLACE INTO beta_album(job,uri,folder) SELECT job,uri,? FROM beta_photos WHERE job=? AND uri=?",[folder,job,uri]);
        if(result.changes!==1)throw Error("Photo missing");
      }
    }
    await db.execute("COMMIT");
  } catch(e){await db.execute("ROLLBACK");throw e;}
}
Object.assign(module.exports,{readMarks,writeMarks,folders,folderName,swap,move});
