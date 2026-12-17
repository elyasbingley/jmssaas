const {put}=require("./field");
const {key,local}=require("./schedule");

function hydrate(entries,settings){
 return entries.map(e=>{
  const data=settings["entry:"+e.id]||{};
  return {...data,...e,status:e.done?"Done":data.status==="Done"?"To do":data.status||"To do"};
 }).filter(e=>!e.archived);
}
function clients(jobs,entries,contact){
 const list=entries.filter(e=>e.kind==="Client").map(e=>({...e}));
 for(const j of jobs){
   if(list.some(c=>c.body===j.client))continue;
   const info=contact(j);
   list.push({kind:"Client",body:j.client,phone:info.phone,address:info.address});
 }
 return list.sort((a,b)=>a.body.localeCompare(b.body));
}
function validate(d){
 if(!d.body?.trim())return "Enter a name or title";
 if(d.kind==="Task"){
   for(const day of [d.start,d.due])if(day&&(!/^\d{4}-\d{2}-\d{2}$/.test(day)||key(local(day))!==day))return "Use a valid date in YYYY-MM-DD format";
   if(d.start&&d.due&&d.start>d.due)return "Due date must follow the start";
 }
 return "";
}
async function saveEntry(db,d,original){
 const error=validate(d);
 if(error)throw Error(error);
 const title=d.body.trim(),done=Number(d.status==="Done");
 await db.execute("BEGIN IMMEDIATE");
 try{
   let id=d.id;
   if(id){
     const changed=await db.execute("UPDATE beta_entries SET body=?,job=?,done=? WHERE id=? AND kind=?",[title,d.job||null,done,id,d.kind]);
     if(!changed.changes)throw Error("Record missing");
   }else{
     const result=await db.execute("INSERT INTO beta_entries(kind,body,job,created,done) VALUES(?,?,?,?,?)",[d.kind,title,d.job||null,new Date().toISOString(),done]);
     id=result.lastInsertRowId??result.lastInsertRowid;
   }
   if(d.kind==="Client"&&original){
     await db.execute("UPDATE beta_jobs SET client=? WHERE client=?",[title,original]);
     await db.execute("INSERT INTO beta_fields(job,phone,worker) SELECT id,?,CASE WHEN id='B03' THEN 'Owner' ELSE 'Technician' END FROM beta_jobs WHERE client=? ON CONFLICT(job) DO UPDATE SET phone=excluded.phone",[d.phone||"",title]);
   }
   await put(db,"entry:"+id,{...d,id,body:title,updated:new Date().toISOString()});
   await db.execute("COMMIT");return id;
 }catch(e){await db.execute("ROLLBACK");throw e}
}
async function editJob(db,j){
 if(!j.title.trim()||!j.suburb.trim())throw Error("Missing details");
 await db.execute("BEGIN IMMEDIATE");
 try{
  const r=await db.execute("UPDATE beta_jobs SET summary=?,suburb=?,stage=? WHERE id=?",[j.summary,j.suburb,j.stage,j.id]);
  if(!r.changes)throw Error("Missing job");
  await db.execute("INSERT INTO beta_fields(job,title,phone,worker) VALUES(?,?,?,?) ON CONFLICT(job) DO UPDATE SET title=excluded.title,worker=excluded.worker",[j.id,j.title,j.phone,j.worker]);
  await put(db,"job:"+j.id,j.extra||{});
  await db.execute("COMMIT");
 }catch(e){await db.execute("ROLLBACK");throw e}
}
function links(text=""){return [...text.matchAll(/\[\[([^\]]+)\]\]/g)].map(m=>m[1].trim())}
function tags(text=""){return [...new Set([...text.matchAll(/(?:^|\s)#([\p{L}\d_-]+)/gu)].map(m=>m[1].toLowerCase()))]}
function margin(x){
 const n=k=>Math.round(Number(x[k]||0)*100);
 return (n("charged")-n("labour")-n("materials"))/100;
}
module.exports={hydrate,clients,saveEntry,editJob,validate,links,tags,margin};

function measure(d){
 const read=k=>Number(d[k]||0);
 if(d.kind==="Concrete"){
   const v=read("Length")*read("Width")*read("Depth")*(1+read("Waste")/100);
   return v.toFixed(3)+" m³  ·  "+Math.ceil(v*108)+" bags";
 }
 if(d.kind==="Roof area")return (read("Length")*read("Width")/Math.cos(read("Pitch")*Math.PI/180)).toFixed(2)+" m²";
 if(d.kind==="Linear runs")return (d.items||[]).reduce((n,r)=>n+Number(r.qty||0),0).toFixed(2)+" m";
 return "";
}
module.exports.measure=measure;
