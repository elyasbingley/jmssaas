import React,{useState} from "react";
import {Alert,Image,Text,View} from "react-native";
import {getDocumentAsync} from "expo-document-picker";
import {File,Paths} from "expo-file-system";
import {B,F,Pick,s} from "./SiteFields";
import {fill,uid,broadcast} from "./communications";

export function Attachment({file,set,photo=false}){
 async function choose(){
  try{
   const res=await getDocumentAsync({type:photo?"image/*":["image/*","application/pdf"],copyToCacheDirectory:true});
   if(res.canceled)return;
   const a=res.assets[0],target=new File(Paths.document,"msg-"+uid());
   new File(a.uri).copy(target);
   set({name:a.name,image:photo||a.mimeType?.startsWith("image/"),uri:target.uri});
  }catch{Alert.alert("Couldn’t attach file")}
 }
 return file?<View style={s.card}>
 {file.image&&<Image style={{height:200,borderRadius:14}} resizeMode="contain" source={{uri:file.uri}}/>}
 <Text style={s.muted}>{file.name}</Text>{!!set&&<B label="Remove attachment" press={()=>set(null)}/>}</View>:set?<B label={photo?"+ Photo":"+ Photo or PDF"} press={choose}/>:null
}

export function Rule({r,patch,review,job}){
 const [index,select]=useState(0);
 const t=r.templates[index],edit=p=>patch({templates:r.templates.map((item,i)=>i===index?{...item,...p}:item)});
 const special=r.id==="dormant_client_reengagement";
 const values={client_name:job?.client||"Sample client",job_number:job?.id||"B01",suburb:job?.suburb||"Sydney",google_review_link:review||"[review link]"};
 return <>
 <Text style={s.key}>{r.group}</Text><Text style={s.title}>{r.name}</Text>
 <View style={s.card}>
 <B label={r.enabled?"Rule enabled":"Rule off"} on={r.enabled} press={()=>patch({enabled:!r.enabled})}/>
 {r.id==="maintenance_reminder"?<Text style={s.muted}>The service category sets the reminder interval.</Text>:<>
 <F label={special?"Days of inactivity":"Delay"} numeric value={r.delay} set={delay=>patch({delay})}/>
 {!special&&<>
 <Pick label="Unit" list={["hours","days"]} value={r.unit} set={unit=>patch({unit})}/>
 <Pick label="Direction" list={["before","after"]} value={r.direction} set={direction=>patch({direction})}/>
 </>}</>}
 <F label="Quiet hours start (HH:MM)" value={r.start} set={start=>patch({start})}/>
 <F label="Quiet hours end (HH:MM)" value={r.end} set={end=>patch({end})}/>
 </View>
 <View style={s.card}>
 <Pick label="Template" list={[0,1]} display={i=>r.templates[i].type} value={index} set={select}/>
 <B label={t.active?"Template active":"Template off"} on={t.active} press={()=>edit({active:!t.active})}/>
 {index===0&&<F label="Subject" value={t.subject} set={subject=>edit({subject})}/>}
 <F multi label="Message" value={t.body} set={body=>edit({body})}/>
 <View style={s.row}>{Object.keys(values).map(k=><B key={k} label={"{"+k+"}"} press={()=>edit({body:t.body+"{"+k+"}"})}/>)}</View>
 <Text style={s.key}>PREVIEW</Text><Text style={s.name}>{fill(t.body,values)}</Text>
 </View></>
}

export function Post({r,patch,store}){
 const [preview,toggle]=useState(false);
 const blog=r.page==="Blog Posts",draft=r.status==="Draft";
 const concerns=[...(r.body.match(/@|\d{8,}/)?["Check for personal contact details."]:[]),...(!r.file?["No photo attached."]:[])];
 return <>
 <Text style={s.key}>{r.status.toUpperCase()}  ·  {r.day}</Text>
 {draft&&<B label={preview?"Edit":"Preview"} press={()=>toggle(!preview)}/>}
 <View style={s.card}>
 <Attachment file={r.file} photo set={draft&&!preview?file=>patch({file}):null}/>
 {blog&&<>
 <F locked={preview||!draft} label={"Title · "+r.title.length+" / 140"} value={r.title} set={title=>patch({title})}/>
 <F locked={preview||!draft} label={"Google snippet · "+r.description.length+" / 155 recommended"} value={r.description} set={description=>patch({description})} multi/>
 </>}
 <F locked={preview||!draft} label={blog?"Post":"Caption · "+r.body.length+" / 1500"} multi value={r.body} set={body=>patch({body})}/>
 {!blog&&(draft&&!preview?<Pick label="Button" list={["Call now","Learn more"]} value={r.cta} set={cta=>patch({cta})}/>:<Text style={s.key}>{r.cta}</Text>)}
 </View>
 {draft?<>{concerns.map(x=><Text key={x} style={s.warn}>{x}</Text>)}
 <B label="Save draft" on press={()=>store(r)}/>
 <View style={s.row}><B label="Skip" press={()=>store({...r,status:"Skipped"})}/>
 <B label={concerns.length?"Review and approve":"Approve locally"} press={()=>Alert.alert("Approve practice post?","This only updates your local history.",[{text:"Cancel"},{text:"Approve",onPress:()=>store({...r,status:"Approved"})}])}/></View>
 </>:<B label="Copy to new draft" press={()=>store({...r,id:uid(),status:"Draft"})}/>}
 </>
}

export function Broadcast({r,patch,people}){
 const names=people.filter(c=>c.phone).map(c=>c.body);
 const selected=r.names.filter(x=>names.includes(x));
 return <>
 <Text style={s.title}>WhatsApp broadcast</Text>
 <Pick label="Template" list={["Booking","Follow-up"]} value={r.template} set={template=>patch({template,body:template==="Booking"?"Hi {client_name}, your booking is {detail}.":"Hi {client_name}, following up on {detail}."})}/>
 <F label="Message" multi value={r.body} set={body=>patch({body})}/>
 <F label="Fixed detail" value={r.detail} set={detail=>patch({detail})}/>
 <Text style={s.key}>RECIPIENTS  ·  {selected.length}</Text>
 {!names.length&&<Text style={s.muted}>Add a client with a phone number first.</Text>}
 {[...new Set(names)].map(name=><B key={name} label={name} on={selected.includes(name)} press={()=>patch({names:selected.includes(name)?selected.filter(x=>x!==name):[...selected,name]})}/>)}
 {selected.length>0&&!!r.body.trim()&&<View style={s.card}><Text style={s.key}>PREVIEW</Text>
 {broadcast(selected,r.body,r.detail).map(x=><Text key={x.name} style={s.muted}>{x.body}</Text>)}</View>}
 </>
}
