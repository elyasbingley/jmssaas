import {useState,useCallback,useEffect} from "react";
import {Modal,View,Text,Alert,ScrollView} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {useFocusEffect,useRouter,useLocalSearchParams,type Href} from "expo-router";
import {useAuth} from "../lib/auth-context";
import {MODULES,OTHER} from "../lib/menu";
import {four} from "../lib/fieldModel";
import {ActionPicker,Row} from "./FieldUI";

export function useNewForm(show:(v:boolean)=>void,allowed=true){
 const router=useRouter();
 const {create}=useLocalSearchParams<{create?:string}>();
 useEffect(()=>{
   if(create==="1"){
     router.setParams({create:undefined});
     if(allowed)show(true);
   }
 },[create,allowed,show,router]);
}
export function QuickActions({close}:{close?:()=>void}){
 const router=useRouter(),{profile}=useAuth();
 const admin=profile?.role==="admin";
 const key="quick.v1."+profile?.tenant_id+"."+profile?.id;
 const routes:Record<string,Href>={
   Job:admin?"/jobs?create=1":"/jobs",Task:admin?"/tasks?create=1":"/tasks",
   Note:"/notes?create=1",Client:"/sales/clients?create=1",
   ...(admin?{Quote:"/sales/quotes/new" as Href,Invoice:"/sales/invoices/new" as Href}:{}),
   Calendar:"/calendar",Timesheet:"/timesheet",Jobs:"/jobs",Settings:"/settings",Notifications:"/notifications"
 };
 for(const item of [...MODULES,...OTHER])if(!item.adminOnly||admin)routes[item.label]=item.href;
 const allowed=Object.keys(routes);
 const [saved,set]=useState<unknown>(null);
 useFocusEffect(useCallback(()=>{
   let active=true;
   AsyncStorage.getItem(key).then(raw=>{if(active)set(JSON.parse(raw||"null"))}).catch(()=>{if(active)set(null)});
   return ()=>{active=false};
 },[key]));
 const list=four(saved,allowed);
 if(!close)return <View style={{padding:16,backgroundColor:"#071311",borderRadius:20,margin:12}}>
   <ActionPicker list={list} allowed={allowed} save={next=>{
     set(next);
     AsyncStorage.setItem(key,JSON.stringify(next)).catch(()=>{set(saved);Alert.alert("Could not save shortcuts")});
   }}/>
 </View>;
 return <Modal transparent animationType="slide" onRequestClose={close}>
  <View style={{flex:1,backgroundColor:"#0009",justifyContent:"flex-end"}}>
    <ScrollView style={{maxHeight:"85%",backgroundColor:"#071311",borderTopLeftRadius:26,borderTopRightRadius:26}} contentContainerStyle={{padding:22,gap:10,paddingBottom:44}}>
      <Text style={{color:"#59e8d3",fontWeight:"800",letterSpacing:2}}>QUICK ACTIONS</Text>
      {list.map(x=><Row key={x} label={(["Job","Task","Note","Client","Quote","Invoice"].includes(x)&&(admin||!["Job","Task"].includes(x))?"New ":"")+x} press={()=>{close();router.push(routes[x]!)}}/>)}
      <Row label="Cancel" press={close}/>
    </ScrollView>
  </View>
 </Modal>
}