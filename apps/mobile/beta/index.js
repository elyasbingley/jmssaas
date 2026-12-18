import {loadBook} from "./catalogue";
import {RecordBook,handles} from "./RecordBook";
import {Desk,More,shortcuts} from "./Desk";
import {put,snapshot,rows,punch} from "./field";
import {loadHome} from "./homeLayout";
import {four} from "../lib/fieldModel";
import {Bell,Row} from "../components/FieldUI";
import {Dashboard} from "./Dashboard";
import {Navigation} from "../components/FieldBar";
import {JobDocuments} from "./JobDocuments";
import {standard,loadPreferences,savePreferences,visitDefaults,listDefaults} from "./preferences";
import {Calendar,Editor} from "./Calendar";
import {events,key as today,attach,loadSchedule,timeline,byDate,clock,label} from "./schedule";
import {JobList} from "./JobList";
import {initial,jobRoute} from "./jobListModel";
import {Quick} from "./Navigation";

import {BackHandler} from "react-native";
import {CompletionPanel} from "./CompletionPanel";

import React, { useEffect, useRef, useState } from "react";
import { registerRootComponent } from "expo";
import { View, Text, Pressable, StatusBar, TextInput, ScrollView, KeyboardAvoidingView,
  StyleSheet, Animated, AccessibilityInfo, Vibration, Linking, Modal, Alert } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import Svg, {Path} from "react-native-svg";
import {allowCamera,importBatch} from "./photos";
import { Diary } from "./Diary";
import { Gallery } from "./Gallery";
import { db } from "./db";
import { initialise, addNote, allNotes, contact, pending, allPhotos } from "./store";

