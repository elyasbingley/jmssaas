import React,{useState} from "react";
import {Pressable,View,Text,StyleSheet,TextInput} from "react-native";

import { useThemedStyles, type StyleTheme } from "../lib/use-themed-styles";
export function Choice({label,selected=false,onPress,disabled=false}:{label:string;selected?:boolean;onPress:()=>void;disabled?:boolean}){
 const s=useThemedStyles(createStyles);
 return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled} onPress={onPress}
   style={({pressed})=>[s.chip,selected&&s.selected,(pressed||disabled)&&{opacity:.55}]}>
   <Text style={[s.link,selected&&s.selectedText]}>{label}</Text>
 </Pressable>
}
type Notice={id:string;title:string;body:string;category:string;time:string;read:boolean};
export function Feed({items,open,mark,loading=false}:{items:Notice[];open:(id:string)=>void;mark:(ids:string[])=>Promise<unknown>;loading?:boolean}){
 const s=useThemedStyles(createStyles);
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
      onPress={()=>open(i.id)} style={({pressed})=>[s.card,!i.read&&{borderLeftColor:s.link.color,borderLeftWidth:4},pressed&&{opacity:.7}]}>
      <View style={s.row}><Text style={[s.tag,{color:i.read?s.muted.color:s.link.color}]}>{i.category.toUpperCase()}</Text>{!i.read&&<Text style={s.link}>●</Text>}</View>
      <Text style={s.heading}>{i.title}</Text>
      {!!i.body&&<Text style={s.body}>{i.body}</Text>}
      {!!i.time&&<Text style={s.muted}>{i.time}</Text>}
   </Pressable>)}
 </View>
}
export function WeekStats({current=true,paid,jobs,breaks,days,format}:{current?:boolean;paid:number;jobs:number;breaks:number;days:number[];format:(n:number)=>string}){
 const s=useThemedStyles(createStyles);
 const max=Math.max(1,...days);
 return <View style={s.card}>
   <Text style={s.tag}>{current?"PAID THIS WEEK":"PAID FOR SELECTED WEEK"}</Text>
   <Text style={s.hero}>{format(paid)}</Text>
   <View style={{flexDirection:"row",gap:6,alignItems:"flex-end"}}>
   {days.map((v,i)=><View key={i} accessible accessibilityLabel={["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][i]+" "+format(v)}
      style={{flex:1,alignItems:"center",gap:6}}>
     <View style={{height:4+Math.round(48*v/max),width:"80%",borderRadius:7,backgroundColor:v?s.link.color:s.card.borderColor}}/>
     <Text style={s.muted}>{["M","T","W","T","F","S","S"][i]}</Text>
   </View>)}</View>
   <View style={[s.row,{justifyContent:"space-between",paddingTop:8,borderTopWidth:1,borderColor:s.card.borderColor}]}>
    <Text style={s.body}>On jobs  <Text style={s.link}>{format(jobs)}</Text></Text>
    <Text style={s.body}>Breaks  <Text style={s.breakTime}>{format(breaks)}</Text></Text>
   </View>
 </View>
}
export function AgendaFilter({value,change}:{value:string;change:(s:string)=>void}){
 const s=useThemedStyles(createStyles);
 return <View style={{flexDirection:"row",alignItems:"center",gap:8,backgroundColor:s.card.backgroundColor,borderColor:s.card.borderColor,borderWidth:1,borderRadius:16,paddingHorizontal:12}}>
  <TextInput accessibilityLabel="Search calendar" placeholder="Search calendar" placeholderTextColor={s.muted.color} value={value} onChangeText={change}
    style={s.search} returnKeyType="search" autoCorrect={false}/>
  {!!value&&<Choice label="Clear" onPress={()=>change("")}/>}
 </View>
}

function createStyles({tokens,font,fontFamily}: StyleTheme) {
 const mono = {fontFamily:fontFamily.mobileFontFamily};
 return StyleSheet.create({
  row:{flexDirection:"row",gap:7,flexWrap:"wrap",alignItems:"center"},
  card:{borderWidth:1,borderColor:tokens.border,borderRadius:20,backgroundColor:tokens.surface,padding:16,gap:9},
  chip:{borderRadius:22,minHeight:44,paddingHorizontal:14,paddingVertical:9,backgroundColor:tokens.accentGlow,justifyContent:"center"},
  selected:{backgroundColor:tokens.accent},
  selectedText:{color:tokens.background},
  hero:{...mono,color:tokens.textPrimary,fontWeight:"800",fontSize:font.title+8},
  heading:{...mono,fontSize:font.body+1,color:tokens.textPrimary,fontWeight:"700"},
  link:{...mono,fontSize:font.body,fontWeight:"700",color:tokens.accent},
  breakTime:{...mono,color:tokens.warning,fontWeight:"700"},
  body:{...mono,fontSize:font.body,lineHeight:font.body+6,color:tokens.textPrimary},
  tag:{...mono,fontSize:font.label,letterSpacing:1.3,color:tokens.accent,fontWeight:"800"},
  muted:{...mono,color:tokens.textMuted,fontSize:font.label},
  search:{...mono,color:tokens.textPrimary,minHeight:46,flex:1,fontSize:font.body}
 });
}
