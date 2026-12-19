export const actions = ["Job","Task","Note","Client","Quote","Invoice","Calendar","Timesheet","Jobs","Notes","Settings","Notifications","Channels","Price Book","Inventory","Schedule / Dispatch","Knowledge Base","Forms & Certificates","Inbox","Team/Staff","B2B & Referrals","Subcontractors","Real Estate & Strata","Automation & Messaging","Google Posts","Blog Posts","Compliance","UI Settings","Quotes & Invoices","Clients","Tasks"];
export function four(input:unknown, allowed=actions){
  const list = Array.isArray(input) ? input : [];
  return [...new Set([...list,...allowed].filter(x=>allowed.includes(x)))].slice(0,4) as string[];
}
export function replaceSlot(list:string[],slot:number,item:string){
  const next=list.slice(), old=list.indexOf(item);
  if(old>=0) next[old]=list[slot];
  next[slot]=item;
  return next;
}
export function numberDesc(a:string|null,b:string|null){
  return (b||"").localeCompare(a||"","en",{numeric:true});
}
export function bookings(events: {job_card_id:string|null,start_at:string,end_at:string}[], now:Date){
  const start=new Date(now), end=new Date(now);
  start.setHours(0,0,0,0); end.setHours(24,0,0,0);
  const today=new Set<string>(), upcoming=new Set<string>();
  for(const e of events){
    if(!e.job_card_id)continue;
    const until=Date.parse(e.end_at);
    if(Date.parse(e.start_at)<+end && until>+start) today.add(e.job_card_id);
    if(until>+now) upcoming.add(e.job_card_id);
  }
  return {today,upcoming};
}