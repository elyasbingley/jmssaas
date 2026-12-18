import React,{useState} from "react";
import {Text,View,Pressable,Modal,ScrollView,TextInput,StyleSheet} from "react-native";
import Svg,{Path} from "react-native-svg";
import {replaceSlot} from "../lib/fieldModel";
import {useThemedStyles,type StyleTheme} from "../lib/use-themed-styles";
export function Bell({count,open}:{count:number,open:()=>void}){
 const s=useThemedStyles(createStyles),mint=s.tag.color;
 return <Pressable accessibilityRole="button" accessibilityLabel={"Notifications, "+count+" unread"} onPress={open} style={s.bell}>
  <Svg width={24} height={24} viewBox="0 0 24 24"><Path stroke={mint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" d="M4 17Q6 14 6 10A6 6 0 0 1 18 10Q18 14 20 17ZM10 20Q12 23 14 20M12 2V4"/></Svg>
  {count>0&&<Text style={s.badge}>{count>99?"99+":count}</Text>}
 </Pressable>
}
export function Row({label,value,press,active=false,dot}:{label:string,value?:string|number,press:()=>void,active?:boolean,dot?:string}){
 const s=useThemedStyles(createStyles),mint=s.tag.color;
 return <Pressable accessibilityRole="button" onPress={press} style={({pressed})=>[s.row,active&&{borderColor:mint},pressed&&{opacity:.65}]}>
  {dot&&<View style={{width:10,height:10,borderRadius:5,backgroundColor:dot}}/>}
  <Text style={[s.name,active&&{color:mint}]}>{label}</Text>
  {value!=null&&<Text style={s.value}>{value}</Text>}<Text style={{color:mint,fontSize:21}}>›</Text>
 </Pressable>
}
export function ActionPicker({list,allowed,save}:{list:string[],allowed:string[],save:(x:string[])=>void}){
 const s=useThemedStyles(createStyles);
 const [slot,setSlot]=useState<number|null>(null);
 const [query,setQuery]=useState("");
 const close=()=>{setSlot(null);setQuery("")};
 const options=allowed.filter(x=>x.toLowerCase().includes(query.trim().toLowerCase()));
 return <View style={{gap:8}}>
  <Text style={s.tag}>QUICK ACTIONS</Text>
  <Text style={s.help}>Tap a shortcut to change it. Choosing one already in use swaps their positions.</Text>
  {list.map((x,i)=><Row key={i} label={(i+1)+"    "+x} press={()=>setSlot(i)} active={slot===i}/>)}
  <Modal transparent visible={slot!==null} animationType="fade" onRequestClose={close}>
   <View style={s.overlay}>
    <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Dismiss" accessibilityRole="button"/>
    <View style={s.panel}>
     <View style={{flexDirection:"row",alignItems:"center"}}>
      <Text accessibilityRole="header" style={s.name}>Shortcut {(slot??0)+1}</Text>
      <Pressable accessibilityRole="button" style={{padding:12}} onPress={close}><Text style={s.tag}>Cancel</Text></Pressable>
     </View>
     <TextInput style={s.input} placeholderTextColor={s.help.color} placeholder="Search shortcuts" accessibilityLabel="Search shortcuts" value={query} onChangeText={setQuery}/>
     <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:6}}>
      {!options.length&&<Text style={s.help}>No matching shortcuts</Text>}
      {slot!==null&&options.map(x=><Row key={x} label={x} active={x===list[slot]}
        value={list.includes(x)?"#"+(list.indexOf(x)+1):undefined}
        press={()=>{save(replaceSlot(list,slot,x));close()}}/>)}
     </ScrollView>
    </View>
   </View>
  </Modal>
 </View>
}
export function Directory({today,mine,stages,total,select}:{today:number|string,mine:number|string,stages:{id:string,name:string,color?:string|null,count:number}[],total:number,select:(key:string)=>void}){
 const s=useThemedStyles(createStyles),mint=s.tag.color;
 return <View style={{gap:8,paddingVertical:12}}>
  <View style={{flexDirection:"row",gap:8}}>{[["TODAY",today,"today"],["My Schedule",mine,"mine"]].map(([label,n,k])=>
    <Pressable accessibilityRole="button" key={k} onPress={()=>select(String(k))} style={({pressed})=>[s.card,pressed&&{opacity:.7}]}>
      <Text style={s.tag}>{label}</Text><Text style={s.count}>{n}</Text>
    </Pressable>)}</View>
  <Text style={[s.tag,{marginTop:16,marginBottom:4}]}>STAGES</Text>
  {stages.map(x=><Row key={x.id} label={x.name} dot={x.color||mint} value={x.count} press={()=>select(x.id)}/>)}
  <Row label="All Jobs" value={total} active press={()=>select("all")}/>
 </View>
}
function createStyles({tokens,font,fontFamily}:StyleTheme){
 const mint=tokens.accent,ink=tokens.background;
 const face={fontFamily:fontFamily.mobileFontFamily};
 return StyleSheet.create({
 overlay:{flex:1,backgroundColor:"#0009",justifyContent:"center",padding:20},
 panel:{maxHeight:"85%",backgroundColor:ink,borderRadius:22,padding:16,gap:10},
 help:{...face,fontSize:font.body,color:tokens.textMuted},
 input:{...face,fontSize:font.body,color:tokens.textPrimary,borderRadius:14,borderWidth:1,borderColor:tokens.border,backgroundColor:tokens.surface,padding:12},
 bell:{backgroundColor:tokens.accentGlow,borderRadius:16,width:48,height:48,justifyContent:"center",alignItems:"center"},
 badge:{position:"absolute",right:-3,top:-3,color:ink,backgroundColor:mint,fontSize:12,fontWeight:"800",paddingHorizontal:5,borderRadius:12},
 row:{minHeight:54,paddingHorizontal:15,paddingVertical:10,flexDirection:"row",alignItems:"center",gap:10,borderRadius:16,borderWidth:1,borderColor:tokens.border,backgroundColor:tokens.surface},
 name:{...face,flex:1,color:tokens.textPrimary,fontSize:font.body,fontWeight:"600"},
 value:{...face,maxWidth:"48%",fontSize:font.label,backgroundColor:tokens.accentGlow,color:mint,borderRadius:10,paddingHorizontal:10,paddingVertical:4,fontWeight:"700"},
 card:{justifyContent:"space-between",flex:1,borderRadius:20,padding:16,backgroundColor:tokens.accentGlow,borderColor:tokens.border,borderWidth:1,gap:8},
 tag:{...face,color:mint,letterSpacing:1,fontSize:font.label,fontWeight:"800"},
 count:{...face,color:tokens.textPrimary,fontSize:32,fontWeight:"800"}
});
}
