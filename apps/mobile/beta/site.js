const reportTools=require("../../../packages/shared/src/reports.ts");
const {isAnswered}=reportTools;
const {key,local,shift}=require("./schedule");
const {put}=require("./field");
let serial=0;
const uid=()=>Date.now().toString(36)+"-"+(++serial);
const freshField=(type,label="",required=false)=>({id:uid(),type,label,required,action:type==="pass_fail"});
const freshSection=(name="",fields=[])=>({id:uid(),name,fields});
const trades=["Plumber","Roofer","Electrician","HVAC","Painter","Carpenter","Plasterer","Cleaner","Other"];
const types=["Public Liability","Workers Comp","Trade Licence","White Card","Safety Induction","Other"];
function seedSite(){
 const template=(id,title,group,swms,...fields)=>({id,title,category:"Site documents",group,active:true,swms,sections:[freshSection("Site details",fields)]});
 return {templates:[
  template("inspection","Roof inspection","Inspections",false,freshField("pass_fail","Roof condition",true),freshField("photo","Site photos"),freshField("meter_reading","Moisture reading"),freshField("long_text","Findings",true)),
  template("certificate","Completion certificate","Certificates",false,freshField("text","Work completed",true),freshField("signature","Client acceptance",true)),
  template("swms","SWMS sign-off","Safety",true,freshField("risk_matrix","Hazard register",true),freshField("long_text","Site instructions"))
 ],reports:[],orders:[],companies:[{id:"sample",name:"Sample Roof Crew",tier:1,trades:["Roofer"],terms:"30",contacts:[{id:"contact",name:"Sam",primary:true}],docs:[]}]};
}
function replace(rows,row){return [row,...rows.filter(x=>x.id!==row.id)]}
function move(list,i,step){
 const copy=list.slice(),to=i+step;
 if(to>=0&&to<copy.length)copy.splice(to,0,...copy.splice(i,1));
 return copy;
}
function begin(template,job=""){
 return {id:uid(),template,job,created:key(),answers:{},workers:[],status:"Draft"};
}
function expiry(date,today=key()){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||key(local(date))!==date)return "Invalid";
 return date<today?"Expired":date<=shift(today,30)?"Expiring soon":"Current";
}
function held(c){return !!c.hold||c.docs.some(d=>expiry(d.date)==="Expired")}
function total(items){return items.reduce((sum,i)=>sum+Math.round(i.quantity*i.unit_cost_cents),0)}
function validate(kind,r,data){
 if(kind==="templates"){
  if(![r.title,r.category,r.group].every(v=>v?.trim()))return "Enter title, category and subcategory.";
  if(!r.sections.length||r.sections.some(s=>!s.name.trim()||!s.fields.length||s.fields.some(f=>!f.label.trim())))return "Name each section and add a labelled field to it.";
 }
 if(kind==="reports"){
  const old=data.reports.find(x=>x.id===r.id&&x.status==="Completed");
  if(old){
   if(!old.job&&r.job&&JSON.stringify({...old,job:r.job,client:r.client})===JSON.stringify(r))return "";
   return "Completed records are locked.";
  }
  if(r.status==="Completed"){
   for(const f of r.template.sections.flatMap(s=>s.fields)){
    const a=r.answers[f.id];
    if(f.required&&!isAnswered(a))return "Answer "+f.label;
    if(f.action&&a?.value==="fail"&&!a.actionNote?.trim())return "Add the action for "+f.label;
    if(a?.rows?.some(row=>!row.hazard.trim()||!row.controlMeasures.trim()))return "Describe each hazard and its controls.";
   }
   if(r.template.swms&&(!r.workers.length||r.workers.some(w=>!w.name.trim()||!w.path)))return "Each worker needs a name and signature.";
  }
 }
 if(kind==="companies"){
  if(!r.name.trim()||!r.trades.length||!/^\d{1,3}$/.test(r.terms))return "Enter a company, trade and payment terms.";
  if(r.contacts.some(c=>!c.name.trim()))return "Enter each contact name.";
  if(r.docs.some(d=>expiry(d.date)==="Invalid"))return "Check expiry dates (YYYY-MM-DD).";
 }
 if(kind==="orders"){
  const c=data.companies.find(c=>c.id===r.company);
  if(!c||held(c))return "Resolve the compliance hold first.";
  if(!r.job||!r.items.length||r.items.some(i=>!i.description.trim()||!(i.quantity>0)||i.unit_cost_cents<0)||!Number.isSafeInteger(total(r.items)))return "Select a job and enter each item and quantity.";
  if(r.billed&&!/^\d{1,9}(\.\d{0,2})?$/.test(r.billed))return "Check the billed price.";
 }
 return "";
}
async function persist(db,data,kind,row){
 const error=validate(kind,row,data);
 if(error)throw Error(error);
 await put(db,"site17",{...data,[kind]:replace(data[kind],row)});
}
module.exports={...reportTools,uid,freshField,freshSection,seedSite,begin,move,expiry,held,validate,persist,total,trades,types};
