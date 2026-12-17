import React,{useState} from "react";
import {Alert,View,Text,ScrollView,Pressable,StyleSheet,Modal,TextInput,KeyboardAvoidingView} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import * as math from "../../../packages/shared/src/timesheets";
import {Choice,WeekStats} from "../components/Daybook";
import {weekData,stamp,inputTime} from "./workweek";
import {key,shift,label,clock} from "./schedule";
import {manualTime} from "./field";
import {db} from "./db";

const time=t=>{const d=new Date(t);return clock(d.getHours()*60+d.getMinutes())};
export function TimeScreen({desk}){
 const {entries,role,run,show,jobs}=desk;
 const current=math.weekStartOf(key());
 const [week,setWeek]=useState(current),[draft,setDraft]=useState(null),[busy,wait]=useState(false);
 const now=new Date().toISOString();
 const data=weekData(desk,week,now,math);
 const legacy=entries.filter(e=>e.kind==="Timesheet"&&!e.role&&e.body.startsWith(role+" · "));
 const [history,expand]=useState(false);
 function edit(row){
  const end=week===current?Date.now():+new Date(week+"T17:00:00");
  setDraft({...row,start:stamp(row.start??end-(row.type==="Shift"?8:1)*3600000),end:stamp(row.end??end)});
 }
 const patch=value=>setDraft(d=>({...d,...value}));
 const close=()=>{if(!busy){if(draft)setDraft(null);else show(null)}};
 async function save(archived=false){
  if(busy)return;
  const prior=entries.find(x=>x.id===draft.id);
  const start=prior&&stamp(prior.start)===draft.start?prior.start:inputTime(draft.start);
  const end=prior&&stamp(prior.end)===draft.end?prior.end:inputTime(draft.end);
  if(!archived&&(!Number.isFinite(start)||!Number.isFinite(end)||start>=end||end>Date.now()))return Alert.alert("Check your times","Use YYYY-MM-DD HH:MM. Finish must be after start and no later than now.");
  if(!archived&&draft.type==="Job"&&!draft.job)return Alert.alert("Pick a job");
  const row=archived?prior:{...draft,start,end,job:draft.type==="Job"?draft.job:null};
  wait(true);
  try{
    if(await run(()=>manualTime(db,role,{...row,archived}))){
       if(!archived)setWeek(math.weekStartOf(key(new Date(start))));
       setDraft(null);
    }
  }finally{wait(false)}
 }
 function entry(row){
  const running=row.end==null;
  const nextDay=!running&&key(new Date(row.end))!==key(new Date(row.start));
  return <Pressable key={row.id} accessibilityRole="button" onPress={()=>{
    if(!running)return edit(row);
    Alert.alert(row.type==="Shift"?"Clock off?":"Stop activity?",row.type==="Shift"?"This will also stop any active timer.":"The shift will keep running.",[{text:"Cancel"},{text:"Stop",onPress:()=>row.type==="Shift"?desk.clock():desk.clock(row.type,row.job)}]);
  }} style={({pressed})=>[s.item,pressed&&{opacity:.6}]}>
    <View style={{flex:1,gap:5}}>
      <Text style={s.heading}>{row.job?row.job+" · "+jobs.find(j=>j.id===row.job)?.client:row.type}</Text>
      <Text style={s.body}>{time(row.start)} – {running?"Running":time(row.end)+(nextDay?" · "+label(key(new Date(row.end))):"")}</Text>
      {!!row.note&&<Text style={s.body}>{row.note}</Text>}
    </View>
    <Text style={s.link}>{running?"Stop":math.formatMinutes(math.entryMinutes(row,now))+"  ›"}</Text>
  </Pressable>
 }
 function field(k,title){
   return <View style={{gap:6}}><Text style={s.body}>{title}</Text>
    <TextInput accessibilityLabel={title} style={s.input} value={draft[k]||""} onChangeText={v=>patch({[k]:v})} editable={!busy} placeholder={k==="note"?"Optional":"YYYY-MM-DD HH:MM"} placeholderTextColor="#aac2bd"/>
   </View>
 }
 return <Modal visible onRequestClose={close} animationType="slide">
   <SafeAreaView style={{flex:1,backgroundColor:"#071311"}}><KeyboardAvoidingView style={{flex:1}} behavior="height">
    <View style={[s.row,{paddingHorizontal:16,paddingVertical:8}]}><Choice label="‹ Back" onPress={close}/><Text style={s.title}>{draft?(draft.id?"Edit ":"New ")+(draft.type==="Shift"?"shift":"activity"):"My Timesheet"}</Text></View>
    <ScrollView key={draft?"edit":week} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:16,paddingBottom:48,gap:12}}>
    {draft?<View style={s.card}>
      {draft.type!=="Shift"&&<View style={s.row}>{["Job","Travel","Break","Admin"].map(type=><Choice key={type} label={type} selected={draft.type===type} onPress={()=>patch({type})}/>)}</View>}
      {draft.type==="Job"&&jobs.map(j=><Choice key={j.id} label={j.id+" · "+j.client} selected={draft.job===j.id} onPress={()=>patch({job:j.id})}/>)}
      {field("start","Start · local time")}{field("end","Finish · local time")}
      <Text style={s.body}>YYYY-MM-DD HH:MM · 24-hour time</Text>
      {field("note","Note")}
      <Choice label="Save" selected disabled={busy} onPress={()=>save()}/>
      {!!draft.id&&<Choice label="Remove entry" disabled={busy} onPress={()=>Alert.alert("Remove entry?","This removes it from the weekly totals.",[{text:"Cancel"},{text:"Remove",style:"destructive",onPress:()=>save(true)}])}/>}
    </View>:<>
     <View style={[s.row,{justifyContent:"space-between"}]}>
       <Choice label="‹" onPress={()=>setWeek(shift(week,-7))}/>
       <Pressable onPress={()=>setWeek(current)} style={{flex:1,alignItems:"center"}}>
        <Text style={s.heading}>{label(week).split(" ").slice(0,2).join(" ")} – {label(shift(week,6))}</Text>
        <Text style={s.link}>{current===week?"This week":"Return to this week"}</Text>
       </Pressable>
       <Choice label="›" disabled={week>=current} onPress={()=>setWeek(shift(week,7))}/>
     </View>
     <WeekStats {...data} format={math.formatMinutes}/>
     <View style={s.row}>
       <Choice label="+ Add shift" onPress={()=>edit({type:"Shift"})}/>
       <Choice label="+ Add activity" onPress={()=>edit({type:"Job"})}/>
     </View>
     {!data.summaries.length&&!data.loose.length&&<Text style={s.body}>Nothing recorded this week.</Text>}
     {data.summaries.map(r=><View key={r.shift.id} style={s.card}>
       <Text style={s.link}>{label(r.day)}  ·  {math.formatMinutes(r.paidMinutes)} paid</Text>
       {entry(r.shift)}
       {!!r.flags.length&&<Text style={{color:"#ffcf87"}}>{r.flags.map(f=>math.SHIFT_FLAG_LABELS[f]).join(" · ")}</Text>}
       {r.activities.map(entry)}
       {r.unallocatedMinutes>0&&<Text style={s.body}>Unallocated · {math.formatMinutes(r.unallocatedMinutes)}</Text>}
     </View>)}
     {!!data.loose.length&&<View style={s.card}><Text style={s.heading}>Outside a shift</Text><Text style={s.body}>These activities are excluded from paid hours.</Text>{data.loose.map(a=><View key={a.id}><Text style={s.link}>{label(key(new Date(a.start)))}</Text>{entry(a)}</View>)}</View>}
     {!!legacy.length&&<><Choice label={"Earlier beta records ("+legacy.length+")"} onPress={()=>expand(!history)}/>
      {history&&<View style={s.card}><Text style={s.body}>Earlier versions saved text only. These entries are excluded from totals.</Text>{legacy.map(e=><Text key={e.id} style={s.body}>{e.body}</Text>)}</View>}</>}
    </>}
    </ScrollView>
   </KeyboardAvoidingView></SafeAreaView>
 </Modal>
}
const s=StyleSheet.create({
 row:{flexDirection:"row",flexWrap:"wrap",alignItems:"center",gap:8},
 title:{fontSize:24,color:"#eef8f6",fontWeight:"800"},
 card:{gap:12,padding:16,borderRadius:20,backgroundColor:"#112724",borderWidth:1,borderColor:"#26453f"},
 item:{flexDirection:"row",gap:8,alignItems:"center",paddingTop:12,borderTopWidth:1,borderColor:"#2b4b45",minHeight:54},
 heading:{fontSize:16,fontWeight:"700",color:"#eef8f6"},
 link:{color:"#59e8d3",fontWeight:"700",fontSize:15},
 body:{fontSize:14,lineHeight:21,color:"#aac2bd"},
 input:{backgroundColor:"#071311",borderRadius:14,padding:14,fontSize:16,color:"#eef8f6"}
});