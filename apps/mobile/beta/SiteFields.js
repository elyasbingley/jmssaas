import React,{useState} from "react";
import {Alert,Image,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import Svg,{Path} from "react-native-svg";
import {launchImageLibraryAsync,storage} from "./localImages";
import {blankAnswerFor,calculateRiskRating,RISK_LIKELIHOOD_LABELS,RISK_CONSEQUENCE_LABELS,uid,move} from "./site";

const mint="#59e8d3",ink="#071311",grey="#aac2bd",white="#eef8f6";
export const s=StyleSheet.create({
 page:{flex:1,backgroundColor:ink},
 stack:{padding:16,gap:14,paddingBottom:64},
 row:{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:8},
 card:{backgroundColor:"#112321",borderWidth:1,borderColor:"#25443f",borderRadius:19,padding:15,gap:12},
 title:{color:white,fontSize:23,fontWeight:"800",flexShrink:1},
 name:{color:white,fontSize:17,fontWeight:"700",flexShrink:1},
 muted:{color:grey,fontSize:14,lineHeight:21},
 key:{color:mint,fontSize:14,fontWeight:"700"},
 warn:{color:"#ffb192",fontSize:15,fontWeight:"700"},
 btn:{minHeight:46,paddingVertical:10,paddingHorizontal:14,justifyContent:"center",backgroundColor:"#1c3935",borderRadius:14,maxWidth:"100%"},
 input:{backgroundColor:ink,color:white,borderColor:"#31544e",borderWidth:1,borderRadius:13,padding:12,minHeight:48,fontSize:16}
});
export function B({label,press,on=false,disabled=false}){
 return <Pressable accessibilityRole="button" disabled={disabled} onPress={press} style={({pressed})=>[s.btn,on&&{backgroundColor:mint},(pressed||disabled)&&{opacity:.55}]}><Text style={[s.key,on&&{color:ink}]}>{label}</Text></Pressable>
}
export function F({label,value,set,multi,numeric,locked}){
 return <View style={{gap:6}}><Text style={s.muted}>{label}</Text>{locked?<Text selectable style={s.name}>{value||"—"}</Text>:
 <TextInput accessibilityLabel={label} value={value??""} onChangeText={set} keyboardType={numeric?"decimal-pad":"default"} multiline={multi} style={[s.input,multi&&{minHeight:92,textAlignVertical:"top"}]}/>}</View>
}
export function Pick({label,list,value,set,display=x=>x}){
 return <View style={{gap:6}}><Text style={s.muted}>{label}</Text><ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:7}}>
 {list.map(x=><B key={x} label={String(display(x))} on={Array.isArray(value)?value.includes(x):value===x} press={()=>set(x)}/>)}</ScrollView></View>
}
export function Rows({list,set,render,add,label,sort,locked}){
 return <>{list.map((x,i)=><View style={s.card} key={x.id}>
 {render(x,p=>set(list.map(y=>y.id===x.id?{...y,...p}:y)))}
 {!locked&&<View style={s.row}>
 {sort&&i>0&&<B label="↑ Up" press={()=>set(move(list,i,-1))}/>}
 {sort&&i<list.length-1&&<B label="↓ Down" press={()=>set(move(list,i,1))}/>}
 <B label="Remove" press={()=>Alert.alert("Remove this entry?","",[{text:"Cancel"},{text:"Remove",onPress:()=>set(list.filter(y=>x.id!==y.id))}])}/>
 </View>}
 </View>)}{!locked&&<B label={"+ "+label} press={()=>set([...list,add()])}/>}</>
}
export function Signature({path,set,locked}){
 const [line,draw]=useState("");
 const point=e=>[e.nativeEvent.locationX,e.nativeEvent.locationY].map(n=>Math.round(n)).join(" ");
 return <View style={{gap:8}}>
 <View style={{backgroundColor:white,height:148,borderRadius:12,overflow:"hidden"}} onStartShouldSetResponder={()=>!locked}
 onResponderTerminationRequest={()=>false} onResponderGrant={e=>draw("M"+point(e))}
 onResponderMove={e=>{const p=point(e);draw(prev=>prev+" L"+p)}}
 onResponderRelease={()=>{if(line.includes("L"))set((path||"")+" "+line);draw("")}} onResponderTerminate={()=>draw("")}>
 <Svg width="100%" height="148" pointerEvents="none"><Path d={(path||"")+" "+line} fill="none" stroke={ink} strokeWidth={2.5}/></Svg></View>
 {!locked&&<B label="Clear signature" press={()=>set("")}/>}</View>
}
function Photos({paths=[],set,locked}){
 async function pick(){
  const img=await launchImageLibraryAsync();
  if(img.canceled)return;
  try{
   const files=storage.from("reports"),name=uid()+".jpg";
   await files.upload(name,img.assets[0].base64);
   set([...paths,files.getPublicUrl(name).data.publicUrl]);
  }catch{Alert.alert("Couldn’t save photo")}
 }
 return <>{paths.map(path=><View key={path}><Image source={{uri:path}} style={{height:200,borderRadius:12}} resizeMode="contain"/>
 {!locked&&<B label="Remove photo" press={()=>set(paths.filter(x=>x!==path))}/>}</View>)}
 {!locked&&<B label="+ Photo" press={pick}/>}</>
}
export function Answer({field:f,answer,set,locked}){
 const a=answer||blankAnswerFor(f.type),patch=p=>set({...a,...p});
 const text=(k,label,multi=false)=><F label={label} value={a[k]} locked={locked} multi={multi} set={v=>patch({[k]:v})}/>;
 switch(f.type){
 case "pass_fail":return <>
 {locked?<Text style={s.key}>{answer?.value.toUpperCase()||"—"}</Text>:<Pick label="Result" list={["pass","fail","na"]} display={x=>x==="na"?"N/A":x.toUpperCase()} value={answer?.value} set={value=>patch({value})}/>}
 {a.value==="fail"&&f.action&&<>{text("actionNote","Action required",true)}<Photos paths={a.actionPhotoPaths} locked={locked} set={actionPhotoPaths=>patch({actionPhotoPaths})}/></>}</>;
 case "photo":return <Photos paths={a.photoPaths} locked={locked} set={photoPaths=>patch({photoPaths})}/>;
 case "signature":return <>{text("signerName","Signer name")}<Signature locked={locked} path={a.svgData} set={svgData=>patch({svgData})}/></>;
 case "risk_matrix":return <Rows list={a.rows} set={rows=>patch({rows})} locked={locked} label="Hazard" add={()=>({id:uid(),hazard:"",controlMeasures:"",likelihood:1,consequence:1})} render={(row,edit)=><>
 <F label="Hazard" value={row.hazard} locked={locked} set={hazard=>edit({hazard})}/>
 {[["likelihood",RISK_LIKELIHOOD_LABELS],["consequence",RISK_CONSEQUENCE_LABELS]].map(([k,labels])=>locked?<Text key={k} style={s.muted}>{k} · {labels[row[k]]}</Text>:<Pick key={k} label={k+" · "+labels[row[k]]} list={[1,2,3,4,5]} value={row[k]} set={v=>edit({[k]:v})}/>)}
 <Text style={s.warn}>{calculateRiskRating(row.likelihood,row.consequence).toUpperCase()} RISK</Text>
 <F multi locked={locked} label="Control measures" value={row.controlMeasures} set={controlMeasures=>edit({controlMeasures})}/>
 <F multi locked={locked} label="Actions taken" value={row.actions} set={actions=>edit({actions})}/>
 </>}/>;
 default:return text("value",f.type==="meter_reading"?"Reading and unit":"Answer",f.type==="long_text");
 }
}
