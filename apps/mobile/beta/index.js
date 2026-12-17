
import React, { useEffect, useRef, useState } from "react";
import { registerRootComponent } from "expo";
import { View, Text, FlatList, Pressable, StatusBar, TextInput, ScrollView, KeyboardAvoidingView,
  StyleSheet, Animated, AccessibilityInfo, Vibration, Linking, Modal, Image, Alert } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import Svg, {Path} from "react-native-svg";
import {allowCamera,importBatch} from "./photos";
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
  const [queue,setQueue]=useState([]);
  const [jobs,setJobs]=useState([]), [id,select]=useState("B01");
  const [notes,setNotes]=useState([]), [photos,setPhotos]=useState([]);
  const [drafts,setDrafts]=useState({}), [sheet,setSheet]=useState(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState("");
  const offsets=useRef({}), lock=useRef(false), scroll=useRef(null), fade=useRef(new Animated.Value(1)).current;
  const [reduce,setReduce]=useState(true);
  async function load() {
    setError("");
    try {
      await db.init();
      const rows=await initialise(db);
      setNotes(await allNotes(db));
      setPhotos(await allPhotos(db));
      setQueue(await pending(db));
      setJobs(rows);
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
  const accent={B01:"#ffd08a",B02:mint,B03:"#b6c9ff"}[id];
  async function save() {
    if(lock.current) return;
    lock.current=true;
    setBusy(true);
    let stored=false;
    try {
      await addNote(db,id,draft);
      stored=true;
      setDrafts(d=>({...d,[id]:""}));
      setSheet(null);
      setNotes(await allNotes(db));
      try { Vibration.vibrate(12); } catch {}
      requestAnimationFrame(()=>scroll.current?.scrollTo({y:offsets.current.note||0,animated:!reduce}));
    } catch {
      if(stored) setError("Saved on this phone. Reload the diary to see it.");
      else Alert.alert("Note not saved","Your draft is still here. Try again.");
    } finally { lock.current=false; setBusy(false); }
  }
  const close=()=>{if(!lock.current) setSheet(null);};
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
  if(job&&sheet==="camera")return <SafeAreaView style={s.page}>
    <StatusBar barStyle="light-content"/>
    <PhotoBoundary close={exitPhotos}><PhotoScreen job={job} initial={waiting} onClose={exitPhotos}/></PhotoBoundary>
  </SafeAreaView>;
  return <SafeAreaView style={s.page}>
    <StatusBar barStyle="light-content"/>
    <View style={s.header}>
      <View style={s.between}><Text style={s.logo}>JMS <Text style={{color:mint}}> / BETA</Text></Text><Text style={s.meta}>PRACTICE  •  1.2.1</Text></View>
      <View style={s.row}>{jobs.map(j=><Button key={j.id} label={j.id+(queue.some(p=>p.job===j.id)?" •":"")} selected={j.id===id} primary={j.id===id}
        disabled={busy} onPress={()=>{if(!lock.current) select(j.id);}}/>)}</View>
    </View>
    {!!error&&<View style={s.block}><Text accessibilityRole="alert" style={s.body}>{error}</Text><View style={s.row}><Button label="Reload" onPress={load}/></View></View>}
    {!job&&!error&&<Text style={s.body}>Opening practice jobs…</Text>}
    {job&&<>
      <ScrollView ref={scroll} style={{flex:1}} contentContainerStyle={s.stack}>
        <Animated.View style={{gap:16,opacity:fade,transform:[{translateY:fade.interpolate({inputRange:[0,1],outputRange:[9,0]})}]}}>
          <View style={s.card}>
            <View style={s.between}>
              <View style={s.avatar}><Text style={s.initials}>{job.client.split(" ").map(n=>n[0]).join("")}</Text></View>
              <View style={{flex:1,gap:3}}><Text style={s.name} accessibilityRole="header">{job.client}</Text><Text selectable style={s.phone}>{info.phone}</Text></View>
            </View>
            <View style={s.row}><Icon name="pin"/><Text selectable style={[s.body,{flex:1}]}>{info.address}</Text></View>
            <View style={s.row}><Button label="Call" icon="phone" onPress={()=>openContact(info,true)}/><Button label="Navigate" icon="route" onPress={()=>openContact(info,false)}/></View>
          </View>
          <View style={s.block}>
            <View style={s.between}><Text style={s.meta}>JOB SUMMARY</Text><Text style={[s.pill,{color:accent,backgroundColor:accent+"18"}]}>{job.stage}</Text></View>
            <Text style={s.heading}>{info.title}</Text>
            <Text style={s.body}>{job.summary}</Text>
          </View>
          <View style={s.section} onLayout={e=>{offsets.current.photo=e.nativeEvent.layout.y;}}>
            <Text style={s.meta}>PHOTOS  /  {album.length}</Text>
            {album.length===0?<Text style={s.hint}>Take a photo or choose one from your phone.</Text>:
              <FlatList horizontal data={album} keyExtractor={item=>String(item.id)} initialNumToRender={4} windowSize={3}
                contentContainerStyle={{gap:10}} renderItem={({item:p})=><Pressable accessibilityRole="button" accessibilityLabel={"View photo "+p.id} key={p.id} onPress={()=>setSheet(p.uri)}>
                <Image source={{uri:p.uri}} style={s.thumb} resizeMethod="resize"/>
              </Pressable>}/>}
          </View>
          <View style={s.section} onLayout={e=>{offsets.current.note=e.nativeEvent.layout.y;}}>
            <Text style={s.meta}>JOB DIARY  /  {diary.length}</Text>
            {!diary.length&&<Text style={s.hint}>No notes yet. What did you find on site?</Text>}
            {diary.map(n=><View key={n.id} style={s.entry}><Text selectable style={s.body}>{n.body}</Text></View>)}
          </View>
          <Text style={s.hint}>Sample contacts and public locations. Notes and photos stay in JMS Beta on this phone.</Text>
        </Animated.View>
      </ScrollView>
      <View style={s.dock}>
        <Button icon="photo" label={waiting.length?"Review ("+waiting.length+")":"Add photo"} primary disabled={busy} onPress={startPhoto}/>
        <Button icon="note" label={draft?"Edit draft":"Add note"} disabled={busy} onPress={()=>setSheet("note")}/>
      </View>

      <Modal visible={!!sheet&&sheet!=="camera"} transparent animationType={reduce?"none":"slide"} onRequestClose={close}>
        <SafeAreaView style={s.overlay}>
          <KeyboardAvoidingView behavior="height" style={{flex:1,justifyContent:"flex-end"}}>
            <View style={[s.panel,sheet!=="note"&&{flex:1}]}>
              <View style={s.between}><Text style={s.heading}>{id}  /  {sheet==="note"?"Job note":"Photo"}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={s.close}><Icon name="close"/></Pressable>
              </View>
              {sheet==="note"?<>
                <TextInput autoFocus multiline editable={!busy} style={s.input} value={draft} accessibilityLabel="Practice note"
                  onChangeText={v=>setDrafts(d=>({...d,[id]:v}))} placeholder="What did you find or complete?" placeholderTextColor={grey} maxLength={500}/>
                <View style={s.row}><Button label="Close" onPress={close} disabled={busy}/><Button label="Save note" primary disabled={busy||!draft.trim()} onPress={()=>save()}/></View>
              </>:sheet&&sheet!=="camera"&&<Image source={{uri:sheet}} style={{flex:1}} resizeMode="contain" resizeMethod="resize"/>}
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
  row,logo:{fontSize:19,fontWeight:"900",letterSpacing:0.7,color:pale},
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
  dock:{...row,paddingHorizontal:18,paddingVertical:14,borderTopWidth:1,borderColor:"#23403a",backgroundColor:"#0d1c1b"},
  overlay:{flex:1,backgroundColor:"#000a"},
  close:{width:48,height:48,alignItems:"center",justifyContent:"center"},
  panel:{...surface,padding:18,gap:14},
  input:{backgroundColor:ink,color:pale,fontSize:17,textAlignVertical:"top",minHeight:110,maxHeight:168,borderRadius:14,padding:14}
});
