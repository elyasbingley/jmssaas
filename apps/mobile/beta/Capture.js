import {Editor,Picture} from "./Markup";
import React, {useEffect,useRef,useState} from "react";
import {Alert,AppState,FlatList,BackHandler,Pressable,Text,View,StyleSheet,Vibration,useWindowDimensions} from "react-native";
import {allowCamera,stage,importBatch} from "./photos";
import {File,Paths} from "expo-file-system";
import {db} from "./db";
import {decide,finish} from "./store";

const mint="#59e8d3";
function Action({label,onPress,color="#1d3533",disabled=false}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({pressed})=>[s.btn,{backgroundColor:color,opacity:disabled?0.45:pressed?0.7:1}]}>
    <Text style={[s.btnText,color===mint&&{color:"#06231c"}]}>{label}</Text>
  </Pressable>;
}
function buzz(){try{Vibration.vibrate(14);}catch{}}
class PreviewBoundary extends React.Component {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  componentDidCatch(){this.props.onFail();}
  render(){return this.state.failed?null:this.props.children;}
}
function Preview({camera,onReady,onFail}) {
  const {CameraView}=require("expo-camera");
  return <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" mode="picture"
    onCameraReady={onReady} onMountError={onFail}/>;
}
export function Capture({job,initial,onClose}) {
  const [editing,setEditing]=useState(null),[refresh,bump]=useState(0);
  const [items,setItems]=useState(initial), [review,setReview]=useState(initial.length>0);
  const [index,setIndex]=useState(Math.max(0,initial.findIndex(p=>!p.decision)));
  const [granted,setGranted]=useState(initial.length===0);
  const [ready,setReady]=useState(false),[active,setActive]=useState(AppState.currentState==="active");
  const [busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const camera=useRef(null), list=useRef(null), lock=useRef(false), moving=useRef(false);
  const {width}=useWindowDimensions();
  const current=items[index], kept=items.filter(p=>p.decision==="keep").length;
  const removed=items.filter(p=>p.decision==="delete").length;
  const complete=items.length>0&&kept+removed===items.length;
  useEffect(()=>{
    const sub=AppState.addEventListener("change",state=>{
      setActive(state==="active");
      if(state!=="active") setReady(false);
    });
    const back=BackHandler.addEventListener("hardwareBackPress",()=>{close();return true;});
    return ()=>{sub.remove();back.remove();};
  },[]);
  const failPreview=()=>{setReady(false);setFailed(true);setGranted(false);};
  function enable(){
    perform(async()=>{
      const allowed=await allowCamera();
      setGranted(allowed);setFailed(false);
    },"Camera unavailable. You can still import.");
  }
  function close(){ if(!lock.current) onClose(); }
  function change(mode){
    if(lock.current) return;
    moving.current=false;
    setReady(false);
    setFailed(false);
    setIndex(Math.max(0,items.findIndex(p=>!p.decision)));
    setReview(mode);
  }
  async function perform(fn,message) {
    if(lock.current) return;
    lock.current=true;setBusy(true);
    try {await fn();}
    catch { Alert.alert("JMS Beta",message); }
    finally {lock.current=false;setBusy(false);}
  }
  function take(){
    if(!ready||!camera.current)return;
    perform(async()=>{
      const shot=await camera.current.takePictureAsync({quality:0.86,exif:false});
      const row=await stage(job.id,{uri:shot.uri,mimeType:"image/jpeg"});
      setItems(prev=>prev.concat(row));
      buzz();
      try{await new File(shot.uri).delete();}catch{}
    },"Couldn’t save the shot. Check available space and try again.");
  }
  function pick(){
    perform(async()=>{
      const start=items.length;
      if(await importBatch(job.id,row=>setItems(prev=>prev.concat(row)))){
        setReady(false);setIndex(start);setReview(true);
      }
    },"Import stopped. Any photos already added are in Review. Use JPEG, PNG or WebP.");
  }
  function choose(choice){
    if(!current||moving.current)return;
    perform(async()=>{
      await decide(db,job.id,current.id,choice);
      const next=items.map(p=>p.id===current.id?{...p,decision:choice}:p);
      setItems(next);buzz();
      let target=next.findIndex((p,i)=>i>index&&!p.decision);
      if(target<0)target=next.findIndex(p=>!p.decision);
      if(target>=0){
        setIndex(target);
        list.current?.scrollToIndex({index:target,animated:false});
      }
    },"Couldn’t save that choice. Try again.");
  }
  function commit(){
    perform(async()=>{
      const discard=await finish(db,job.id,items);
      let leftover=0;
      for(const uri of discard) {
        try {
          const file=new File(uri);
          if(!file.name.startsWith("capture-"+job.id+"-") || file.uri!==new File(Paths.document,file.name).uri) throw Error("Unexpected path");
          if(file.exists) await file.delete();
        } catch {leftover++;}
      }
      if(leftover) Alert.alert("Review saved","Some discarded copies could not be cleared from app storage.");
      buzz();onClose();
    },"Couldn’t finish review. Reopen the job and try again.");
  }
  function confirm(){
    if(!complete||lock.current)return;
    if(!removed)return commit();
    Alert.alert("Delete "+removed+" from this batch?","Only the selected beta copies will be removed. Gallery originals stay on your phone.",[
      {text:"Go back",style:"cancel"},{text:"Delete "+removed,style:"destructive",onPress:commit}
    ]);
  }
  return <View style={s.screen}>
      <View style={s.bar}>
        <View style={{flex:2}}><Text style={s.meta}>{job.id}   /   {review?"REVIEW":"CAMERA"}</Text>
          <Text style={s.title} numberOfLines={1}>{job.client}</Text></View>
        <Action label={items.length?"Save & exit":"Close"} disabled={busy} onPress={close}/>
      </View>
      {review&&current?<>
        <FlatList horizontal pagingEnabled ref={list} data={items} style={{flex:1}} extraData={width}
          initialScrollIndex={index} getItemLayout={(_,i)=>({length:width,offset:width*i,index:i})}
          initialNumToRender={1} maxToRenderPerBatch={2} windowSize={3} keyExtractor={p=>String(p.id)}
          showsHorizontalScrollIndicator={false} scrollEnabled={!busy}
          onScrollBeginDrag={()=>{moving.current=true;}}
          onScroll={e=>{const x=e.nativeEvent.contentOffset.x/width;if(Math.abs(x-Math.round(x))<0.001){moving.current=false;setIndex(Math.max(0,Math.min(items.length-1,Math.round(x))));}}} scrollEventThrottle={32}
          onScrollEndDrag={e=>{if(Math.abs(e.nativeEvent.contentOffset.x%width)<1){moving.current=false;setIndex(Math.max(0,Math.min(items.length-1,Math.round(e.nativeEvent.contentOffset.x/width))));}}}
          onMomentumScrollEnd={e=>{moving.current=false;setIndex(Math.max(0,Math.min(items.length-1,Math.round(e.nativeEvent.contentOffset.x/width))));}}
          renderItem={({item,index:i})=><View style={{width,flex:1,backgroundColor:"black"}}>
            <Picture photo={item} refresh={refresh}/>
            {!!item.decision&&<Text style={[s.badge,{backgroundColor:item.decision==="keep"?"#14774c":"#b82c41"}]}>{item.decision==="keep"?"KEEP":"DELETE"}</Text>}
          </View>}/>
        <View style={s.bar}>
          <Text style={{flex:2,color:"#cee2de"}}>{index+1} / {items.length}   ·   {kept} keep   ·   {removed} delete</Text>
          <Action label="Markup" disabled={busy} onPress={()=>{if(!moving.current)setEditing(current);}}/>
        </View>
        {editing&&<Editor photo={editing} onClose={saved=>{setEditing(null);if(saved)bump(n=>n+1);}}/>}
        <View style={s.bar}>
          <Action label="×  Delete" color="#b82c41" disabled={busy} onPress={()=>choose("delete")}/>
          <Action label="✓  Keep" color="#14774c" disabled={busy} onPress={()=>choose("keep")}/>
        </View>
        <View style={s.bar}>
          <Action label="Add more" disabled={busy} onPress={()=>change(false)}/>
          <Action label={complete?"Finish review":(items.length-kept-removed)+" to review"} disabled={busy||!complete} color={mint} onPress={confirm}/>
        </View>
      </>:<>
        <View style={s.preview}>
          {granted&&!failed?active&&<PreviewBoundary onFail={failPreview}>
            <Preview camera={camera} onReady={()=>setReady(true)} onFail={failPreview}/>
          </PreviewBoundary>:
            <View style={{padding:24,gap:20}}>
              <Text style={s.caption}>{failed?"Camera unavailable. Close other camera apps and retry.":"Use the camera for practice photos or import images from your phone."}</Text>
              <View style={s.bar}><Action label={failed?"Retry camera":"Enable camera"} disabled={busy} color={mint} onPress={enable}/></View>
            </View>}
        </View>
        <Text style={s.caption}>{busy?"Saving…":items.length?items.length+" saved for review":"Take several shots, then review them together."}</Text>
        <View style={s.bar}>
          <Action label="Import" disabled={busy} onPress={pick}/>
          <Pressable accessibilityLabel="Take photo" accessibilityRole="button" disabled={busy||!ready} onPress={take}
            style={({pressed})=>[s.shutter,{opacity:busy||!ready?0.4:1}]}>{({pressed})=><View style={[s.disc,pressed&&{backgroundColor:mint}]}/>}</Pressable>
          <Action label={"Review ("+items.length+")"} color={mint} disabled={busy||!items.length} onPress={()=>change(true)}/>
        </View>
      </>}
  </View>;
}
const s=StyleSheet.create({
  screen:{flex:1,backgroundColor:"#071311",paddingBottom:8},
  bar:{flexDirection:"row",alignItems:"center",paddingHorizontal:16,paddingVertical:9,gap:12},
  btn:{flex:1,borderRadius:16,minHeight:54,justifyContent:"center",alignItems:"center",padding:8},
  btnText:{color:"#fff",fontSize:16,fontWeight:"700",textAlign:"center"},
  meta:{color:mint,fontSize:13,fontFamily:"monospace",fontWeight:"bold"},
  title:{color:"white",fontWeight:"700",fontSize:21,marginTop:3},
  caption:{color:"#cee2de",textAlign:"center",fontSize:15,marginVertical:10,paddingHorizontal:12},
  preview:{flex:1,backgroundColor:"#010706",justifyContent:"center"},
  shutter:{padding:5,borderRadius:42,borderColor:mint,borderWidth:3},
  disc:{width:60,height:60,borderRadius:30,backgroundColor:"white"},
  badge:{alignSelf:"flex-start",margin:16,color:"white",borderRadius:12,fontWeight:"bold",padding:10}
});