const mint="#59e8d3", ink="#071311", pale="#eef8f6", grey="#aac2bd";
const icons={
  phone:"M6 3H3C2 13 11 22 21 21V16L16 14L13 17Q9 15 7 11L10 8L8 3Z",
  route:"M3 10L21 3L14 21L11 13Z",
  photo:"M3 4H21V20H3ZM3 16L9 10L15 16L18 13L21 16M16 8H16.1",
  note:"M12 4H4V20H20V12M9 15L10 11L19 2L22 5L13 14Z",
  close:"M6 6L18 18M6 18L18 6",
  pin:"M12 22Q4 14 4 9A8 8 0 1 1 20 9Q20 14 12 22ZM15 9A3 3 0 1 1 9 9A3 3 0 1 1 15 9"
};
function Icon({name,color=mint}) {
  return <Svg width={21} height={21} viewBox="0 0 24 24"><Path d={icons[name]} stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" fill="none"/></Svg>;
}
function Button({label,icon,onPress,primary,disabled,selected}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled}
    onPress={onPress} style={({pressed})=>[s.btn,primary&&s.primary,pressed&&s.down,disabled&&{opacity:0.5}]}>
    {icon&&<Icon name={icon} color={primary?ink:mint}/>}
    <Text style={[s.buttonText,primary&&{color:ink}]}>{label}</Text>
  </Pressable>;
}
async function openContact(info,call) {
  try { await Linking.openURL(call ? info.dial : info.directions); }
  catch {
    if (!call) {
      try { await Linking.openURL(info.map); return; } catch {}
    }
    Alert.alert(call?"Dialler unavailable":"Maps unavailable",call?info.phone:info.address);
  }
}
class PhotoBoundary extends React.Component {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){
    if(!this.state.failed)return this.props.children;
    return <View style={s.header}><Text style={s.body}>Couldn’t display photos. Your saved items are still on the job.</Text>
      <View style={s.row}><Button label="Back to job" onPress={this.props.close}/></View></View>;
  }
}
function PhotoScreen(props) {
  const {Capture}=require("./Capture");
  return <Capture {...props}/>;
}
function App() {
  const [role,setRole]=useState("Owner"),[page,setPage]=useState(null),[linked,link]=useState(null);
  const [doc,setDoc]=useState(null);
  const [{local,entries},updateDesk]=useState({local:{},entries:[]});
  const [,redraw]=useState(0);
  useEffect(()=>{const t=setInterval(()=>redraw(v=>v+1),30000);return ()=>clearInterval(t)},[]);
  const [record,setRecord]=useState(null);
  function show(name,job=null,row=null){link(job);setRecord(row);setPage(name)}
  async function run(fn){
    if(lock.current)return false;
    lock.current=true;setBusy(true);
    try{
      await fn();
      const saved=await snapshot(db);loadBook(saved.local.book16);updateDesk(saved);
      setJobs(attach(await rows(db),await loadSchedule(db)));
      return true;
    }catch{Alert.alert("Couldn’t update practice data","Check your entries and reload before retrying.");return false}
    finally{lock.current=false;setBusy(false)}
  }
  const [calendar,setCalendar]=useState(()=>({day:today(),mode:"Week"}));
  const [booking,book]=useState(null);
  const [extraEvents,remember]=useState([]);
  async function editVisit(v){try{remember(await events(db));book(v)}catch{Alert.alert("Couldn’t load calendar")}}
  function commit(v,remove){
    setJobs(old=>old.map(j=>{
      if(j.id!==v.job)return j;
      const visits=j.visits.filter(item=>item.id!==v.id);
      if(!remove)visits.push(v);
      return {...j,visits:visits.sort(byDate)};
    }));
  }
  const [{tab,quick,detail,origin},route]=useState({tab:"Home",quick:false,detail:false});
  const [filters,setFilters]=useState(initial), listOffset=useRef(0);
  const transition=useRef(new Animated.Value(1)).current;
  const [rulesKey,bumpRules]=useState(0);
  const [queue,setQueue]=useState([]);
  const [jobs,setJobs]=useState([]), [id,select]=useState("B01");
  const [notes,setNotes]=useState([]), [photos,setPhotos]=useState([]);
  const [diaryKey,resetDiary]=useState(0);
  const [drafts,setDrafts]=useState({}), [sheet,setSheet]=useState(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const offsets=useRef({}), lock=useRef(false), scroll=useRef(null), fade=useRef(new Animated.Value(1)).current;
  const [systemReduce,setReduce]=useState(true);
  const [prefs,setPrefs]=useState(standard);
  const reduce=systemReduce||prefs.motion==="Reduced";
  async function changePreferences(input){
    if(lock.current||busy)return false;
    lock.current=true;setBusy(true);
    try{
      const next=await savePreferences(db,input);
      if(next.sort!==prefs.sort){
        listOffset.current=0;
        setFilters(old=>({...old,sort:next.sort}));
      }
      if(next.mode!==prefs.mode)setCalendar(old=>({...old,mode:next.mode}));
      setPrefs(next);
      return true;
    }catch{
      Alert.alert("Settings weren’t saved","Your previous settings are still in use.");
      return false;
    }finally{lock.current=false;setBusy(false)}
  }
  async function load() {
    setError("");
    try {
      await db.init();
      const rows=await initialise(db);
      const saved=await snapshot(db);loadBook(saved.local.book16);updateDesk(saved);setRole((await loadHome(db)).layout.role);
      setNotes(await allNotes(db));
      setPhotos(await allPhotos(db));
      setQueue(await pending(db));
      const loaded=attach(rows,await loadSchedule(db));
      if(!jobs.length){
        const settings=await loadPreferences(db);
        setPrefs(settings);
        setFilters(listDefaults(settings));
        setCalendar({day:today(),mode:settings.mode});
        route({tab:settings.launch,quick:false,detail:false});
      }
      setJobs(loaded);
    } catch { setError("Couldn’t open the practice diary."); }
  }
  useEffect(()=>{
    void load();
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(()=>{});
    const sub=AccessibilityInfo.addEventListener("reduceMotionChanged",setReduce);
    return ()=>sub.remove();
  },[]);
  useEffect(()=>{
    scroll.current?.scrollTo({y:0,animated:false});
    fade.setValue(reduce?1:0);
    if(!reduce) Animated.timing(fade,{toValue:1,duration:185,useNativeDriver:true}).start();
    return ()=>fade.stopAnimation();
  },[id,reduce]);
  const job=jobs.find(j=>j.id===id), info=job&&contact(job);
  const diary=notes.filter(n=>n.job===id), album=photos.filter(p=>p.job===id);
  const waiting=queue.filter(p=>p.job===id);
  const draft=drafts[id]||"";
  const accent={B01:"#ffd08a",B02:mint,B03:"#b6c9ff"}[id]||mint;
  async function save() {
    if(lock.current) return;
    lock.current=true;
    setBusy(true);
    let stored=false;
    try {
      await addNote(db,id,draft);
      stored=true;
      resetDiary(n=>n+1);
      setDrafts(d=>({...d,[id]:""}));
      setSheet(null);
      setNotes(await allNotes(db));
      try { if(prefs.vibrate==="On")Vibration.vibrate(12); } catch {}
      requestAnimationFrame(()=>scroll.current?.scrollTo({y:offsets.current.note||0,animated:!reduce}));
    } catch {
      if(stored) setError("Saved on this phone. Reload the diary to see it.");
      else Alert.alert("Note not saved","Your draft is still here. Try again.");
    } finally { lock.current=false; setBusy(false); }
  }
  const close=()=>{if(!lock.current) setSheet(null);};
  async function reloadNotes(){
    try{setNotes(await allNotes(db));}
    catch{setError("Saved on this phone. Reload to see the latest note.");}
  }
  async function refreshPhotos(){
    setPhotos(await allPhotos(db));
    setQueue(await pending(db));
  }
  async function exitPhotos(){
    setBusy(true);setSheet(null);
    try{await refreshPhotos();}catch{setError("Reload to see the latest photos.");}
    finally{setBusy(false);}
  }
  async function openPhotos(source){
    if(lock.current)return;
    lock.current=true;setBusy(true);
    try{
      if(source==="camera"){
        if(await allowCamera())setSheet("camera");
      }else{
        const added=[];
        try {await importBatch(id,row=>added.push(row));}
        finally {if(added.length){await refreshPhotos();setSheet("camera");}}
      }
    } catch {Alert.alert("Couldn’t open photos","Check available storage and try again. Added images stay in Review.");}
    finally{lock.current=false;setBusy(false);}
  }
  function startPhoto(){
    if(waiting.length){setSheet("camera");return;}
    Alert.alert("Add photo",id+"  /  "+job.client,[
      {text:"Cancel",style:"cancel"},{text:"Import",onPress:()=>openPhotos("import")},
      {text:"Camera",onPress:()=>openPhotos("camera")}
    ],{cancelable:true});
  }
  useEffect(()=>{
    transition.setValue(reduce?1:0.55);
    if(!reduce) Animated.timing(transition,{toValue:1,duration:145,useNativeDriver:true}).start();
    return ()=>transition.stopAnimation();
  },[tab,detail,reduce]);
  const go=target=>{if(!busy&&!lock.current)route(state=>jobRoute(state,target))};
  useEffect(()=>{
    const sub=BackHandler.addEventListener("hardwareBackPress",()=>{
      if(sheet||page)return false;
      if(tab==="Jobs"&&!detail&&!quick&&filters.scope){setFilters(listDefaults(prefs));return true}
      if(quick){go("dismiss");return true}
      if(tab==="Home")return false;
      go("back");return true;
    });
    return ()=>sub.remove();
  },[sheet,tab,quick,busy,page,detail,filters,prefs]);
  function openJob(target,kind=null){
    if(busy||lock.current)return;
    setDoc(kind);select(target);
    go("detail");
  }
  function choose(target){
    if(target==="close"){go("dismiss");return}
    if(jobs.some(j=>j.id===target)){openJob(target);return}
    if(target==="Job diary"||target==="Job photo"){
      go("detail");
      if(target==="Job photo")startPhoto();else setSheet("note");
    }else if(["Home","Jobs","Calendar"].includes(target))go(target);
    else{go("dismiss");show(target)}
  }
  const alerts=[
    ...queue.map(q=>({id:"p"+q.id,job:q.job,category:"Photos",title:q.job+" · Review photo",body:"A photo is waiting for review."})),
    ...entries.filter(x=>x.kind==="Task"&&!x.done).map(x=>({id:"t"+x.id,job:x.job,task:x,category:"Task",title:x.body,body:[x.job,x.priority,x.due].filter(Boolean).join(" · "),time:new Date(x.created).toLocaleString("en-AU")})),
    ...timeline(jobs,today()).filter(v=>v.day===today()&&v.job.worker===role).map(v=>({id:"v"+v.id+v.day+v.start,job:v.job.id,category:"Today",body:v.job.id+" · "+v.job.suburb,title:clock(v.start)+" · "+v.job.client}))
  ];
  const desk={record,newFor:c=>show("Job",null,c),role,setRole,page,show,local,entries,jobs,current:job,open:openJob,run,linked,alerts,clock:(name,jobId)=>run(()=>punch(db,role,name,jobId))};
  if(job&&sheet==="camera")return <SafeAreaView style={s.page}>
    <StatusBar barStyle="light-content"/>
    <PhotoBoundary close={exitPhotos}><PhotoScreen job={job} initial={waiting} onClose={exitPhotos}/></PhotoBoundary>
  </SafeAreaView>;
  return <SafeAreaView style={s.page}>
    <StatusBar barStyle="light-content"/>
    <View style={s.header}>
      <View style={s.between}><Text style={s.logo}>JMS <Text style={{color:mint}}> / PRACTICE</Text></Text><Text style={s.meta}>BETA 1.18.0</Text>{tab==='Home'&&<Bell count={alerts.filter(a=>!local['seen'+role]?.includes(a.id)).length} open={()=>show('Notifications')}/>}</View>
      {detail&&<View style={s.between}>
        <Pressable accessibilityRole="button" accessibilityLabel={origin==="Calendar"?"Back to calendar":"Back to jobs"} disabled={busy} onPress={()=>go("back")} style={{minHeight:48,justifyContent:"center"}}><Text style={s.phone}>‹  Back to {origin==="Calendar"?"calendar":"jobs"}</Text></Pressable>
        <Text style={s.meta}>{id}</Text>
      </View>}
    </View>
    {!!error&&<View style={s.block}><Text accessibilityRole="alert" style={s.body}>{error}</Text><View style={s.row}><Button label="Reload" onPress={load}/></View></View>}
    {!job&&!error&&<Text style={s.body}>Opening practice jobs…</Text>}
    {job&&<>
      <Animated.View style={{flex:1,opacity:transition}}>
      {tab==="Calendar"&&<Calendar entries={entries} prefs={prefs} jobs={jobs} open={openJob} {...calendar} change={(day,mode)=>setCalendar({day,mode})} commit={commit}/>}
      {tab==="Home"&&<Dashboard {...{jobs,notes,photos,queue,drafts,openContact,desk}} open={openJob}/>}
      {tab==="More"&&<More desk={desk}/>}
      {!!page&&handles(page)&&<RecordBook key={page} desk={desk}/>}
      {!!page&&!handles(page)&&<Desk key={page} desk={desk} settings={{prefs,save:changePreferences,busy,changed:()=>bumpRules(v=>v+1)}}/>}
      {tab==="Jobs"&&!detail&&<JobList role={role} create={()=>show("Job")} prefs={prefs} jobs={jobs} filters={filters} setFilters={setFilters} offset={listOffset} queue={queue} drafts={drafts} open={openJob}/>}
      <View style={{flex:1,display:detail?"flex":"none"}}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" style={{flex:1}} contentContainerStyle={s.stack}>
        <Animated.View style={{gap:16,opacity:fade,transform:[{translateY:fade.interpolate({inputRange:[0,1],outputRange:[9,0]})}]}}>
          <View style={s.card}>
            <View style={s.between}>
              <View style={s.avatar}><Text style={s.initials}>{job.client.split(" ").map(n=>n[0]).join("")}</Text></View>
              <View style={{flex:1,gap:3}}><Text style={s.name} accessibilityRole="header">{job.client}</Text><Text selectable style={s.phone}>{info.phone}</Text></View>
            </View>
            <Row label="Client profile" value="Details" press={()=>show("Client",id)}/>
            <View style={s.row}><Icon name="pin"/><Text selectable style={[s.body,{flex:1}]}>{info.address}</Text></View>
            <View style={s.row}><Button disabled={!info.phone} label="Call" icon="phone" onPress={()=>openContact(info,true)}/><Button label="Navigate" icon="route" onPress={()=>openContact(info,false)}/></View>
          </View>
          <View style={s.block}>
            <View style={s.between}><Text style={s.meta}>JOB SUMMARY</Text><Text style={[s.pill,{color:accent,backgroundColor:accent+"18"}]}>{job.stage}</Text></View>
            <Text style={s.heading}>{info.title}</Text>
            <Text style={s.body}>{job.summary}</Text>
            {detail&&<JobDocuments practiceRate={local.practiceRate16||0} setRate={value=>run(()=>put(db,"practiceRate16",value))} key={id} initialKind={doc} job={job} reduce={reduce} disabled={busy}/>}
            {detail&&role==="Owner"&&<>
              <Row label="Forms & Certificates" value={String((local.site17?.reports||[]).filter(r=>r.job===id).length)} press={()=>show("Forms & Certificates",id)}/>
              <Row label="Subcontractors" value={String((local.site17?.orders||[]).filter(r=>r.job===id).length)+" orders"} press={()=>show("Subcontractors",id)}/>
            </>}
            <Row label="Channels" value="Messages" press={()=>show("Channels",id)}/>
            <Row label="Job details" value={job.worker} press={()=>show("Job details",id)}/>
            {!!local["job:"+id]?.category&&<Text style={s.body}>{local["job:"+id].category}</Text>}
            {local["job:"+id]?.agencyJob&&<Text style={s.phone}>{local["job:"+id].agency} · {local["job:"+id].order} · {local["job:"+id].keys||"Not collected"}</Text>}
            <Row label={local["activity"+role]?.job===id?"Stop job timer":"Start job timer"} active={local["activity"+role]?.job===id} press={()=>desk.clock("Job",id)}/>
            <Text style={s.meta}>VISITS</Text>
            {job.visits.map(v=><Pressable key={v.id} accessibilityRole="button" disabled={busy} onPress={()=>editVisit(v)} style={{minHeight:48,justifyContent:"center"}}><Text style={s.phone}>{label(v.day)} · {clock(v.start)}  ›</Text></Pressable>)}
            <View style={s.row}><Button disabled={busy} label="+ Book visit" onPress={()=>editVisit(visitDefaults(today(),id,prefs))}/></View>
            <CompletionPanel key={id+"-"+rulesKey} job={id} disabled={busy} counts={{photos:album.length,notes:diary.length}}
              pending={waiting.length} draft={!!draft.trim()} photo={startPhoto} note={()=>setSheet("note")}/>
          </View>
          <View style={s.block}>
            <Text style={s.meta}>JOB RECORDS</Text>
            {["Task","Contact","Asset","Form","Subcontractor","Communication"].map(kind=><View key={kind} style={{gap:6}}>
              <Row label={"+ "+kind} press={()=>show(kind,id)}/>
              {entries.filter(x=>x.job===id&&x.kind===kind).map(x=>
                <Row key={x.id} label={(x.done?"✓ ":"")+x.body} value={kind==="Task"?x.status:undefined} press={()=>show(kind,id,x)}/>)}
            </View>)}
          </View>
          <View style={s.block}>
            <Text style={s.meta}>JOB TOOLS</Text>
            {["Roof area","Linear runs","Material tally","Concrete","Material order","Leak check"].map(kind=><View key={kind} style={{gap:5}}>
              <Row label={"+ "+kind} press={()=>show(kind,id)}/>
              {entries.filter(x=>x.job===id&&x.kind===kind).map(x=><Row key={x.id} label={x.body} press={()=>show(kind,id,x)}/>)}
            </View>)}
          </View>
          <View style={s.section} onLayout={e=>{offsets.current.photo=e.nativeEvent.layout.y;}}>
            <Gallery key={id} job={id} album={album} reduce={reduce} refresh={refreshPhotos}/>
          </View>
          <View style={s.section} onLayout={e=>{offsets.current.note=e.nativeEvent.layout.y;}}>
            <Diary key={id+"-"+diaryKey} job={id} notes={diary} reload={reloadNotes} disabled={busy} reduce={reduce}/>
          </View>
          <Text style={s.hint}>Sample contacts and public locations. Notes and photos stay in JMS Beta on this phone.</Text>
        </Animated.View>
      </ScrollView>
      <View style={s.dock}>
        <Button icon="photo" label={waiting.length?"Review ("+waiting.length+")":"Add photo"} primary disabled={busy} onPress={startPhoto}/>
        <Button icon="note" label={draft?"Edit draft":"Add note"} disabled={busy} onPress={()=>setSheet("note")}/>
      </View>

      </View>
      </Animated.View>
      <Navigation active={tab} disabled={busy} go={target=>{if(target==="Jobs"){setFilters(listDefaults(prefs));listOffset.current=0}go(target)}}/>
      {booking&&<Editor jobs={[job]} initial={booking} rows={[...timeline(jobs,today()),...extraEvents]} close={()=>book(null)} commit={(v,remove)=>{commit(v,remove);book(null);setCalendar({day:v.day,mode:"Day"})}}/>}
      {quick&&<Quick actions={four(local["quick"+role],shortcuts(role))} jobs={jobs} job={job} waiting={waiting.length} draft={draft} close={()=>go("dismiss")} choose={choose}/>}
      <Modal visible={sheet==="note"} transparent animationType={reduce?"none":"slide"} onRequestClose={close}>
        <SafeAreaView style={s.overlay}>
          <KeyboardAvoidingView behavior="height" style={{flex:1,justifyContent:"flex-end"}}>
            <View style={s.panel}>
              <View style={s.between}><Text style={s.heading}>{id}  /  Job note</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={s.close}><Icon name="close"/></Pressable>
              </View>
              {sheet==="note"?<>
                <TextInput autoFocus multiline editable={!busy} style={s.input} value={draft} accessibilityLabel="Practice note"
                  onChangeText={v=>setDrafts(d=>({...d,[id]:v}))} placeholder="What did you find or complete?" placeholderTextColor={grey} maxLength={4000}/>
                <View style={s.row}><Button label="Close" onPress={close} disabled={busy}/><Button label="Save note" primary disabled={busy||!draft.trim()} onPress={()=>save()}/></View>
              </>:null}
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>}
  </SafeAreaView>;
}
function Root(){return <SafeAreaProvider><App/></SafeAreaProvider>;}
registerRootComponent(Root);

const row={flexDirection:"row",alignItems:"center",gap:10};
const surface={backgroundColor:"#112321",borderRadius:22,borderColor:"#24403c",borderWidth:1};
const s=StyleSheet.create({
  page:{flex:1,backgroundColor:ink},
  header:{paddingHorizontal:19,paddingTop:12,paddingBottom:14,gap:16},
  between:{...row,justifyContent:"space-between",gap:14},
  row,logo:{fontSize:16,fontWeight:"900",letterSpacing:0.7,color:pale},
  meta:{color:grey,fontFamily:"monospace",fontSize:12,fontWeight:"bold",letterSpacing:1.4},
  stack:{paddingHorizontal:18,paddingTop:4,paddingBottom:24},
  card:{...surface,padding:18,gap:18},
  avatar:{width:54,height:54,borderRadius:27,backgroundColor:"#1d4742",alignItems:"center",justifyContent:"center"},
  initials:{fontSize:19,color:mint,fontWeight:"800"},
  name:{fontSize:25,color:pale,fontWeight:"700",letterSpacing:-0.7},
  phone:{color:mint,fontSize:17,fontVariant:["tabular-nums"]},
  block:{paddingHorizontal:6,gap:8},
  section:{paddingHorizontal:6,paddingTop:18,borderTopWidth:1,borderColor:"#203431",gap:12},
  heading:{fontSize:22,color:pale,fontWeight:"700",letterSpacing:-0.4,flexShrink:1},
  body:{fontSize:17,lineHeight:25,color:"#deebe8"},
  hint:{fontSize:14,lineHeight:21,color:grey},
  pill:{fontSize:13,fontWeight:"700",paddingHorizontal:12,paddingVertical:6,borderRadius:20,flexShrink:1},
  btn:{...row,flex:1,minHeight:52,paddingHorizontal:8,paddingVertical:10,justifyContent:"center",borderRadius:16,backgroundColor:"#1c3532"},
  buttonText:{fontWeight:"700",fontSize:16,color:pale,flexShrink:1,textAlign:"center"},
  primary:{backgroundColor:mint},down:{opacity:0.78,transform:[{scale:0.97}]},
  entry:{...surface,padding:15,borderRadius:14},
  thumb:{height:102,width:108,borderRadius:14,backgroundColor:"#1c3532"},
  dock:{...row,paddingHorizontal:18,paddingVertical:5,borderTopWidth:1,borderColor:"#23403a",backgroundColor:ink},
  overlay:{flex:1,backgroundColor:"#000a"},
  close:{width:48,height:48,alignItems:"center",justifyContent:"center"},
  panel:{...surface,padding:18,gap:14},
  input:{backgroundColor:ink,color:pale,fontSize:17,textAlignVertical:"top",minHeight:110,maxHeight:168,borderRadius:14,padding:14}
});
