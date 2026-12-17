import React,{useState} from "react";
import {Alert,Image,KeyboardAvoidingView,Modal,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {SafeAreaView} from "react-native-safe-area-context";
import {PriceBookItemizedFields} from "../components/PriceBookItemizedFields";
import {UnitPicker} from "../components/UnitPicker";
import {db} from "./db";
import {put} from "./field";
import {money} from "./billing";
import {seedBook} from "./catalogue";
import {adjust,lowStock,saveStock,stockSeed,unitPrice,updateBook,validatePrice} from "./commerce";
import {launchImageLibraryAsync,storage} from "./localImages";

const mint="#59e8d3",ink="#071311",grey="#aac2bd",white="#eef8f6";
const s=StyleSheet.create({
 page:{flex:1,backgroundColor:ink},
 row:{flexDirection:"row",alignItems:"center",flexWrap:"wrap",gap:8},
 stack:{padding:16,gap:14,paddingBottom:60},
 card:{padding:15,borderRadius:19,borderWidth:1,borderColor:"#25443f",backgroundColor:"#112321",gap:12},
 title:{fontWeight:"800",fontSize:25,color:white,flexShrink:1},
 name:{fontWeight:"700",fontSize:18,color:white,flexShrink:1},
 muted:{fontSize:14,color:grey,lineHeight:21},
 key:{fontWeight:"700",fontSize:14,color:mint},
 input:{minHeight:48,color:white,fontSize:16,padding:12,borderWidth:1,borderColor:"#30534e",backgroundColor:ink,borderRadius:13},
 btn:{minHeight:46,justifyContent:"center",paddingHorizontal:15,paddingVertical:8,borderRadius:14,backgroundColor:"#1c3935",maxWidth:"100%"}
});
function Button({label,active,press,hint}){
 return <Pressable accessibilityLabel={hint||label} accessibilityRole="button" onPress={press} style={({pressed})=>[s.btn,active&&{backgroundColor:mint},pressed&&{opacity:.6}]}><Text style={[s.key,active&&{color:ink}]}>{label}</Text></Pressable>
}
function Field({label,value,set,numeric}){
 return <View style={{gap:5}}><Text style={s.muted}>{label}</Text><TextInput accessibilityLabel={label} value={String(value??"")} style={s.input} keyboardType={numeric?"decimal-pad":"default"} onChangeText={set}/></View>
}
function Pick({label,values,value,set,all}){
 return <View style={{gap:6}}><Text style={s.muted}>{label}</Text><ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:7}}>
 {all&&<Button label={all} active={!value} press={()=>set("")}/>}
 {values.map(v=><Button key={v} label={v} active={v===value} press={()=>set(v)}/>)}
 </ScrollView></View>
}
const uid=()=>String(Date.now());
export function TradeDesk({desk}){
 const {page,role,local,run,show}=desk,prices=page==="Price Book",admin=role==="Owner";
 const book=local.book16||seedBook(),stock=local.inventory16||stockSeed(),data=prices?book:stock;
 const [query,search]=useState(""),[category,choose]=useState(""),[sub,narrow]=useState(""),[supplier,filter]=useState("");
 const [location,move]=useState(stock.locations[0]),[low,toggle]=useState(false);
 const [draft,edit]=useState(null),[setup,configure]=useState(""),[name,type]=useState("");
 const patch=v=>edit(old=>({...old,...v}));
 const reset=()=>{edit(null);configure("");type("")};
 const close=()=>draft?Alert.alert("Discard unsaved changes?","",[{text:"Keep editing"},{text:"Discard",onPress:reset}]):setup?reset():show(null);
 const save=async next=>{if(admin&&await run(()=>prices?put(db,"book16",next):saveStock(db,next)))reset()};
 const categoryPick=c=>{choose(c);narrow("")};
 const subs=c=>stock.subcategories.filter(x=>x.category===c).map(x=>x.name);
 const matches=v=>v.toLowerCase().includes(query.trim().toLowerCase());
 const variants=i=>book.variants.filter(v=>v.price_book_item_id===i.id);
 const rows=data.items.filter(i=>(!category||i.category===category)&&(!sub||i.sub===sub)&&(prices?matches(i.description)||variants(i).some(v=>matches(v.name)):matches(i.name+" "+i.supplier))).sort((a,b)=>(a.description||a.name).localeCompare(b.description||b.name));
 const shortage=lowStock(stock,supplier);
 const create=()=>edit(prices?{id:uid(),description:"",category:category||book.categories[0],pricing_model:"legacy",quantity:1,unit:"ea",labour_rate_cents:0,labour_hours:0,material_cost_cents:0,markup_percent:0,material_margin_percent:0,crew:[],materials:[],gst_applicable:true}:
 {id:uid(),name:"",category:category||stock.categories[0],sub,supplier:"",threshold:5,ideal:10,levels:{[location]:0}});
 function submit(){
  if(prices){
   const message=validatePrice(draft);
   if(message)return Alert.alert(message);
   return save(updateBook(book,draft));
  }
  if(!draft.name.trim()||![draft.threshold,draft.ideal,draft.levels[location]??0].every(n=>/^\d{1,8}$/.test(String(n)))||+draft.ideal<+draft.threshold)return Alert.alert("Check stock details","Use a name and whole numbers. Ideal stock must be at least the reorder level.");
  const item={...draft,name:draft.name.trim(),threshold:+draft.threshold,ideal:+draft.ideal,levels:{...draft.levels,[location]:Number(draft.levels[location]??0)}};
  save({...stock,items:[...stock.items.filter(i=>i.id!==item.id),item]});
 }
 async function photo(){
  const r=await launchImageLibraryAsync();
  if(r.canceled)return;
  try{
   const f=storage.from("inventory"),file=uid()+".jpg";
   await f.upload(file,r.assets[0].base64);
   edit(old=>old?.id===draft.id?{...old,image:f.getPublicUrl(file).data.publicUrl}:old);
  }catch{Alert.alert("Couldn’t save photo")}
 }
 const options=prices?{categories:"Category",...(category?{rename:"Rename category"}:{})}:{locations:"Location",categories:"Category",...(category?{subcategories:"Subcategory"}:{}),suppliers:"Supplier"};
 async function add(){
  const v=name.trim(),key=setup==="rename"?"categories":setup;
  const names=key==="subcategories"?subs(category):data[key];
  if(!v||v in Object.prototype||names.some(x=>x.toLowerCase()===v.toLowerCase()))return Alert.alert("Choose a unique name");
  const next=setup==="rename"?{...book,categories:book.categories.map(x=>x===category?v:x),items:book.items.map(i=>i.category===category?{...i,category:v}:i)}:
   {...data,[key]:[...data[key],key==="subcategories"?{category,name:v}:v]};
  if(await run(()=>prices?put(db,"book16",next):saveStock(db,next))){
   if(key==="categories")categoryPick(v);
   if(key==="locations")move(v);
   reset();
  }
 }
 const parent=draft?.price_book_item_id;
 const exists=draft&&(parent?book.variants:data.items).some(i=>i.id===draft.id);
 return <Modal visible onRequestClose={close} animationType="slide">
 <SafeAreaView style={s.page}><KeyboardAvoidingView style={{flex:1}} behavior="height">
 <View style={[s.row,{padding:15,justifyContent:"space-between"}]}><Button label="‹ Back" press={close}/><Text style={s.title}>{page}</Text>
 {admin&&!draft&&!setup&&!low&&<Button label="+ Item" active press={create}/>}</View>
 <ScrollView key={draft?.id||setup||String(low)} contentContainerStyle={s.stack} keyboardShouldPersistTaps="handled">
 {draft?<View style={s.card}>
 <Text style={s.key}>{exists?"EDIT":"NEW"} {parent?"VARIATION":"ITEM"}</Text>
 {parent?<><Text style={s.name}>{draft.description}</Text><Field label="Variation name" value={draft.name} set={name=>patch({name})}/></>:<>
 <Field label={prices?"Description":"Item name"} value={prices?draft.description:draft.name} set={v=>patch(prices?{description:v}:{name:v})}/>
 <Pick label="Category" values={data.categories} value={draft.category} set={category=>patch({category,sub:""})}/>
 </>}
 {prices?<><Text style={s.muted}>Unit</Text><UnitPicker value={draft.unit} onChangeValue={unit=>patch({unit})}/>
 {draft.pricing_model==="itemized"&&<Field label="Benchmark quantity" numeric value={draft.quantity} set={quantity=>patch({quantity})}/>}
 <PriceBookItemizedFields key={draft.id} value={draft} onChange={patch}/>
 <Field label="Warranty" value={draft.warranty_text} set={warranty_text=>patch({warranty_text})}/>
 <View style={s.row}><Button label={draft.gst_applicable?"GST applies":"GST free"} active={draft.gst_applicable} press={()=>patch({gst_applicable:!draft.gst_applicable})}/>
 {!parent&&<Button label="Call-out fee" active={draft.is_callout_fee} press={()=>patch({is_callout_fee:!draft.is_callout_fee})}/>}</View>
 <Text style={s.name}>{money(unitPrice(draft))} / {draft.unit||"unit"} ex GST</Text></>:<>
 <Pick label="Subcategory" values={subs(draft.category)} all="None" value={draft.sub} set={sub=>patch({sub})}/>
 <Pick label="Supplier" values={stock.suppliers} all="None" value={draft.supplier} set={supplier=>patch({supplier})}/>
 <Field label={"On hand · "+location} numeric value={draft.levels[location]??0} set={v=>patch({levels:{...draft.levels,[location]:v}})}/>
 <Field label="Reorder at or below" numeric value={draft.threshold} set={threshold=>patch({threshold})}/>
 <Field label="Ideal stock" numeric value={draft.ideal} set={ideal=>patch({ideal})}/>
 </>}
 {!parent&&<View style={s.row}>{!!draft.image&&<Image source={{uri:draft.image}} style={{width:68,height:68,borderRadius:12}}/>}
 <Button label="Choose photo" press={photo}/>{!!draft.image&&<Button label="Remove photo" press={()=>patch({image:null})}/>}</View>}
 <Button label="Save changes" active press={submit}/>
 {prices&&exists&&<Button label="Delete" press={()=>Alert.alert("Delete this "+(parent?"variation":"item and its variations")+"?","Saved documents will stay unchanged.",[{text:"Cancel"},{text:"Delete",style:"destructive",onPress:()=>save(updateBook(book,draft,true))}])}/>}
 </View>:setup?<View style={s.card}>
 <Field label={options[setup]+(setup==="subcategories"?" · "+category:"")} value={name} set={type}/>
 <Button label="Save" active press={add}/></View>:<>
 {!prices&&<View style={s.row}><Button label="Stock" active={!low} press={()=>toggle(false)}/><Button label={"Low stock  ·  "+lowStock(stock).length} active={low} press={()=>toggle(true)}/></View>}
 {low?<><Pick label="Supplier" values={stock.suppliers} all="All" value={supplier} set={filter}/>
 <View style={s.card}><Text style={s.key}>SHOPPING LIST  ·  {shortage.length}</Text>
 <Text style={s.muted}>Hold to copy. Order quantities bring each location up to ideal stock.</Text>
 <Text selectable style={s.name}>{shortage.map(x=>x.order+" × "+x.name+" · "+x.location+" ("+x.quantity+" left) · "+(x.supplier||"Unassigned")).join("\n\n")||"No low stock"}</Text></View></>:<>
 {!prices&&<Pick label="Location" values={stock.locations} value={location} set={move}/>}
 <Field label={prices?"Search items or variations":"Search items or suppliers"} value={query} set={search}/>
 <Pick label="Category" values={data.categories} value={category} all="All" set={categoryPick}/>
 {!prices&&!!subs(category).length&&<Pick label="Subcategory" values={subs(category)} value={sub} all="All" set={narrow}/>}
 {admin&&<View style={s.row}>{Object.entries(options).map(([k,v])=><Button key={k} label={k==="rename"?v:"+ "+v} press={()=>configure(k)}/>)}</View>}
 <Text style={s.key}>{rows.length} ITEMS  ·  {prices?"EX GST":location}</Text>
 {!rows.length&&<Text style={s.muted}>No items match this selection.</Text>}
 {rows.map(i=>{
 const n=i.levels?.[location]??0;
 return <View key={i.id} style={s.card}>
 <View style={s.row}>{!!i.image&&<Image source={{uri:i.image}} style={{width:52,height:52,borderRadius:12}}/>}
 <View style={{flex:1}}><Text style={s.muted}>{[i.category,i.sub,i.supplier].filter(Boolean).join(" · ")}</Text><Text style={s.name}>{i.description||i.name}</Text></View>
 {admin&&<Button label="Edit" press={()=>edit(i)}/>}</View>
 {prices?<><Text style={[s.title,{color:mint}]}>{money(unitPrice(i))} / {i.unit||"unit"}</Text>
 {variants(i).map(v=><Pressable key={v.id} disabled={!admin} style={s.btn} onPress={()=>edit({...v,description:i.description})}><Text style={s.key}>{v.name}  ·  {money(unitPrice(v))}{admin?"   ›":""}</Text></Pressable>)}
 {admin&&<Button label="+ Variation" press={()=>edit({...i,id:uid(),price_book_item_id:i.id,name:""})}/>}</>:<>
 <View style={[s.row,{justifyContent:"space-between"}]}>
 {[-1,0,1].map(d=>d===0?<Text key={d} style={[s.title,{color:n<=i.threshold?"#ffd08a":mint}]}>{n}</Text>:<Button key={d} label={d<0?"−":"+"} hint={(d<0?"Remove ":"Add ")+i.name} press={()=>run(()=>saveStock(db,adjust(stock,location,i.id,d)))}/>)}
 </View><Text style={s.muted}>Reorder at {i.threshold}  ·  Ideal {i.ideal}{i.levels[location]==null?"  ·  Untracked":""}</Text></>}
 </View>})}</>}
 </>}
 <Text style={s.muted}>Practice only · Saved on this phone</Text>
 </ScrollView></KeyboardAvoidingView></SafeAreaView></Modal>
}
