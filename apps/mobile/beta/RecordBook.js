import React,{useState,useRef} from "react";
import {View,Text,Pressable,ScrollView,TextInput,StyleSheet,Alert,Modal,KeyboardAvoidingView,Image} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {Row} from "../components/FieldUI";
import {clients,validate,links,tags,saveEntry,editJob,margin,measure} from "./records";
import {db} from "./db";
import {contact} from "./store";
import {stages} from "./field";
import {key} from "./schedule";

const mint="#59e8d3",mist="#a9c5bd",dark="#071311",white="#effaf7";
const names={Clients:"Client",Tasks:"Task",Notes:"Note"};
const quadrants=["Do","Schedule","Delegate","Eliminate","Unsorted"];
const tools=["Concrete","Roof area","Linear runs","Material tally","Material order","Leak check"];
const kinds=[...tools,"Client","Task","Note","Job details","Contact","Asset","Form","Subcontractor","Communication"];
export const handles=name=>!!names[name]||kinds.includes(name);
function blank(kind,job){
 return {kind,job:job||null,body:"",status:"To do",priority:"Medium",quadrant:"Unsorted"};
}
function Button({label,on,press,disabled}){
 return <Pressable accessibilityRole="button" accessibilityState={{selected:!!on,disabled:!!disabled}} disabled={disabled}
  style={({pressed})=>[s.btn,on&&{backgroundColor:mint},(pressed||disabled)&&{opacity:.55}]} onPress={press}>
  <Text style={{color:on?dark:mint,fontSize:15,fontWeight:"700"}}>{label}</Text>
 </Pressable>
}
function Section({title,children}){
 return <View style={s.card}><Text style={s.tag}>{title}</Text>{children}</View>
}
function Chips({options,selected,choose}){
 return <View style={s.wrap}>{options.map(x=><Button key={x} label={x} on={selected===x} press={()=>choose(x)}/>)}</View>
}
const unique=xs=>[...new Set(xs.filter(Boolean))];

