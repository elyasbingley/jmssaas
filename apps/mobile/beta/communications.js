const {TRIGGER_GROUPS,TRIGGER_LABELS}=require("../lib/triggerCatalog.ts");
const {put,createJob}=require("./field");
const {key}=require("./schedule");
const channels=["SMS","WhatsApp","Messenger","Instagram","Email","Missed call"];
const canOpen=(role,page)=>page==="Channels"||role==="Owner"&&["Inbox","Google Posts","Blog Posts","Automation & Messaging"].includes(page);
let n=0;
const uid=()=>Date.now().toString(36)+"-"+(++n);
const replace=(list,item)=>[item,...list.filter(x=>x.id!==item.id)];
function seed(){
 const messages=[
 ["Email","Alex Reed","Roof leak after rain","Water is getting in above the kitchen. Can you inspect the tiled roof?","Kellyville"],
 ["Email","Jordan Lee","Gutter replacement","Please quote for new gutters and two downpipes.","Parramatta"],
 ["SMS","Casey Bell","Access","The side gate will be open tomorrow.","Penrith"],
 ["WhatsApp","Sam Jones","Repointing","Can we book a time to look at the ridge capping?","West Pennant Hills"],
 ["Messenger","Taylor Reed","Quote","Do you cover western Sydney?",""],
 ["Instagram","Riley Smith","Inspection","Can I get a roof inspection report?",""],
 ["Missed call","Morgan Lee","Missed call","Please return my call.",""]
 ].map(([channel,name,subject,body,suburb],i)=>({id:"sample"+i,channel,name,subject,body,suburb,address:channel==="Email"?name.split(" ")[0].toLowerCase()+"@example.invalid":"0491 570 15"+i,unread:true,status:"Queue",day:key()}));
 const rules=TRIGGER_GROUPS.flatMap(g=>g.keys.map(id=>({
  id,group:g.title,name:TRIGGER_LABELS[id],enabled:false,delay:"0",direction:"after",unit:"days",start:"18:00",end:"08:00",
  templates:["Email","SMS"].map(type=>({type,active:type==="Email",subject:TRIGGER_LABELS[id],body:"Hi {client_name}, "+TRIGGER_LABELS[id]+" for job {job_number}."+(id==="job_review_request"?" {google_review_link}":"")}))
 })));
 return {messages,rules,review:"",broadcasts:[],posts:["Google Posts","Blog Posts"].map(page=>({id:page,page,status:"Draft",title:"Roof inspection in Kellyville",description:"A look at the findings from a tiled roof inspection in Kellyville.",body:"During our Kellyville inspection we checked the roof tiles, flashing and ridge capping. Contact our team to book an inspection.",cta:"Call now",day:key()}))};
}
function matches(q,...values){return values.join(" ").toLowerCase().includes(q.trim().toLowerCase())}
function threads(messages,{job,filter="All",query="",unread=false}={}){
 const groups=new Map();
 for(const m of messages){
  if(job&&m.job!==job||filter!=="All"&&m.channel!==filter)continue;
  const id=m.channel+"|"+m.address.toLowerCase();
  if(!groups.has(id))groups.set(id,{id,name:m.name,address:m.address,channel:m.channel,items:[]});
  groups.get(id).items.push(m);
 }
 return [...groups.values()].filter(t=>(!unread||t.items.some(m=>m.unread))&&t.items.some(m=>matches(query,m.name,m.address,m.subject,m.body)));
}
function markRead(data,thread){
 const ids=new Set(thread.items.map(m=>m.id));
 return {...data,messages:data.messages.map(m=>ids.has(m.id)?{...m,unread:false}:m)};
}
function updateMessage(data,m){
 return {...data,messages:replace(data.messages,{...m,unread:false})};
}
function linked(data,m,job){
 return updateMessage(data,{...m,job,status:job?"Attached":"Queue"});
}
const save=(db,data)=>put(db,"comms18",data);
async function convert(db,data,m,form,role){
 if(m.job||!data.messages.some(x=>x.id===m.id&&!x.job))throw Error("Message already linked");
 return createJob(db,{...form,worker:role,stage:"Quote request"},async id=>{
  // Check the stored link inside the job transaction in case a stale editor retries.
  const [row]=await db.getAll("SELECT v FROM beta_local WHERE k=?",["comms18"]);
  const current=row?JSON.parse(row.v):data;
  const message=current.messages.find(x=>x.id===m.id);
  if(!message||message.job)throw Error("Message already linked");
  await save(db,linked(current,message,id));
 });
}
function timing(r){
 if(r.id==="maintenance_reminder")return "Interval set in Job Setup";
 if(r.id==="dormant_client_reengagement")return r.delay+" days without a job";
 return Number(r.delay)?r.delay+" "+r.unit+" "+r.direction:"Immediate";
}
function fill(body,values){
 return body.replace(/\{(\w+)\}/g,(tag,k)=>Object.prototype.hasOwnProperty.call(values,k)?String(values[k]):tag);
}
function validateRule(r){
 if(!/^\d{1,5}$/.test(r.delay))return "Enter a whole delay of zero or more.";
 if(![r.start,r.end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))return "Use HH:MM for quiet hours.";
 if(r.templates.some(t=>t.active&&(!t.body.trim()||t.type==="Email"&&!t.subject.trim())))return "Complete the active templates.";
 return "";
}
function validatePost(p){
 if(!p.body.trim())return "Enter post text.";
 if(p.page==="Google Posts")return p.body.length>1500?"Limit the caption to 1,500 characters.":"";
 if(!p.title.trim()||p.title.length>140||!p.description.trim()||p.description.length>320)return "Enter a title up to 140 characters and a snippet up to 320.";
 return "";
}
function broadcast(names,template,variable){
 if(!template.trim()||!names.length)throw Error("Choose recipients and a template.");
 return [...new Set(names)].map(name=>({name,body:fill(template,{client_name:name,detail:variable})}));
}
module.exports={seed,channels,uid,replace,canOpen,matches,threads,markRead,updateMessage,linked,save,convert,timing,fill,validateRule,validatePost,broadcast};
