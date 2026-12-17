import React,{useState} from "react";
import {Pressable,View,Text,StyleSheet,TextInput} from "react-native";

const mint="#59e8d3",ink="#071311",grey="#aac2bd",pale="#effaf7";
export function Choice({label,selected=false,onPress,disabled=false}:{label:string;selected?:boolean;onPress:()=>void;disabled?:boolean}){
 return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress}
   style={({pressed})=>[s.chip,selected&&{backgroundColor:mint},(pressed||disabled)&&{opacity:.55}]}>
   <Text style={{color:selected?ink:mint,fontSize:14,fontWeight:"700"}}>{label}</Text>
 </Pressable>
}
type Notice={id:string;title:string;body:string;category:string;time:string;read:boolean};
export function Feed({items,open,mark,loading=false}:{items:Notice[];open:(id:string)=>void;mark:(ids:string[])=>Promise<unknown>;loading?:boolean}){
 const [mode,pick]=useState("All"),[busy,setBusy]=useState(false);
 const unread=items.filter(i=>!i.read);
 const visible=mode==="All"?items:items.filter(i=>mode==="Read"?i.read:!i.read);
 return <View style={{gap:12}}>
   <View style={s.card}>
    <Text style={s.tag}>NOTIFICATIONS</Text>
    <Text accessibilityRole="header" style={s.hero}>{loading&&!items.length?"Loading…":unread.length?unread.length+" unread":"All caught up"}</Text>
    <View style={s.row}>{["All","Unread","Read"].map(x=><Choice key={x} label={x} selected={mode===x} onPress={()=>pick(x)}/>)}</View>
   </View>
   {mode!=="Read"&&!!unread.length&&<Pressable accessibilityRole="button" disabled={busy} style={{alignSelf:"flex-end",padding:10}} onPress={async()=>{
    setBusy(true);try{await mark(unread.map(x=>x.id))}finally{setBusy(false)}
   }}><Text style={s.link}>{busy?"Updating…":"Mark all as read"}</Text></Pressable>}
   {!visible.length&&!loading&&<Text style={s.muted}>{mode==="All"?"No notifications yet.":"Nothing in this view."}</Text>}
   {visible.map(i=><Pressable key={i.id} accessibilityRole="button" accessibilityLabel={(i.read?"Read, ":"Unread, ")+i.title}
      onPress={()=>open(i.id)} style={({pressed})=>[s.card,!i.read&&{borderLeftColor:mint,borderLeftWidth:4},pressed&&{opacity:.7}]}>
      <View style={s.row}><Text style={[s.tag,{color:i.read?grey:mint}]}>{i.category.toUpperCase()}</Text>{!i.read&&<Text style={s.link}>●</Text>}</View>
      <Text style={s.heading}>{i.title}</Text>
      {!!i.body&&<Text style={s.body}>{i.body}</Text>}
      {!!i.time&&<Text style={s.muted}>{i.time}</Text>}
   </Pressable>)}
 </View>
}
export function WeekStats({paid,jobs,breaks,days,format}:{paid:number;jobs:number;breaks:number;days:number[];format:(n:number)=>string}){
 const max=Math.max(1,...days);
 return <View style={s.card}>
   <Text style={s.tag}>PAID THIS WEEK</Text>
   <Text style={s.hero}>{format(paid)}</Text>
   <View style={{flexDirection:"row",gap:6,alignItems:"flex-end"}}>
   {days.map((v,i)=><View key={i} accessible accessibilityLabel={["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][i]+" "+format(v)}
      style={{flex:1,alignItems:"center",gap:6}}>
     <View style={{height:4+Math.round(48*v/max),width:"80%",borderRadius:7,backgroundColor:v?mint:"#2b4842"}}/>
     <Text style={s.muted}>{["M","T","W","T","F","S","S"][i]}</Text>
   </View>)}</View>
   <View style={[s.row,{justifyContent:"space-between",paddingTop:8,borderTopWidth:1,borderColor:"#32514b"}]}>
    <Text style={s.body}>On jobs  <Text style={s.link}>{format(jobs)}</Text></Text>
    <Text style={s.body}>Breaks  <Text style={{color:"#ffcf87",fontWeight:"700"}}>{format(breaks)}</Text></Text>
   </View>
 </View>
}
export function AgendaFilter({value,change}:{value:string;change:(s:string)=>void}){
 return <View style={{flexDirection:"row",alignItems:"center",gap:8,backgroundColor:"#102420",borderRadius:16,paddingHorizontal:12}}>
  <TextInput accessibilityLabel="Search calendar" placeholder="Search calendar" placeholderTextColor={grey} value={value} onChangeText={change}
    style={{color:pale,minHeight:46,flex:1,fontSize:16}} returnKeyType="search" autoCorrect={false}/>
  {!!value&&<Choice label="Clear" onPress={()=>change("")}/>}
 </View>
}
const s=StyleSheet.create({
 row:{flexDirection:"row",gap:7,flexWrap:"wrap",alignItems:"center"},
 card:{borderWidth:1,borderColor:"#25453f",borderRadius:20,backgroundColor:"#102420",padding:16,gap:9},
 chip:{borderRadius:16,minHeight:44,paddingHorizontal:14,paddingVertical:9,backgroundColor:"#1c3832",justifyContent:"center"},
 hero:{color:pale,fontWeight:"800",fontSize:30},heading:{fontSize:17,color:pale,fontWeight:"700"},
 link:{fontSize:15,fontWeight:"700",color:mint},body:{fontSize:15,lineHeight:21,color:pale},
 tag:{fontSize:12,letterSpacing:1.3,color:mint,fontWeight:"800"},muted:{color:grey,fontSize:13}
});