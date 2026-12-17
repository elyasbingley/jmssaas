import React,{useState} from "react";
import {Text,View,Pressable,ScrollView,StyleSheet} from "react-native";
import Svg,{Path} from "react-native-svg";
import {replaceSlot} from "../lib/fieldModel";
const mint="#59e8d3",ink="#071311";
export function Bell({count,open}:{count:number,open:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityLabel={"Notifications, "+count+" unread"} onPress={open} style={s.bell}>
  <Svg width={24} height={24} viewBox="0 0 24 24"><Path stroke={mint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" d="M4 17Q6 14 6 10A6 6 0 0 1 18 10Q18 14 20 17ZM10 20Q12 23 14 20M12 2V4"/></Svg>
  {count>0&&<Text style={s.badge}>{count>99?"99+":count}</Text>}
 </Pressable>
}
export function Row({label,value,press,active=false,dot}:{label:string,value?:string|number,press:()=>void,active?:boolean,dot?:string}){
 return <Pressable accessibilityRole="button" onPress={press} style={({pressed})=>[s.row,active&&{borderColor:mint},pressed&&{opacity:.65}]}>
  {dot&&<View style={{width:10,height:10,borderRadius:5,backgroundColor:dot}}/>}
  <Text style={[s.name,active&&{color:mint}]}>{label}</Text>
  {value!=null&&<Text style={s.value}>{value}</Text>}<Text style={{color:mint,fontSize:21}}>›</Text>
 </Pressable>
}
export function ActionPicker({list,allowed,save}:{list:string[],allowed:string[],save:(x:string[])=>void}){
 const [slot,set]=useState(0);
 return <View style={{gap:6}}>
  <Text style={s.tag}>QUICK ACTIONS</Text>
  <Text style={{color:"#aac2bd"}}>Select a slot, then choose a shortcut. Selecting an existing shortcut swaps the two.</Text>
  {list.map((x,i)=><Row key={i} label={(i+1)+"    "+x} press={()=>set(i)} active={slot===i}/>)}
  <ScrollView horizontal contentContainerStyle={{gap:6,paddingVertical:6}}>{allowed.map(x=><Pressable key={x} onPress={()=>save(replaceSlot(list,slot,x))} style={[s.row,x===list[slot]&&{borderColor:mint}]}><Text style={s.name}>{x}</Text></Pressable>)}</ScrollView>
 </View>
}
export function Directory({today,mine,stages,total,select}:{today:number|string,mine:number|string,stages:{id:string,name:string,color?:string|null,count:number}[],total:number,select:(key:string)=>void}){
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
const s=StyleSheet.create({
 bell:{backgroundColor:"#112723",borderRadius:16,width:46,height:46,justifyContent:"center",alignItems:"center"},
 badge:{position:"absolute",right:-3,top:-3,color:ink,backgroundColor:mint,fontSize:12,fontWeight:"800",paddingHorizontal:5,borderRadius:12},
 row:{minHeight:54,paddingHorizontal:15,paddingVertical:10,flexDirection:"row",alignItems:"center",gap:10,borderRadius:16,borderWidth:1,borderColor:"#26453f",backgroundColor:"#10221f"},
 name:{flex:1,color:"#eef8f6",fontSize:16,fontWeight:"600"},
 value:{backgroundColor:"#1d3732",color:mint,borderRadius:10,paddingHorizontal:10,paddingVertical:4,fontWeight:"700"},
 card:{flex:1,borderRadius:20,padding:16,backgroundColor:"#12342d",borderColor:"#28584e",borderWidth:1,gap:8},
 tag:{color:mint,letterSpacing:1,fontSize:13,fontWeight:"800"},
 count:{color:"#eef8f6",fontSize:32,fontWeight:"800"}
});