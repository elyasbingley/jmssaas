const {key,shift}=require("./schedule");
function inputTime(value){
 if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value))return NaN;
 const t=new Date(value.replace(" ","T")+":00");
 return stamp(+t)===value?+t:NaN;
}
function stamp(t){
 const d=new Date(t);
 return key(d)+" "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
}
function weekData({entries,role,local},from,now,math){
 const to=shift(from,6);
 const stored=entries.filter(e=>e.kind==="Timesheet"&&e.role===role);
 const start=local["clock"+role],current=local["activity"+role];
 if(start)stored.push({id:"shift",start,type:"Shift",source:"timer"});
 if(current)stored.push({id:"activity",start:current.start,type:current.name,job:current.job,source:"timer"});
 const rows=stored.map(e=>({...e,profile_id:role,activity_type:e.type.toLowerCase(),job_card_id:e.job,
    started_at:new Date(e.start).toISOString(),ended_at:e.end==null?null:new Date(e.end).toISOString(),
    edited_at:e.edited?e.created:null}));
 const activities=rows.filter(e=>e.type!=="Shift");
 const summaries=math.summariseShifts(rows.filter(e=>e.type==="Shift"),activities,{from,to},now);
 const ids=new Set(summaries.flatMap(s=>s.activities.map(a=>a.id)));
 const loose=activities.filter(a=>!ids.has(a.id)&&key(new Date(a.start))>=from&&key(new Date(a.start))<=to);
 const days=Array.from({length:7},(_,i)=>summaries.filter(s=>s.day===shift(from,i)).reduce((n,s)=>n+s.paidMinutes,0));
 return {summaries,loose,days,paid:days.reduce((a,b)=>a+b,0),jobs:summaries.reduce((n,s)=>n+s.minutesByType.job,0),breaks:summaries.reduce((n,s)=>n+s.breakMinutes,0)};
}
function seenIds(old,ids){return [...new Set([...old,...ids])].slice(-1000)}
module.exports={inputTime,stamp,weekData,seenIds};
