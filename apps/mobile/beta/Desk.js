import React,{useState} from "react";
import {Alert,View,Modal,Text,TextInput,ScrollView,KeyboardAvoidingView,StyleSheet} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {Row,ActionPicker} from "../components/FieldUI";
import {four} from "../lib/fieldModel";
import {Settings} from "./Settings";
import {record,put,createJob,stages} from "./field";
import {db} from "./db";
const modules=[["Tasks",false],["B2B & Referrals",true],["Subcontractors",true],["Real Estate & Strata",true],["Automation & Messaging",true],["Forms & Certificates",true],["Team/Staff",true],["My Timesheet",false],["Inventory",false],["Price Book",false],["Clients",false],["Quotes & Invoices",false],["Channels",false],["Schedule / Dispatch",true],["Inbox",true],["Google Posts",true],["Blog Posts",true],["Compliance (tickets, licences, insurances)",false],["Knowledge Base",false],["Notes",false],["UI Settings",false]];
const liveOnly="Available when signed in to JMS. This practice build stays offline.";
export function shortcuts(role){
 return ["Job","Task","Note","Client","Calendar","Jobs","Settings","Notifications","My Timesheet","Job diary","Job photo",...(role==="Owner"?["Quote","Invoice"]:[]),"Notes","Tasks","Clients","Home"];
}
export function More({desk}){
 return <ScrollView contentContainerStyle={s.stack}>
   <Text style={s.title}>More</Text>
   <Row label="Settings" active press={()=>desk.show("Settings")}/>
   <Text style={s.tag}>MODULES</Text>
   {modules.map(([label,admin],i)=>admin&&desk.role!=="Owner"?null:
    <React.Fragment key={label}>{i===13&&<Text style={s.tag}>OTHER</Text>}
    <Row label={label} press={()=>desk.show(label)}/></React.Fragment>)}
   <Text style={s.body}>Offline practice · No signed-in account</Text>
 </ScrollView>
}
export function Desk({desk,settings}){
 const {page,show,entries,role,local,jobs,open,run,linked}=desk;
 const [body,set]=useState(""),[draft,patch]=useState({client:"",title:"",phone:"",summary:"",suburb:"",stage:stages[0],worker:role});
 const [pending,wait]=useState(false);
 const close=()=>{if(!pending)show(null)};
 const field=(name,label)=><TextInput key={name} style={s.input} placeholderTextColor="#abc1bc" placeholder={label} accessibilityLabel={label} value={draft[name]} onChangeText={value=>patch({...draft,[name]:value})} maxLength={180}/>;
 const types={Tasks:"Task",Notes:"Note",Clients:"Client","My Timesheet":"Timesheet"};
 const kind=types[page];
 const save=async()=>{
   if(pending)return;
   wait(true);
   try{
     let id;
     const ok=await run(async()=>{
       if(page==="Job")id=await createJob(db,draft);
       else await record(db,page,body,linked);
     });
     if(ok){show(null);if(id)open(id)}
   }finally{wait(false)}
 };
 const list=entries.filter(x=>x.kind===kind&&(kind!=="Timesheet"||x.body.startsWith(role)));
 function content(){
   if(page==="Job")return <>
     {field("title","Job title *")}{field("client","Client name *")}
     <ScrollView horizontal contentContainerStyle={{gap:6}}>{[...new Set([...jobs.map(j=>j.client),...entries.filter(x=>x.kind==="Client").map(x=>x.body)])].map(name=><Row key={name} label={name} press={()=>patch({...draft,client:name})}/>)}</ScrollView>
     {field("suburb","Site address or suburb *")}{field("phone","Phone")}{field("summary","Description")}
     <Text style={s.tag}>ASSIGN TO</Text>
     {["Owner","Technician"].map(worker=><Row key={worker} label={worker} active={worker===draft.worker} press={()=>patch({...draft,worker})}/>)}
     <Text style={s.tag}>STAGE</Text>
     {stages.slice(0,-1).map(stage=><Row key={stage} label={stage} active={stage===draft.stage} press={()=>patch({...draft,stage})}/>)}
     <Row label="Create job" active press={()=>draft.title.trim()&&draft.client.trim()&&draft.suburb.trim()?save():Alert.alert("Enter a title, client and site")}/>
   </>;
   if(["Task","Note","Client","Contact","Asset","Form","Subcontractor","Communication"].includes(page))return <>
     <Text style={s.body}>{linked?"Linked to "+linked:page==="Note"?"Saved in Notes, separate from the job diary.":"On this phone"}</Text>
     <TextInput autoFocus style={[s.input,{minHeight:100}]} accessibilityLabel={page} multiline={page!=="Client"} placeholder={page==="Client"?"Client name":page==="Task"?"Task title":"Enter "+page.toLowerCase()} placeholderTextColor="#abc1bc" value={body} onChangeText={set} maxLength={4000}/>
     <Row active label={"Save "+page.toLowerCase()} press={()=>body.trim()?save():Alert.alert("Enter "+page.toLowerCase())}/>
   </>;
   if(kind)return <>
     {kind!=="Timesheet"&&<Row label={"+ New "+kind} active press={()=>show(kind)}/>}
     {kind==="Timesheet"&&local["clock"+role]&&<Text style={s.body}>Clocked on since {new Date(local["clock"+role]).toLocaleString("en-AU")}</Text>}
     {kind==="Client"&&[...new Set(jobs.map(j=>j.client))].map(name=><Text key={name} style={s.body}>{name}</Text>)}
     {!list.length&&<Text style={s.body}>No new entries.</Text>}
     {list.map(x=>kind==="Task"?<Row key={x.id} label={(x.done?"✓ ":"")+(x.job?x.job+" · ":"")+x.body} press={()=>run(()=>db.execute("UPDATE beta_entries SET done=1-done WHERE id=?",[x.id]))}/>:<View key={x.id} style={s.box}><Text style={s.body} selectable>{x.body}</Text><Text style={s.tag}>{new Date(x.created).toLocaleDateString("en-AU")}</Text></View>)}
   </>;
   if(page==="Notifications")return <>
    <Text style={s.body}>Practice reminders on this phone</Text>
    {!desk.alerts.length&&<Text style={s.body}>You’re up to date.</Text>}
    {desk.alerts.map(a=><Row key={a.id} label={a.title} press={()=>{show(null);a.job?open(a.job):show("Tasks")}}/>)}
    {!!desk.alerts.length&&<Row label="Mark all as read" press={()=>run(()=>put(db,"seen"+role,desk.alerts.map(a=>a.id)))}/>}
   </>;
   if(["Quote","Invoice","Quotes & Invoices"].includes(page)&&role==="Owner")return <>
    <Text style={s.body}>Select a job to open its quotes and invoices.</Text>
    {jobs.map(j=><Row key={j.id} label={j.id+" · "+j.client} press={()=>{show(null);open(j.id,page)}}/>)}
   </>;
   if(page==="Job details")return <>
    <Text style={s.tag}>STAGE</Text>
    {stages.slice(0,-1).map(stage=><Row key={stage} label={stage} active={desk.current.stage===stage} press={()=>run(()=>db.execute("UPDATE beta_jobs SET stage=? WHERE id=?",[stage,linked]))}/>)}
    <Text style={s.tag}>ASSIGNED TO</Text>
    {["Owner","Technician"].map(worker=><Row key={worker} label={worker} active={desk.current.worker===worker} press={()=>run(()=>db.execute("INSERT INTO beta_fields(job,worker) VALUES(?,?) ON CONFLICT(job) DO UPDATE SET worker=excluded.worker",[linked,worker]))}/>)}
   </>;
   return <Text style={s.body}>{liveOnly}</Text>;
 }
 return <Modal visible onRequestClose={close} animationType="slide">
  <SafeAreaView style={s.page}><KeyboardAvoidingView style={{flex:1}} behavior="height">
   <View style={{paddingHorizontal:16}}><Row label="‹  Back" press={close}/></View>
   {page==="Settings"?<Settings {...settings} shortcuts={<ActionPicker list={four(local["quick"+role],shortcuts(role))} allowed={shortcuts(role)} save={v=>run(()=>put(db,"quick"+role,v))}/>}/>:
    <ScrollView contentContainerStyle={s.stack} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>{page}</Text>{content()}
    </ScrollView>}
  </KeyboardAvoidingView></SafeAreaView>
 </Modal>
}
const s=StyleSheet.create({
 page:{flex:1,backgroundColor:"#071311"},stack:{padding:16,gap:10,paddingBottom:64},
 title:{fontWeight:"800",color:"#eef8f6",fontSize:29},tag:{fontSize:13,letterSpacing:1,color:"#59e8d3",fontWeight:"700",marginTop:10},
 body:{color:"#daeae6",fontSize:16,lineHeight:24},box:{padding:16,borderRadius:16,backgroundColor:"#112724"},
 input:{color:"white",padding:16,fontSize:16,borderRadius:14,backgroundColor:"#152d28"}
});