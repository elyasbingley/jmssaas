import React,{useState} from "react";
import {Alert,KeyboardAvoidingView,Modal,ScrollView,Text,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {db} from "./db";
import {key} from "./schedule";
import {contact} from "./store";
import {clients,saveEntry} from "./records";
import {B,F,Pick,s} from "./SiteFields";
import {Attachment,Broadcast,Rule,Post} from "./MessageEditors";
import {seed,uid,channels,threads,markRead,matches,save,convert,linked,updateMessage,replace,timing,validateRule,validatePost} from "./communications";

export function CommsDesk({desk}){
 const {page,role,run,jobs,entries,local,show,open}=desk;
 const [initial]=useState(seed),data=local.comms18||initial,owner=role==="Owner";
 const people=clients(jobs,entries,contact);
 const inbox=page==="Inbox",chat=page==="Channels",auto=page==="Automation & Messaging";
 const [query,search]=useState(""),[filter,choose]=useState(inbox?"Queue":chat||auto?"All":"Draft");
 const [unread,toggle]=useState(false),[job,scope]=useState(desk.linked||"");
 const [view,mode]=useState(""),[r,edit]=useState(null),[dirty,mark]=useState(false),[working,wait]=useState(false);
 const jobName=id=>id?id+" · "+(jobs.find(j=>j.id===id)?.client||"Job"):"Unlinked";
 const go=(v="",row=null)=>{mode(v);edit(row);mark(false)};
 const patch=p=>{edit(prev=>({...prev,...p}));mark(true)};
 const back=()=>{
  if(working)return;
  if(!view)return show(null);
  if(!dirty)return go();
  Alert.alert("Discard unsaved changes?","",[{text:"Keep editing"},{text:"Discard",onPress:()=>go()}]);
 };
 async function write(next,after=()=>go()){
  wait(true);
  const ok=await run(()=>save(db,next));
  wait(false);
  if(ok)after();
 }
 const visit=id=>{show(null);open(id)};
 const messageJob=(id,set)=><Pick label={"Job · "+jobName(id)} list={["",...jobs.map(j=>j.id)]} display={jobName} value={id} set={set}/>;
 const list=threads(data.messages,{filter,query,job,unread});
 const emails=data.messages.filter(x=>x.channel==="Email"&&x.status===filter&&matches(query,x.name,x.address,x.subject,x.body));
 const rules=data.rules.filter(x=>(filter==="All"||x.enabled===(filter==="Enabled"))&&matches(query,x.name,x.group,...x.templates.map(t=>t.body)));
 const posts=data.posts.filter(x=>x.page===page&&(filter==="Draft"?x.status==="Draft":x.status!=="Draft")&&matches(query,x.title,x.body,x.status));
 const groups=[...new Set(rules.map(x=>x.group))];
 function compose(m){
  const j=jobs.find(x=>x.id===job);
  go("compose",{id:uid(),name:m?.name||j?.client||"",address:m?.address||(j&&contact(j).phone)||"",body:"",channel:m?.channel||"SMS",job:m?.job||job,reply:!!m,outbound:true,status:"Draft",day:key()});
 }
 function submit(){
  if(!r.name.trim()||!r.address.trim()||!r.body.trim()&&!r.file)return Alert.alert("Add a recipient and message or attachment.");
  if(!r.reply&&!/^\+?[\d ()-]{6,22}$/.test(r.address.trim()))return Alert.alert("Check the phone number.");
  write(updateMessage(data,r),()=>{go();choose("All");toggle(false);search("");scope(r.job||"")});
 }
 async function startJob(){
  if(!r.client.trim()||!r.title.trim()||!r.suburb.trim())return Alert.alert("Enter a client, job title and suburb.");
  let id;
  wait(true);
  const ok=await run(async()=>{id=await convert(db,data,r.source,r,role)});
  wait(false);
  if(ok)visit(id);
 }
 function storePost(item){
  const error=validatePost(item);
  if(item.status!=="Skipped"&&error)return Alert.alert(error);
  write({...data,posts:replace(data.posts,item)},()=>{go();choose(item.status==="Draft"?"Draft":"History");search("")});
 }
 function detail(m){
  return <View style={s.card} key={m.id}>
   <Text style={s.key}>{m.outbound?"LOCAL DRAFT":m.channel+" · "+m.day}</Text>
   <Text style={s.name}>{m.subject||m.name}</Text>
   <Text style={s.muted}>{m.name} · {m.address}</Text>
   <Text selectable style={s.name}>{m.body}</Text>
   <Attachment file={m.file}/>
   {!!m.job&&<B label={"Open "+jobName(m.job)} press={()=>visit(m.job)}/>}
   <View style={s.row}>
    <B label={m.job?"Change job":"Attach to job"} press={()=>go("link",{...m,job:m.job||job})}/>
    {!m.job&&<B label="+ Job" press={()=>go("job",{source:m,client:m.name,title:m.subject||"Enquiry",suburb:m.suburb||"",phone:m.channel==="Email"?"":m.address,summary:m.body})}/>}
    <B label="+ Task" press={()=>go("task",{kind:"Task",body:"Follow up "+m.name,job:m.job||job,description:m.body,assignee:role,priority:"Medium",status:"To do"})}/>
    {m.outbound&&<B label="Edit draft" press={()=>go("compose",m)}/>}
    {owner&&m.channel==="Email"&&!m.job&&<B label={m.status==="Dismissed"?"Restore":"Dismiss"} press={()=>write(updateMessage(data,{...m,status:m.status==="Dismissed"?"Queue":"Dismissed"}))}/>}
   </View>
  </View>
 }
 function editor(){
  if(view==="thread")return <>
   {r.items.map(detail)}
   {["SMS","WhatsApp","Messenger"].includes(r.channel)&&<B label="Draft reply" on press={()=>compose(r.items[0])}/>}
  </>;
  if(view==="link")return <>
   {messageJob(r.job,job=>patch({job}))}
   <B label="Save link" on press={()=>write(linked(data,data.messages.find(x=>x.id===r.id),r.job),()=>{go();if(inbox)choose(r.job?"Attached":"Queue")})}/>
  </>;
  if(view==="job")return <>
   <Pick label="Existing client or edit below" list={people.map((_,i)=>i)} display={i=>people[i].body} set={i=>patch({client:people[i].body,phone:people[i].phone||"",suburb:people[i].address||r.suburb})}/>
   {Object.entries({client:"Client name",phone:"Phone",suburb:"Suburb or address",title:"Job title",summary:"Description"}).map(([k,label])=><F key={k} label={label} value={r[k]} multi={k==="summary"} set={v=>patch({[k]:v})}/>)}
   <B label="Create and link job" on press={startJob}/>
  </>;
  if(view==="task")return <>
   <F label="Task name" value={r.body} set={body=>patch({body})}/>
   <F label="Description" multi value={r.description} set={description=>patch({description})}/>
   {messageJob(r.job,job=>patch({job}))}
   <B label="Create task" on disabled={!r.body.trim()} press={async()=>{if(await run(()=>saveEntry(db,r))){go();Alert.alert("Saved to Tasks")}}}/>
  </>;
  if(view==="compose")return <>
   {!r.reply&&<>
    <Pick label="Channel" list={["SMS","WhatsApp"]} value={r.channel} set={channel=>patch({channel})}/>
    <Pick label="Client or enter a number below" list={people.map((_,i)=>i)} display={i=>people[i].body} set={i=>patch({name:people[i].body,address:people[i].phone||""})}/>
   </>}
   <F label="Recipient" locked={r.reply} value={r.name} set={name=>patch({name})}/>
   <F label="Number or handle" locked={r.reply} value={r.address} set={address=>patch({address})}/>
   {messageJob(r.job,job=>patch({job}))}
   <F label="Message" multi value={r.body} set={body=>patch({body})}/>
   <Attachment file={r.file} set={file=>patch({file})}/>
   <B label="Save local draft" on press={submit}/>
  </>;
  if(view==="broadcast"&&owner)return <>
   <Broadcast {...{r,patch,people}}/>
   <B label="Save broadcast draft" on disabled={!r.names.length||!r.body.trim()} press={()=>write({...data,broadcasts:replace(data.broadcasts,r)})}/>
  </>;
  if(view==="rule")return <>
   <Rule {...{r,patch,review:data.review,job:jobs[0]}}/>
   <B label="Save rule" on press={()=>{const error=validateRule(r);if(error)return Alert.alert(error);write({...data,rules:data.rules.map(x=>x.id===r.id?r:x)})}}/>
  </>;
  if(view==="review")return <>
   <F label="Google review link" value={r.review} set={review=>patch({review})}/>
   <B label="Save review link" on press={()=>write({...data,review:r.review.trim()})}/>
  </>;
  if(view==="post")return <Post {...{r,patch,store:storePost}}/>;
 }
 function home(){
  if(chat)return <>
   <View style={s.row}><B label="+ Message" on press={()=>compose()}/>{owner&&<B label="Broadcast" press={()=>go("broadcast",{id:uid(),names:[],template:"Booking",detail:"",body:"Hi {client_name}, your booking is {detail}."})}/>}</View>
   {owner&&data.broadcasts.map(x=><B key={x.id} label={x.template+" draft · "+x.names.length+" recipients"} press={()=>go("broadcast",x)}/>)}
   {!!job&&<B label={jobName(job)+" · Show all jobs"} press={()=>scope("")}/>}
   <Pick label="Channel" list={["All",...channels]} value={filter} set={choose}/>
   <B label={"Unread only · "+list.filter(t=>t.items.some(m=>m.unread)).length} on={unread} press={()=>toggle(!unread)}/>
   {!list.length&&<Text style={s.muted}>No matching conversations.</Text>}
   {list.map(t=><View key={t.id} style={s.card}>
    <Text style={s.key}>{t.channel}  ·  {t.items[0].day}{t.items.some(m=>m.unread)?"  ●  Unread":""}</Text>
    <Text style={s.name}>{t.name}</Text><Text numberOfLines={2} style={s.muted}>{t.items[0].outbound?"Draft · ":""}{t.items[0].body||t.items[0].file?.name}</Text>
    <B label={"Open conversation · "+t.items.length} press={()=>write(markRead(data,t),()=>go("thread",t))}/>
   </View>)}
  </>;
  if(inbox)return <>
   <Pick label="Inbox" list={["Queue","Attached","Dismissed"]} value={filter} set={choose} display={v=>v+" · "+data.messages.filter(x=>x.channel==="Email"&&x.status===v).length}/>
   {!emails.length&&<Text style={s.muted}>No matching emails.</Text>}
   {emails.map(m=><View style={s.card} key={m.id}>
    <Text style={s.key}>{m.unread?"●  ":""}{m.name} · {m.day}</Text>
    <Text style={s.name}>{m.subject}</Text><Text style={s.muted} numberOfLines={2}>{m.body}</Text>
    <B label="Review email" press={()=>write(updateMessage(data,m),()=>go("thread",{channel:m.channel,items:[m]}))}/>
   </View>)}
  </>;
  if(auto)return <>
   <B label="Google review link" press={()=>go("review",{review:data.review})}/>
   <Pick label={data.rules.filter(x=>x.enabled).length+" of "+data.rules.length+" rules enabled"} list={["All","Enabled","Off"]} value={filter} set={choose}/>
   {!groups.length&&<Text style={s.muted}>No matching rules.</Text>}
   {groups.map(group=><View key={group} style={{gap:12}}>
    <Text style={s.name}>{group}</Text>
    {rules.filter(x=>x.group===group).map(x=><View key={x.id} style={s.card}>
     <Text style={s.key}>{x.enabled?"ON":"OFF"}  ·  {x.name}</Text>
     <Text style={s.muted}>{timing(x)} · Quiet {x.start} – {x.end}</Text>
     <B label="Timing and messages" press={()=>go("rule",x)}/>
    </View>)}
   </View>)}
  </>;
  return <>
   <Pick label="Review" list={["Draft","History"]} value={filter} set={choose}/>
   <B label="+ Write draft" on press={()=>go("post",{id:uid(),page,status:"Draft",title:"",description:"",body:"",day:key(),cta:"Call now"})}/>
   {!posts.length&&<Text style={s.muted}>No matching posts.</Text>}
   {posts.map(x=><View key={x.id} style={s.card}>
    <Text style={s.key}>{x.status} · {x.day}</Text>
    <Attachment file={x.file}/>
    <Text style={s.name} numberOfLines={3}>{page==="Blog Posts"?x.title:x.body}</Text>
    <B label="Review post" press={()=>go("post",x)}/>
   </View>)}
  </>
 }
 return <Modal visible animationType="slide" onRequestClose={back}>
 <SafeAreaView style={s.page}><KeyboardAvoidingView style={{flex:1}} behavior="height">
 <View style={[s.row,{padding:14}]}><B label="‹ Back" press={back}/><Text style={[s.title,{flex:1}]}>{page}</Text></View>
 <Text style={[s.muted,{paddingHorizontal:16}]}>Offline practice · Nothing sends or publishes</Text>
 <ScrollView key={view||"list"} contentContainerStyle={s.stack} keyboardShouldPersistTaps="handled">
 <View pointerEvents={working?"none":"auto"} style={{gap:14}}>
 {view?editor():<><F label="Search" value={query} set={search}/>{home()}</>}
 </View></ScrollView>
 </KeyboardAvoidingView></SafeAreaView></Modal>
}
