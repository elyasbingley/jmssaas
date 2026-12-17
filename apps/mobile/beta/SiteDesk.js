import React,{useState} from "react";
import {Alert,KeyboardAvoidingView,Modal,ScrollView,Text,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {File,Paths} from "expo-file-system";
import {getDocumentAsync} from "expo-document-picker";
import {PoLineItemEditor} from "../components/PoLineItemEditor";
import {db} from "./db";
import {money} from "./billing";
import {key} from "./schedule";
import {s,B,F,Pick,Rows,Answer,Signature} from "./SiteFields";
import {uid,freshSection,freshField,seedSite,begin,expiry,held,validate,persist,total,trades,types,FIELD_TYPE_LABELS,isAnswered} from "./site";

function Studio({r,patch}){
 return <>
 <View style={s.card}>
 <Text style={s.key}>TEMPLATE STUDIO</Text>
 <F label="Template title" value={r.title} set={title=>patch({title})}/>
 <F label="Description" multi value={r.description} set={description=>patch({description})}/>
 <F label="Category" value={r.category} set={category=>patch({category})}/>
 <F label="Subcategory" value={r.group} set={group=>patch({group})}/>
 <B label="Worker sign-off roster" on={r.swms} press={()=>patch({swms:!r.swms})}/>
 <B label={r.active?"Active":"Inactive"} on={r.active} press={()=>patch({active:!r.active})}/>
 </View>
 <Rows sort list={r.sections} label="Section" add={()=>freshSection()} set={sections=>patch({sections})} render={(section,update)=><>
 <F label="Section name" value={section.name} set={name=>update({name})}/>
 <Rows sort list={section.fields} label="Field" add={()=>freshField("text")} set={fields=>update({fields})} render={(f,edit)=><>
 <F label="Field label" value={f.label} set={label=>edit({label})}/>
 <Pick label={FIELD_TYPE_LABELS[f.type]} list={Object.keys(FIELD_TYPE_LABELS)} display={x=>FIELD_TYPE_LABELS[x]} value={f.type} set={type=>edit({type,action:type==="pass_fail"})}/>
 <F label="Help text" value={f.help} set={help=>edit({help})}/>
 <B label={f.required?"Required":"Optional"} on={f.required} press={()=>edit({required:!f.required})}/>
 {f.type==="pass_fail"&&<B label="Action on failure" on={f.action} press={()=>edit({action:!f.action})}/>}
 </>}/>
 </>}/>
 </>
}

function Report({r,patch,locked}){
 const fields=r.template.sections.flatMap(section=>section.fields).filter(f=>f.required);
 return <>
 <Text style={s.key}>{r.status.toUpperCase()}  ·  {r.completed||r.created}</Text>
 <Text style={s.title}>{r.template.title}</Text>
 {!!r.template.description&&<Text style={s.muted}>{r.template.description}</Text>}
 <Text style={s.key}>{fields.filter(f=>isAnswered(r.answers[f.id])).length} of {fields.length} required answers</Text>
 {r.template.sections.map(section=><View key={section.id} style={{gap:12}}>
 <Text style={s.name}>{section.name}</Text>
 {section.fields.map(f=><View key={f.id} style={s.card}>
 <Text style={s.name}>{f.label}{f.required?" *":""}</Text>
 {!!f.help&&<Text style={s.muted}>{f.help}</Text>}
 <Answer field={f} answer={r.answers[f.id]} set={value=>patch({answers:{...r.answers,[f.id]:value}})} locked={locked}/>
 </View>)}</View>)}
 {r.template.swms&&<>
 <Text style={s.name}>SWMS worker sign-off</Text>
 <Rows list={r.workers} locked={locked} label="Worker" add={()=>({id:uid(),name:"",path:""})} set={workers=>patch({workers})}
 render={(worker,update)=><><F locked={locked} label="Worker name" value={worker.name} set={name=>update({name})}/>
 <Signature path={worker.path} locked={locked} set={path=>update({path})}/></>}/>
 </>}
 </>
}
function Company({r,patch}){
 async function attach(update){
  try{
   const result=await getDocumentAsync({type:["application/pdf","image/jpeg","image/png"],copyToCacheDirectory:true});
   if(result.canceled)return;
   const asset=result.assets[0],file=new File(Paths.document,"practice-doc-"+uid());
   new File(asset.uri).copy(file);
   update({filename:asset.name,uri:file.uri});
  }catch{Alert.alert("Couldn’t save document")}
 }
 return <>
 <View style={s.card}>
 <F label="Company name" value={r.name} set={name=>patch({name})}/>
 <F label="ABN" value={r.abn} set={abn=>patch({abn})}/>
 <Pick label="Trades" list={trades} value={r.trades} set={v=>patch({trades:r.trades.includes(v)?r.trades.filter(x=>x!==v):[...r.trades,v]})}/>
 <Pick label="Preference tier" list={[1,2,3,4,5]} value={r.tier} set={tier=>patch({tier})}/>
 <F label="Payment terms (days)" numeric value={r.terms} set={terms=>patch({terms})}/>
 <F label="Notes" multi value={r.notes} set={notes=>patch({notes})}/>
 </View>
 <Text style={s.name}>Contacts</Text>
 <Rows list={r.contacts} label="Contact" add={()=>({id:uid(),name:"",primary:!r.contacts.length})} set={contacts=>patch({contacts})} render={(c,update)=><>
 {Object.entries({name:"Contact name",role:"Role",email:"Email",mobile:"Mobile",phone:"Work phone"}).map(([k,label])=><F key={k} label={label} value={c[k]} set={v=>update({[k]:v})}/>)}
 <B label="Primary contact" on={c.primary} press={()=>patch({contacts:r.contacts.map(x=>({...x,primary:x.id===c.id}))})}/>
 </>}/>
 <Text style={s.name}>Compliance</Text>
 <B label="Manual compliance hold" on={r.hold} press={()=>patch({hold:!r.hold})}/>
 <Text style={s.muted}>Expired records also block practice orders until updated.</Text>
 <Rows list={r.docs} label="Document" add={()=>({id:uid(),type:types[0],date:""})} set={docs=>patch({docs})} render={(d,update)=><>
 <Pick label={d.type} list={types} value={d.type} set={type=>update({type})}/>
 <F label="Policy or document number" value={d.number} set={number=>update({number})}/>
 <F label="Expiry (YYYY-MM-DD)" value={d.date} set={date=>update({date,verified:false})}/>
 <Text style={expiry(d.date)==="Current"?s.key:s.warn}>{expiry(d.date)}</Text>
 <B label={d.filename||"Attach PDF or photo"} press={()=>attach(p=>update({...p,verified:false}))}/>
 <B label={d.verified?"Verified":"Mark verified"} disabled={!d.uri} on={d.verified} press={()=>update({verified:!d.verified})}/>
 </>}/>
 </>
}
function Order({r,patch,company}){
 return <>
 <View style={s.card}>
 <Text style={s.key}>{r.type.toUpperCase()}  ·  DRAFT</Text>
 <Text style={s.title}>{company.name}</Text>
 {held(company)&&<Text style={s.warn}>Compliance hold</Text>}
 <Pick label="Contact" list={["",...company.contacts.map(c=>c.id)]} value={r.contact||""} display={id=>company.contacts.find(c=>c.id===id)?.name||"Primary contact"} set={contact=>patch({contact})}/>
 </View>
 <PoLineItemEditor items={r.items} onChange={items=>patch({items})}/>
 <F label="Client billed price ($)" numeric value={r.billed} set={billed=>patch({billed})}/>
 {!!r.billed&&Number.isFinite(+r.billed)&&<Text style={s.name}>Margin  ·  {money(Math.round(+r.billed*100)-total(r.items))}</Text>}
 <Text style={s.muted}>Practice drafts stay on this phone. Nothing is sent.</Text>
 </>
}

export function SiteDesk({desk}){
 const {page,linked,jobs,run,local,show}=desk,forms=page==="Forms & Certificates";
 const [seed]=useState(seedSite),data=local.site17||seed;
 const tabs=forms?["New","History","Studio"]:["Directory","Compliance","Orders"];
 const [tab,select]=useState(tabs[0]),[query,search]=useState(""),[filter,choose]=useState("All"),[trade,limit]=useState("All");
 const [kind,mode]=useState(""),[r,edit]=useState(null),[dirty,mark]=useState(false),[busy,wait]=useState(false);
 const jobName=id=>{const j=jobs.find(x=>x.id===id);return j?id+" · "+j.client+" · "+j.suburb:"Unlinked"};
 const company=id=>data.companies.find(c=>c.id===id);
 const locked=kind==="reports"&&r?.status==="Completed";
 function change(next){select(next);search("");choose("All");limit("All")}
 function open(k,row){mode(k);edit(row);mark(false)}
 function patch(p){edit(prev=>({...prev,...p}));mark(true)}
 function back(){
  if(busy)return;
  if(!r)return show(null);
  if(!dirty)return open("",null);
  Alert.alert("Discard unsaved changes?","",[{text:"Keep editing"},{text:"Discard",onPress:()=>open("",null)}]);
 }
 async function save(row=r,k=kind){
  const error=validate(k,row,data);
  if(error)return Alert.alert(error);
  wait(true);
  const ok=await run(()=>persist(db,data,k,row));
  wait(false);
  if(ok){open("",null);change({reports:"History",templates:"Studio",orders:"Orders",companies:"Directory"}[k])}
 }
 const match=(...v)=>v.join(" ").toLowerCase().includes(query.trim().toLowerCase());
 const templates=data.templates.filter(t=>(tab==="Studio"||t.active)&&match(t.title,t.category,t.group));
 const reports=data.reports.filter(x=>(!linked||!x.job||x.job===linked)&&(filter==="All"||filter===x.status)&&match(x.template.title,jobName(x.job),x.client));
 const companies=data.companies.filter(c=>(filter==="All"||(filter==="Hold"?held(c):filter===c.tier))&&(trade==="All"||c.trades.includes(trade))&&match(c.name,c.abn,...c.trades,...c.contacts.map(x=>x.name))).sort((a,b)=>a.tier-b.tier);
 const orders=data.orders.filter(o=>(!linked||o.job===linked)&&match(company(o.company)?.name,o.type,jobName(o.job)));
 const list=forms?(tab==="History"?reports:templates):(tab==="Orders"?orders:companies);
 return <Modal visible animationType="slide" onRequestClose={back}>
 <SafeAreaView style={s.page}><KeyboardAvoidingView behavior="height" style={{flex:1}}>
 <View style={[s.row,{padding:14}]}><B label="‹ Back" press={back}/><Text style={s.title}>{page}</Text></View>
 <ScrollView key={r?.id||tab} keyboardShouldPersistTaps="handled" contentContainerStyle={s.stack}>
 <Text style={s.muted}>Practice only · No official documents or messages</Text>
 {r?<View style={{gap:14}} pointerEvents={busy?"none":"auto"}>
 {["reports","orders"].includes(kind)&&<View style={s.card}>
 <Text style={s.key}>{jobName(r.job)}</Text>
 {!locked&&!linked&&<Pick label="Job" list={["",...jobs.map(x=>x.id)]} value={r.job} display={jobName} set={job=>patch({job,client:jobs.find(x=>x.id===job)?.client||""})}/>}
 {kind==="reports"&&!r.job&&<F label="Client" locked={locked} value={r.client} set={client=>patch({client})}/>}
 </View>}
 {kind==="templates"?<Studio {...{r,patch}}/>:kind==="reports"?<Report {...{r,patch,locked}}/>:kind==="companies"?<Company {...{r,patch}}/>:<Order {...{r,patch}} company={company(r.company)}/>}
 {!locked&&<B label={kind==="reports"?"Save draft":"Save changes"} on press={()=>save()}/>}
 {kind==="reports"&&!locked&&<B label="Complete report" press={()=>Alert.alert("Lock this practice report?","Answers and signatures will become read-only.",[{text:"Cancel"},{text:"Complete",onPress:()=>save({...r,status:"Completed",completed:key()})}])}/>}
 </View>:<>
 {!!linked&&<Text style={s.key}>{jobName(linked)}</Text>}
 <View style={s.row}>{tabs.map(t=><B key={t} label={t} press={()=>change(t)} on={t===tab}/>)}</View>
 <F label={"Search "+(tab==="New"||tab==="Studio"?"templates":tab.toLowerCase())} value={query} set={search}/>
 {tab==="History"&&<Pick label="Status" list={["All","Draft","Completed"]} value={filter} set={choose}/>}
 {tab==="Studio"&&<B label="+ Template" on press={()=>open("templates",{id:uid(),title:"",category:"",group:"",active:true,sections:[freshSection("Details",[freshField("text")])]})}/>}
 {tab==="Directory"&&<>
 <Pick label="Trade" list={["All",...trades]} value={trade} set={limit}/>
 <Pick label="Tier" list={["All",1,2,3,4,5]} value={filter} set={choose}/>
 <B label="+ Company" on press={()=>open("companies",{id:uid(),name:"",tier:3,trades:[],terms:"30",contacts:[],docs:[]})}/>
 </>}
 {tab==="Compliance"&&<B label="Compliance hold only" on={filter==="Hold"} press={()=>choose(filter==="All"?"Hold":"All")}/>}
 {!list.length&&<Text style={s.muted}>No matching records.</Text>}
 {list.map(x=><View key={x.id} style={s.card}>
 {tab==="New"||tab==="Studio"?<>
 <Text style={s.key}>{x.category}  /  {x.group}</Text>
 <Text style={s.name}>{x.title}</Text>
 {!!x.description&&<Text style={s.muted}>{x.description}</Text>}
 {x.swms&&<Text style={s.warn}>Worker sign-off required</Text>}
 <B label={tab==="New"?"Start form  ›":x.active?"Edit template":"Edit inactive template"} press={()=>tab==="New"?open("reports",begin(x,linked||"")):open("templates",x)}/>
 </>:tab==="History"?<>
 <Text style={s.key}>{x.status}  ·  {x.completed||x.created}</Text>
 <Text style={s.name}>{x.template.title}</Text>
 <Text style={s.muted}>{jobName(x.job)} {x.client}</Text>
 {linked&&!x.job?<B label={"Link to "+linked} press={()=>save({...x,job:linked,client:jobs.find(j=>j.id===linked)?.client},"reports")}/>:<B label={x.status==="Draft"?"Continue draft":"View report"} press={()=>open("reports",x)}/>}
 </>:tab==="Orders"?<>
 <Text style={s.key}>{x.type} · {money(total(x.items))}</Text><Text style={s.name}>{company(x.company).name}</Text>
 <Text style={s.muted}>{jobName(x.job)}</Text><B label="Open draft" press={()=>open("orders",x)}/>
 </>:<>
 <Text style={s.key}>Tier {x.tier}  ·  {x.trades.join(" · ")}</Text>
 <Text style={s.name}>{x.name}</Text>
 {held(x)&&<Text style={s.warn}>Compliance hold</Text>}
 {tab==="Compliance"?types.map(t=>{
 const docs=x.docs.filter(d=>d.type===t);
 return <Text key={t} style={s.muted}>{t} · {docs.map(d=>expiry(d.date)+" "+d.date+(d.verified?" ✓":"")).join(", ")||"No record"}</Text>
 }):<Text style={s.muted}>{(x.contacts.find(c=>c.primary)||x.contacts[0])?.name||"No contact"}</Text>}
 <B label="Company & records" press={()=>open("companies",x)}/>
 {tab==="Directory"&&<View style={s.row}>{["Quote request","Work order"].map(type=><B key={type} label={type} disabled={held(x)} press={()=>open("orders",{id:uid(),type,company:x.id,job:linked||"",items:[{description:"",quantity:1,unit_cost_cents:0}]})}/>)}</View>}
 </>}
 </View>)}
 </>}
 </ScrollView></KeyboardAvoidingView></SafeAreaView></Modal>
}
