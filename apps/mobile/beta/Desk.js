import {CommsDesk} from "./CommsDesk";
import {canOpen} from "./communications";
import {SiteDesk} from "./SiteDesk";
import {TradeDesk} from "./TradeDesk";
import {Feed} from "../components/Daybook";
import {TimeScreen} from "./TimeScreen";
import {seenIds} from "./workweek";
import React,{useState} from "react";
import {Alert,View,Modal,Text,TextInput,ScrollView,KeyboardAvoidingView,StyleSheet} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {Row,ActionPicker} from "../components/FieldUI";
import {four} from "../lib/fieldModel";
import {Settings} from "./Settings";
import {contact} from "./store";
import {clients} from "./records";
import {put,createJob,stages} from "./field";
import {db} from "./db";
const modules=[["Tasks",false],["B2B & Referrals",true],["Subcontractors",true],["Real Estate & Strata",true],["Automation & Messaging",true],["Forms & Certificates",true],["Team/Staff",true],["My Timesheet",false],["Inventory",false],["Price Book",false],["Clients",false],["Quotes & Invoices",false],["Channels",false],["Schedule / Dispatch",true],["Inbox",true],["Google Posts",true],["Blog Posts",true],["Compliance (tickets, licences, insurances)",false],["Knowledge Base",false],["Notes",false],["UI Settings",false]];
const liveOnly="Available when signed in to JMS. This practice build stays offline.";
export function shortcuts(role){
 return ["Job","Task","Note","Client","Calendar","Jobs","Settings","Notifications","My Timesheet","Job diary","Job photo","Inventory","Price Book","Channels",...(role==="Owner"?["Quote","Invoice","Forms & Certificates","Subcontractors","Inbox","Automation & Messaging","Google Posts","Blog Posts"]:[]),"Notes","Tasks","Clients","Home"];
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
 const [draft,patch]=useState({client:desk.record?.body||"",title:"",phone:desk.record?.phone||"",summary:"",suburb:desk.record?.address||desk.record?.suburb||"",stage:stages[0],worker:role});
 const [pending,wait]=useState(false);
 const close=()=>{if(!pending)show(null)};
 const field=(name,label)=><TextInput key={name} style={s.input} placeholderTextColor="#abc1bc" placeholder={label} accessibilityLabel={label} value={draft[name]} onChangeText={value=>patch({...draft,[name]:value})} maxLength={180}/>;

 const save=async()=>{
   if(pending)return;
   wait(true);
   try{
     let id;
     const ok=await run(async()=>{
       id=await createJob(db,draft);
     });
     if(ok){show(null);if(id)open(id)}
   }finally{wait(false)}
 };
 const seen=local["seen"+role]||[];
 const mark=ids=>run(()=>put(db,"seen"+role,seenIds(seen,ids)));
 function content(){
   if(page==="Job")return <>
     {field("title","Job title *")}{field("client","Client name *")}
     <ScrollView horizontal contentContainerStyle={{gap:6}}>{clients(jobs,entries,contact).map(c=><Row key={c.body} label={c.body} active={c.body===draft.client} press={()=>patch({...draft,client:c.body,phone:c.phone||"",suburb:c.address||c.suburb||""})}/>)}</ScrollView>
     {field("suburb","Site address or suburb *")}{field("phone","Phone")}{field("summary","Description")}
     <Text style={s.tag}>ASSIGN TO</Text>
     {["Owner","Technician"].map(worker=><Row key={worker} label={worker} active={worker===draft.worker} press={()=>patch({...draft,worker})}/>)}
     <Text style={s.tag}>STAGE</Text>
     {stages.slice(0,-1).map(stage=><Row key={stage} label={stage} active={stage===draft.stage} press={()=>patch({...draft,stage})}/>)}
     <Row label="Create job" active press={()=>draft.title.trim()&&draft.client.trim()&&draft.suburb.trim()?save():Alert.alert("Enter a title, client and site")}/>
   </>;
   if(page==="Notifications")return <Feed items={desk.alerts.map(a=>({...a,read:seen.includes(a.id)}))}
      mark={mark} open={async id=>{
       const a=desk.alerts.find(x=>x.id===id);
       if(!a)return;
       if(!seen.includes(id))await mark([id]);
       if(a.task)show("Task",a.job,a.task);
       else{show(null);open(a.job)}
      }}/>;
   if(["Quote","Invoice","Quotes & Invoices"].includes(page)&&role==="Owner")return <>
    <Text style={s.body}>Select a job to open its quotes and invoices.</Text>
    {jobs.map(j=><Row key={j.id} label={j.id+" · "+j.client} press={()=>{show(null);open(j.id,page)}}/>)}
   </>;
   return <Text style={s.body}>{liveOnly}</Text>;
 }
 if(canOpen(role,page))return <CommsDesk desk={desk}/>;
 if(role==="Owner"&&["Forms & Certificates","Subcontractors"].includes(page))return <SiteDesk desk={desk}/>;
 if(page==="Inventory"||page==="Price Book")return <TradeDesk desk={desk}/>;
 if(page==="My Timesheet")return <TimeScreen desk={desk}/>;
 return <Modal visible onRequestClose={close} animationType="slide">
  <SafeAreaView style={s.page}><KeyboardAvoidingView style={{flex:1}} behavior="height">
   <View style={{paddingHorizontal:16}}><Row label="‹  Back" press={close}/></View>
   {page==="Settings"?<Settings {...settings} shortcuts={<ActionPicker list={four(local["quick"+role],shortcuts(role))} allowed={shortcuts(role)} save={v=>run(()=>put(db,"quick"+role,v))}/>}/>:
    <ScrollView contentContainerStyle={s.stack} keyboardShouldPersistTaps="handled">
      {page!=="Notifications"&&<Text style={s.title}>{page}</Text>}{content()}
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