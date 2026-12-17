const {key}=require("./schedule");
const stages=["Quote request","Inspection","Accepted","In progress","Completed"];
async function initField(db){
 await db.execute("CREATE TABLE IF NOT EXISTS beta_entries(id INTEGER PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL,job TEXT,created TEXT NOT NULL,done INTEGER DEFAULT 0)");
 await db.execute("CREATE TABLE IF NOT EXISTS beta_fields(job TEXT PRIMARY KEY REFERENCES beta_jobs(id),phone TEXT,worker TEXT,title TEXT)");
 await db.execute("CREATE TABLE IF NOT EXISTS beta_local(k TEXT PRIMARY KEY,v TEXT NOT NULL)");
}
async function rows(db){
 return db.getAll("SELECT j.*,f.phone,f.title,COALESCE(f.worker,CASE WHEN j.id='B03' THEN 'Owner' ELSE 'Technician' END) AS worker FROM beta_jobs j LEFT JOIN beta_fields f ON f.job=j.id ORDER BY j.id");
}
async function createJob(db,{client,suburb,stage,title,phone,worker,summary}){
 if(!client.trim()||!title.trim()||!suburb.trim()||!stages.includes(stage)||!["Technician","Owner"].includes(worker))throw Error("Missing job details");
 await db.execute("BEGIN IMMEDIATE");
 try{
   const [r]=await db.getAll("SELECT MAX(CAST(substr(id,2) AS INTEGER)) AS last FROM beta_jobs");
   const id="B"+String((r.last||0)+1).padStart(2,"0");
   await db.execute("INSERT INTO beta_jobs VALUES(?,?,?,?,?)",[id,client.trim(),suburb.trim(),stage,summary.trim()||title.trim()]);
   await db.execute("INSERT INTO beta_fields VALUES(?,?,?,?)",[id,phone.trim(),worker,title.trim()]);
   await db.execute("COMMIT");return id;
 }catch(e){await db.execute("ROLLBACK");throw e}
}
async function record(db,kind,body,job=null){
 if(!body.trim())throw Error("Empty entry");
 await db.execute("INSERT INTO beta_entries(kind,body,job,created) VALUES(?,?,?,?)",[kind,body.trim(),job,new Date().toISOString()]);
}
async function put(db,k,v){
 await db.execute("INSERT OR REPLACE INTO beta_local VALUES(?,?)",[k,JSON.stringify(v)]);
}
async function snapshot(db){
 const local={};
 for(const row of await db.getAll("SELECT * FROM beta_local"))local[row.k]=JSON.parse(row.v);
 return {local,entries:require("./records").hydrate(await db.getAll("SELECT * FROM beta_entries ORDER BY id DESC"),local)};
}
async function activity(db,role,name){
 const k="activity"+role;
 const [r]=await db.getAll("SELECT v FROM beta_local WHERE k=?",[k]);
 const current=r&&JSON.parse(r.v);
 if(current)await record(db,"Timesheet",role+" · "+current.name+" · "+new Date(current.start).toLocaleString("en-AU")+" · "+Math.round((Date.now()-current.start)/60000)+" min");
 await put(db,k,name&&name!==current?.name?{name,start:Date.now()}:null);
}
async function punch(db,role,name){
 const k="clock"+role;
 await db.execute("BEGIN IMMEDIATE");
 try{
  const [r]=await db.getAll("SELECT v FROM beta_local WHERE k=?",[k]);
  const start=r&&JSON.parse(r.v);
  if(name&&!start)throw Error("Clock on first");
  if(start)await activity(db,role,name);
  if(!name){
  if(start)await record(db,"Timesheet",role+" · "+new Date(start).toLocaleString("en-AU")+" – "+new Date().toLocaleString("en-AU")+" · "+Math.round((Date.now()-start)/60000)+" min");
  await put(db,k,start?null:Date.now());}
  await db.execute("COMMIT");
 }catch(e){await db.execute("ROLLBACK");throw e}
}
function groups(jobs,done,role,now=new Date()){
 const day=key(now),minute=now.getHours()*60+now.getMinutes();
 const groups={today:[],mine:[],all:jobs};
 for(const name of stages)groups[name]=[];
 for(const j of jobs){
   const name=done.includes(j.id)?"Completed":j.stage;
   (groups[name]??=[]).push(j);
   if(j.visits.some(v=>v.day===day))groups.today.push(j);
   if(j.worker===role&&j.visits.some(v=>v.day>day||(v.day===day&&v.start+v.duration>minute)))groups.mine.push(j);
 }
 return groups;
}
module.exports={initField,createJob,record,rows,put,snapshot,punch,stages,groups};