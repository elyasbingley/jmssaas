const pad = (n) => String(n).padStart(2, "0");
function key(d = new Date()) {
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function local(day) {
  return new Date(day + "T12:00:00");
}
function shift(day, delta) {
  const d = local(day);
  d.setDate(d.getDate() + delta);
  return key(d);
}
function month(day, delta) {
  const d = local(day),
    date = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + delta);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(date, last));
  return key(d);
}
function range(day, mode) {
  const start = mode === "Month" ? day.slice(0, 8) + "01" : day;
  const monday = shift(start, -((local(start).getDay() + 6) % 7));
  return Array.from({ length: mode === "Month" ? 42 : 7 }, (_, i) =>
    shift(monday, i),
  );
}
function label(day) {
  return local(day).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
function relative(day, today) {
  return day === today
    ? "Today"
    : day === shift(today, 1)
      ? "Tomorrow"
      : label(day);
}
function clock(n) {
  return (
    (Math.floor(n / 60) % 12 || 12) +
    ":" +
    pad(n % 60) +
    (n < 720 || n === 1440 ? " am" : " pm")
  );
}
function seed(today) {
  return ["B01", "B02", "B03"].map((job, i) => ({
    job,
    day: i === 2 ? shift(today, 1) : today,
    start: i === 1 ? 660 : 480,
    duration: 60,
  }));
}
function byDate(a, b) {
  return (
    a.day.localeCompare(b.day) || a.start - b.start || (a.id || 0) - (b.id || 0)
  );
}
function timeline(jobs, today) {
  const sample = seed(today);
  return jobs
    .flatMap((job) =>
      (job.visits ?? sample.filter((v) => v.job === job.id)).map((v) => ({
        ...v,
        job,
      })),
    )
    .sort(byDate);
}
function conflicts(rows, v) {
  return rows.filter(
    (r) =>
      r.id !== v.id &&
      r.day === v.day &&
      v.start < r.start + r.duration &&
      r.start < v.start + v.duration,
  );
}
async function loadSchedule(db, today = key()) {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS beta_visits(id INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL REFERENCES beta_jobs(id),day TEXT NOT NULL,start INTEGER NOT NULL,duration INTEGER NOT NULL,removed INTEGER NOT NULL DEFAULT 0)",
  );
  await db.execute("CREATE TABLE IF NOT EXISTS beta_events(id INTEGER PRIMARY KEY AUTOINCREMENT,body TEXT NOT NULL)");
  // Keep removed rows so clearing every visit never causes a reseed.
  const values = seed(today).flatMap((v) => [
    v.job,
    v.day,
    v.start,
    v.duration,
  ]);
  await db.execute(
    "WITH sample(job,day,start,duration) AS (VALUES (?,?,?,?),(?,?,?,?),(?,?,?,?)) INSERT INTO beta_visits(job,day,start,duration) SELECT * FROM sample WHERE NOT EXISTS(SELECT 1 FROM beta_visits)",
    values,
  );
  return db.getAll(
    "SELECT id,job,day,start,duration FROM beta_visits WHERE removed=0 ORDER BY day,start,id",
  );
}
function attach(jobs, rows) {
  return jobs.map((j) => ({
    ...j,
    visits: rows.filter((v) => v.job === j.id).sort(byDate),
  }));
}
async function writeVisit(db, v, remove = false) {
  const { id, job, day, start, duration } = v;
  if (
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    key(local(day)) !== day ||
    !Number.isInteger(start) ||
    !Number.isInteger(duration) ||
    start < 0 ||
    duration < 15 ||
    start + duration > 1440 ||
    start % 15 ||
    duration % 15
  )
    throw Error("Invalid time");
  if (id != null && (!Number.isSafeInteger(id) || id < 1))
    throw Error("Invalid visit");
  const result = remove
    ? await db.execute(
        "UPDATE beta_visits SET removed=1 WHERE id=? AND job=? AND removed=0",
        [id, job],
      )
    : id != null
      ? await db.execute(
          "UPDATE beta_visits SET day=?,start=?,duration=? WHERE id=? AND job=? AND removed=0",
          [day, start, duration, id, job],
        )
      : await db.execute(
          "INSERT INTO beta_visits(job,day,start,duration) SELECT id,?,?,? FROM beta_jobs WHERE id=?",
          [day, start, duration, job],
        );
  if (result.changes !== 1) throw Error("Visit unavailable");
  return id ?? result.lastInsertRowId ?? result.lastInsertRowid;
}
async function events(db){
 const rows=await db.getAll("SELECT id,body FROM beta_events");
 return rows.map(r=>({...JSON.parse(r.body),event:true,id:-r.id}));
}
async function writeEvent(db,v,remove){
 const {id,day,start,duration,title,location="",description="",guests="",task=null,allDay=false}=v;
 if(!title.trim()||key(local(day))!==day||!Number.isInteger(start)||!Number.isInteger(duration)||start<0||duration<1||start+duration>1440)throw Error("Invalid event");
 const body=JSON.stringify({day,start,duration,title,location,description,guests,task,allDay});
 const result=remove?await db.execute("DELETE FROM beta_events WHERE id=?",[-id]):
  id?await db.execute("UPDATE beta_events SET body=? WHERE id=?",[body,-id]):
  await db.execute("INSERT INTO beta_events(body) VALUES(?)",[body]);
 if(result.changes!==1)throw Error("Missing event");
 return id??-(result.lastInsertRowId??result.lastInsertRowid);
}
module.exports = {
  events,writeEvent,
  key,
  local,
  shift,
  month,
  range,
  label,
  relative,
  clock,
  seed,
  byDate,
  timeline,
  conflicts,
  loadSchedule,
  attach,
  writeVisit,
};