export function RecordBook({desk}){
 const {page,jobs,entries,local,role,show,linked,current,run,open}=desk;
 const people=clients(jobs,entries,contact);
 const kind=names[page]||page,jobMode=kind==="Job details";
 const source=page==="Client"&&linked?people.find(c=>c.body===current.client):desk.record;
 const initial=jobMode?{...current,title:contact(current).title,phone:contact(current).phone,extra:local["job:"+current.id]||{}}:
   source||(!names[page]?blank(kind,linked):null);
 const [draft,setDraft]=useState(initial),[original,remember]=useState(initial);
 const [query,search]=useState(""),[filter,select]=useState("All"),[axis,group]=useState("Status");
 const [busy,wait]=useState(false),[preview,read]=useState(false),[sub,write]=useState("");
 const [notebook,book]=useState(""),[matrix,viewMatrix]=useState(false);
 const scroll=useRef(null),lock=useRef(false);
 const fields=jobMode?draft.extra:draft;
 const dirty=JSON.stringify(draft)!==JSON.stringify(original)||!!sub.trim();
 const list=kind==="Client"?people:entries.filter(e=>e.kind===kind);
 const notes=entries.filter(e=>e.kind==="Note"),templates=entries.filter(e=>e.kind==="Template");
 const books=unique([...entries.filter(e=>e.kind==="Notebook").map(e=>e.body),...notes.map(e=>e.notebook)]);
 const allTags=unique(notes.flatMap(n=>tags(n.text)));
 function change(data){setDraft(old=>({...old,...data}))}
 function patch(data){jobMode?change({extra:{...fields,...data}}):change(data)}
 function start(row){
  setDraft(row);remember(row);read(false);write("");scroll.current?.scrollTo({y:0,animated:false});
 }
 function guard(action){
  if(busy)return;
  if(!dirty)return action();
  Alert.alert("Discard unsaved changes?","Your last saved version will stay on this phone.",[{text:"Keep editing"},{text:"Discard",style:"destructive",onPress:action}]);
 }
 function back(){guard(()=>draft&&names[page]?start(null):show(null))}
 async function submit(data=draft,exit=true){
   if(lock.current)return;
   const error=jobMode?(!data.title.trim()||!data.suburb.trim()?"Enter a title and site":""):validate(data);
   if(error)return Alert.alert(error);
   if(tools.includes(kind)){
     const dims=kind==="Concrete"?["Length","Width","Depth"]:kind==="Roof area"?["Length","Width"]:[];
     if(dims.some(k=>!(Number(data[k])>0))||!Number.isFinite(Number(data.Pitch||0))||Number(data.Pitch||0)>=90||Number(data.Pitch||0)<0||!(Number(data.Waste||0)>=0)||/NaN|Infinity/.test(measure(data)))return Alert.alert("Check dimensions and pitch");
     if((data.items||[]).some(r=>!r.label?.trim()||(kind!=="Leak check"&&!(Number(r.qty)>0))))return Alert.alert("Check item names and quantities");
   }
   if(kind==="Client"&&people.some(c=>c.body!==original?.body&&c.body.toLowerCase()===data.body.trim().toLowerCase()))return Alert.alert("A client with this name already exists");
   if(jobMode&&["charged","labour","materials"].some(k=>data.extra[k]&&!/^\d+(\.\d{1,2})?$/.test(data.extra[k])))return Alert.alert("Use amounts like 125.50");
   lock.current=true;wait(true);
   try{
     const ok=await run(()=>jobMode?editJob(db,data):saveEntry(db,data,original?.body));
     if(ok&&exit){if(names[page])start(null);else show(null)}
   }finally{lock.current=false;wait(false)}
 }
 function input(k,label,multi=false,numeric=false,base=false){
   const value=(base?draft:fields)[k]||"";
   return <View key={k} style={{gap:5}}>
     <Text style={s.small}>{label}</Text>
     <TextInput accessibilityLabel={label} editable={!busy} style={[s.input,multi&&{minHeight:k==="text"?200:88,textAlignVertical:"top"}]}
       keyboardType={numeric?"decimal-pad":k==="phone"?"phone-pad":k==="email"?"email-address":"default"}
       autoCapitalize={k==="email"?"none":"sentences"} multiline={multi} value={String(value)}
       onChangeText={v=>(base?change:patch)({[k]:v})}/>
   </View>
 }
 const options=(k,items,defaultValue)=><Chips options={items} selected={fields[k]||defaultValue} choose={x=>patch({[k]:x})}/>;
 function openJob(j){guard(()=>{show(null);open(j.id)})}
 function taskFilters(){
   const options=axis==="Priority"?["Low","Medium","High","Urgent"]:axis==="Status"?["To do","In progress","Done"]:axis==="Matrix"?quadrants:unique(list.map(t=>t[axis.toLowerCase()]||"Unassigned"));
   return <>
    <View style={s.wrap}><Button label={matrix?"Task list":"Matrix"} on={matrix} press={()=>{viewMatrix(!matrix);group(matrix?"Status":"Matrix");select("All")}}/>
     <Button label="Triage" press={()=>{group("Matrix");select("Unsorted");viewMatrix(true)}}/></View>
    {!matrix&&<Chips options={["Status","Project","Section","Assignee","Priority"]} selected={axis} choose={x=>{group(x);select("All")}}/>}
    <Chips options={["All",...options]} selected={filter} choose={select}/>
   </>
 }
 function directory(){
   const match=list.filter(r=>JSON.stringify(Object.values(r).filter(x=>typeof x==="string")).toLowerCase().includes(query.trim().toLowerCase()));
   const taskKey=r=>axis==="Matrix"?r.quadrant||"Unsorted":r[axis.toLowerCase()]||(axis==="Priority"?"Medium":"Unassigned");
   const visible=match.filter(r=>filter==="All"||(kind==="Note"?(filter.startsWith("#")?tags(r.text).includes(filter.slice(1)):r.notebook===filter):taskKey(r)===filter));
   const render=(e,i)=><Pressable key={e.id||e.body} accessibilityRole="button" style={({pressed})=>[s.card,pressed&&{opacity:.65}]} onPress={()=>start(e)}>
      <Text style={s.tag}>{kind==="Task"?[e.status,e.priority||"Medium",e.due].filter(Boolean).join("  ·  "):kind==="Client"?jobs.filter(j=>j.client===e.body).length+" JOBS  ·  "+(e.company?"COMPANY":"CONTACT"):e.notebook||"NOTES"}</Text>
      <Text style={s.heading}>{e.body}  ›</Text>
      <Text numberOfLines={2} style={s.small}>{kind==="Client"?[e.phone,e.address,e.email].filter(Boolean).join(" · ")||"View profile":kind==="Task"?[e.assignee||"Unassigned",e.project,e.job].filter(Boolean).join(" · "):e.text||"Open note"}</Text>
   </Pressable>;
   return <>
    <TextInput style={s.input} accessibilityLabel={"Search "+page} placeholder={"Search "+page.toLowerCase()} placeholderTextColor={mist} value={query} onChangeText={search}/>
    {kind==="Task"&&taskFilters()}
    {kind==="Note"&&<>
      <Button label="Today’s note" press={()=>start(notes.find(x=>x.daily===key())||{...blank("Note"),body:key(),daily:key()})}/>
      <Section title="NOTEBOOKS & TAGS">
       <Chips options={["All",...books,...allTags.map(t=>"#"+t)]} selected={filter} choose={select}/>
       <TextInput style={s.input} placeholder="Notebook name" accessibilityLabel="Notebook name" placeholderTextColor={mist} value={notebook} onChangeText={book}/>
       <Button label="+ Notebook" disabled={!notebook.trim()} press={async()=>{const n=notebook.trim();if(books.includes(n)||await run(()=>saveEntry(db,{kind:"Notebook",body:n}))){book("");select(n)}}}/>
      </Section>
    </>}
    <Text style={s.tag}>{visible.length}  {page.toUpperCase()}</Text>
    {!visible.length&&<Text style={s.small}>No matching records.</Text>}
    {matrix?quadrants.map(q=>{
       const rows=visible.filter(e=>taskKey(e)===q);
       return rows.length?<Section key={q} title={q.toUpperCase()+"  ·  "+rows.length}>{rows.map(render)}</Section>:null;
    }):visible.map(render)}
   </>
 }
 function profile(){
   const history=original.body?jobs.filter(j=>j.client===original.body):[];
   return <>
     <Section title="CLIENT PROFILE">
      {input("body",fields.company?"Company name":"Full name")}
      <Button label="Company client" on={fields.company} press={()=>patch({company:!fields.company})}/>
      {input("phone","Phone")}{input("email","Email")}
      {input("address","Address")}{input("address2","Address line 2")}{input("suburb","Suburb")}
      {input("state","State")}{input("postcode","Postcode")}
      {input("tags","Tags")}{input("text","Client notes",true)}
      <Button label="Marketing opt-out" on={fields.optOut} press={()=>patch({optOut:!fields.optOut})}/>
     </Section>
     {["contacts","addresses"].map(k=><Section key={k} title={k.toUpperCase()}>
       {(fields[k]||[]).map((item,i)=>{
         const update=delta=>patch({[k]:fields[k].map((x,n)=>n===i?{...x,...delta}:delta.primary?{...x,primary:false}:x)});
         return <View key={i} style={{gap:6}}>
           {(k==="contacts"?["Name","Role","Phone","Email"]:["Label","Address","Notes"]).map(label=><TextInput key={label} placeholder={label} accessibilityLabel={label} placeholderTextColor={mist} style={s.input} value={item[label]||""} onChangeText={v=>update({[label]:v})}/>)}
           <View style={s.wrap}><Button label="Primary" on={item.primary} press={()=>update({primary:!item.primary})}/><Button label="Remove" press={()=>patch({[k]:fields[k].filter((_,n)=>n!==i)})}/></View>
         </View>
       })}
       <Button label={k==="contacts"?"+ Contact":"+ Address"} press={()=>patch({[k]:[...(fields[k]||[]),{}]})}/>
     </Section>)}
     {!!original.body&&<Section title="JOB HISTORY">
       {history.map(j=><Row key={j.id} label={j.id+" · "+contact(j).title} press={()=>openJob(j)}/>)}
       <Button label="+ New job" press={()=>guard(()=>desk.newFor(original))}/>
       <Text style={s.tag}>COMMUNICATION LOG</Text>
       {entries.filter(e=>e.kind==="Communication"&&history.some(j=>j.id===e.job)).map(e=><Text key={e.id} style={s.small}>{e.job} · {e.body}</Text>)}
     </Section>}
   </>
 }
 async function attach(){
   try{
    const {getDocumentAsync}=require("expo-document-picker");
    const {File,Paths}=require("expo-file-system");
    const result=await getDocumentAsync({type:["image/png","image/jpeg","image/webp"],copyToCacheDirectory:true});
    if(result.canceled)return;
    const asset=result.assets[0],ext={"image/png":"png","image/jpeg":"jpg","image/webp":"webp"}[asset.mimeType];
    if(!ext)throw Error();
    const file=new File(Paths.document,"task-"+Date.now()+"."+ext);
    await new File(asset.uri).copy(file);
    patch({photos:[...(fields.photos||[]),file.uri]});
   }catch{Alert.alert("Couldn’t attach photo")}
 }
 function task(){
   const subs=fields.subtasks||[];
   return <>
     <Section title="TASK">
       {input("body","Title")}{input("description","Description",true)}
       {options("status",["To do","In progress","Done"],"To do")}
       <Text style={s.tag}>PRIORITY</Text>
       {options("priority",["Low","Medium","High","Urgent"],"Medium")}
       <Text style={s.tag}>ASSIGN TO</Text>
       {options("assignee",["Owner","Technician","Unassigned"],"Unassigned")}
       {input("start","Start · YYYY-MM-DD")}{input("due","Due · YYYY-MM-DD")}
       {input("project","Project")}{input("section","Section")}
       <Button label="Milestone" on={fields.milestone} press={()=>patch({milestone:!fields.milestone})}/>
     </Section>
     <Section title="MATRIX">{options("quadrant",quadrants,"Unsorted")}</Section>
     <Section title="LINKED JOB">
       <Button label="Unlinked" on={!fields.job} press={()=>patch({job:null})}/>
       {jobs.map(j=><Row key={j.id} label={j.id+" · "+contact(j).title} active={fields.job===j.id} press={()=>patch({job:j.id})}/>)}
       {fields.job&&<Button label="View job" press={()=>openJob({id:fields.job})}/>}
     </Section>
     <Section title="SUBTASKS">
       {subs.map((x,i)=><Row key={i} label={(x.done?"✓  ":"○  ")+x.body} active={x.done} press={()=>patch({subtasks:subs.map((a,n)=>n===i?{...a,done:!a.done}:a)})}/>)}
       <TextInput value={sub} onChangeText={write} placeholder="Add a subtask" accessibilityLabel="Subtask" placeholderTextColor={mist} style={s.input}/>
       <Button label="+ Add" disabled={!sub.trim()} press={()=>{patch({subtasks:[...subs,{body:sub.trim()}]});write("")}}/>
     </Section>
     <Section title="PHOTOS & NOTES">
       {(fields.photos||[]).map(uri=><Image key={uri} source={{uri}} style={{height:180,borderRadius:12}}/>)}
       <Button label="+ Attach photo" press={attach}/>
       {input("text","Task notes",true)}
     </Section>
   </>
 }
 function note(){
   const back=notes.filter(e=>links(e.text).includes(original.body)&&e.id!==draft.id);
   return <>
    <Section title="PERSONAL NOTE">
     {input("body","Title")}
     {books.length>0&&<Chips options={["No notebook",...books]} selected={fields.notebook||"No notebook"} choose={n=>patch({notebook:n==="No notebook"?"":n})}/>}
     {!fields.id&&templates.map(t=><Button key={t.id} label={"Use template · "+t.body} press={()=>patch({text:t.text,properties:t.properties})}/>)}
     <Button label={preview?"Edit":"Preview"} press={()=>read(!preview)}/>
     {preview?(fields.text||"").split("\n").map((l,i)=><Text key={i} selectable style={/^#+ /.test(l)?s.heading:s.copy}>{l.replace(/^#+ /,"").replace(/^- /,"• ")}</Text>):input("text","Note · #tag or [[note title]]",true)}
     {input("properties","Properties",true)}
     <Text style={s.small}>{tags(fields.text).map(x=>"#"+x).join("  ")}</Text>
     <Button label="Save as template" disabled={!fields.body.trim()} press={async()=>{if(await run(()=>saveEntry(db,{kind:"Template",body:fields.body,text:fields.text,properties:fields.properties})))Alert.alert("Template saved")}}/>
    </Section>
    <Section title="LINKS & BACKLINKS">
      {unique(links(fields.text)).map(title=><Row key={title} label={title} press={()=>guard(()=>start(notes.find(e=>e.body===title)||{...blank("Note"),body:title}))}/>)}
      {back.map(e=><Row key={e.id} label={"From · "+e.body} press={()=>guard(()=>start(e))}/>)}
      {!back.length&&!links(fields.text).length&&<Text style={s.small}>Link a note by enclosing its title in double brackets.</Text>}
    </Section>
   </>
 }
 function job(){
   return <>
     <Section title={draft.id+"   /   JOB DETAILS"}>
       {input("title","Job title",false,false,true)}{input("summary","Description",true,false,true)}
       {input("suburb","Site or suburb",false,false,true)}
       <Chips options={stages.slice(0,-1)} selected={draft.stage} choose={stage=>change({stage})}/>
       <Chips options={["Owner","Technician"]} selected={draft.worker} choose={worker=>change({worker})}/>
       {input("category","Service category")}{input("lead","Lead source")}{input("referrer","Referral partner")}{input("drive","WorkDrive link")}
     </Section>
     <Section title="REAL ESTATE & STRATA">
       <Button label="Agency job" on={fields.agencyJob} press={()=>patch({agencyJob:!fields.agencyJob})}/>
       {fields.agencyJob&&<>
        {input("agency","Agency")}{input("manager","Property manager")}{input("property","Property")}{input("order","Work order")}{input("limit","NTE limit ($)",false,true)}
        {options("keys",["Not collected","Picked up","In van","Returned"],"Not collected")}
       </>}
     </Section>
     {role==="Owner"&&<Section title="MANUAL ESTIMATE  ·  SEPARATE FROM DOCUMENTS">
       {input("labour","Labour ($)",false,true)}{input("materials","Materials ($)",false,true)}{input("charged","Total charged ($)",false,true)}
       <Text style={s.heading}>Margin  ${Number.isFinite(margin(fields))?margin(fields).toFixed(2):"—"}</Text>
       {fields.limit&&Number(fields.charged)>Number(fields.limit)?<Text style={{color:"#ffd08a"}}>Above the NTE limit</Text>:null}
     </Section>}
   </>
 }
 function tool(){
    const items=fields.items||[];
    const calculator=kind==="Roof area"||kind==="Concrete";
    const leak=kind==="Leak check";
    const result=measure(fields);
    return <>
      <Section title="JOB TOOLS  /  PRACTICE">
        {input("body","Name")}
        {calculator&&<>
          {input("Length","Length (m)",false,true)}
          {input("Width",kind==="Roof area"?"Horizontal width (m)":"Width (m)",false,true)}
          {kind==="Roof area"?input("Pitch","Pitch (degrees)",false,true):<>
            {input("Depth","Depth (m)",false,true)}{input("Waste","Waste (%)",false,true)}
          </>}
        </>}
        {kind==="Material order"&&<>
          {input("supplier","Supplier")}{input("delivery","Delivery date")}
          {options("orderStatus",["Draft","Ordered","Delivered"],"Draft")}
          <Text style={s.small}>Local order only. No email will be sent.</Text>
        </>}
        {!calculator&&<>
          {items.map((item,i)=>{
            const update=data=>patch({items:items.map((v,n)=>n===i?{...v,...data}:v)});
            return <View key={i} style={{gap:6}}>
              <TextInput style={s.input} accessibilityLabel="Item" placeholder={leak?"Check or finding":"Name"} placeholderTextColor={mist} value={item.label} onChangeText={label=>update({label})}/>
              {leak?<Button label={item.checked?"Checked":"Mark checked"} on={item.checked} press={()=>update({checked:!item.checked})}/>:<TextInput style={s.input} accessibilityLabel="Quantity" keyboardType="decimal-pad" value={item.qty} onChangeText={qty=>update({qty})} placeholder={kind==="Linear runs"?"Length (m)":"Quantity"} placeholderTextColor={mist}/>}
              <Button label="Remove" press={()=>patch({items:items.filter((_,n)=>n!==i)})}/>
            </View>
          })}
          <Button label="+ Add item" press={()=>patch({items:[...items,{label:"",qty:"1"}]})}/>
          {kind==="Material tally"&&fields.id&&<Button label="Copy to material order" press={()=>guard(async()=>{if(await run(()=>saveEntry(db,{kind:"Material order",body:fields.body,job:linked,items})))show(null)})}/>}
          {leak&&options("progress",["Open","Complete"],"Open")}
        </>}
        {!!result&&<Text style={s.heading}>{result}</Text>}
        {input("text","Notes",true)}
      </Section>
    </>
 }
 function record(){
   const labels={Asset:["Model","Serial","Location"],Contact:["Role","Phone","Email"],Form:["Template","Reference"],Subcontractor:["Trade","Purchase order","Amount"],Communication:["Channel","Recipient"]};
   return <Section title={kind.toUpperCase()}>{input("body","Name or title")}{labels[kind].map(x=>input(x,x))}{input("text","Details",true)}</Section>
 }
 const save=()=>submit(kind==="Task"&&sub.trim()?{...draft,subtasks:[...(draft.subtasks||[]),{body:sub.trim()}]}:draft);
 return <Modal visible onRequestClose={back} animationType="slide">
  <SafeAreaView style={{flex:1,backgroundColor:dark}}><KeyboardAvoidingView style={{flex:1}} behavior="height">
    <View style={s.top}>
      <Button label="‹ Back" press={back}/>
      <Text style={[s.heading,{flex:1,textAlign:"center"}]}>{draft?kind:page}</Text>
      {draft?<Button label="Save" press={save} on disabled={busy}/>:<Button label="+ New" on press={()=>start({...blank(kind),...(kind==="Note"&&filter!=="All"&&!filter.startsWith("#")?{notebook:filter}:{})})}/>}
    </View>
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:16,gap:12,paddingBottom:70}}>
      {!draft?directory():jobMode?job():kind==="Client"?profile():kind==="Task"?task():kind==="Note"?note():tools.includes(kind)?tool():record()}
      {draft?.id&&!jobMode&&kind!=="Client"&&<Button label={"Remove "+kind.toLowerCase()} press={()=>Alert.alert("Remove this "+kind.toLowerCase()+"?","It will be archived on this phone.",[{text:"Cancel"},{text:"Remove",style:"destructive",onPress:()=>submit({...draft,archived:true})}])}/>}
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView>
 </Modal>
}
const s=StyleSheet.create({
 top:{flexDirection:"row",alignItems:"center",gap:8,padding:14,borderBottomWidth:1,borderBottomColor:"#223c36"},
 card:{gap:12,padding:16,backgroundColor:"#102420",borderWidth:1,borderColor:"#26443e",borderRadius:20},
 tag:{fontSize:12,fontWeight:"800",letterSpacing:1.3,color:mint},
 heading:{fontSize:20,fontWeight:"700",color:white},
 wrap:{flexDirection:"row",flexWrap:"wrap",gap:7},
 copy:{color:white,fontSize:16,lineHeight:23},
 small:{color:mist,fontSize:14,lineHeight:20},
 input:{borderWidth:1,borderColor:"#315049",backgroundColor:dark,padding:13,borderRadius:14,color:white,fontSize:16,minHeight:48},
 btn:{minHeight:44,justifyContent:"center",alignItems:"center",backgroundColor:"#1c3832",borderRadius:15,paddingHorizontal:13,paddingVertical:8}
});
