import {useState,useCallback,useEffect} from "react";
import {Modal,View,Text,Alert,ScrollView,Pressable,StyleSheet,ActivityIndicator} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useTheme} from "../lib/theme-context";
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
 const {tokens,font,fontFamily}=useTheme();
 const insets=useSafeAreaInsets();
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
 const [loaded,setLoaded]=useState("");
 useFocusEffect(useCallback(()=>{
   let active=true;
   AsyncStorage.getItem(key).then(raw=>{if(active)set(JSON.parse(raw||"null"))}).catch(()=>{if(active)set(null)}).finally(()=>{if(active)setLoaded(key)});
   return ()=>{active=false};
 },[key]));
 const list=four(saved,allowed);
 const waiting=<ActivityIndicator color={tokens.accent} accessibilityLabel="Loading shortcuts"/>;
 if(!close&&loaded!==key)return waiting;
 if(!close)return <View style={{padding:16,backgroundColor:tokens.background,borderRadius:20,margin:12}}>
   <ActionPicker list={list} allowed={allowed} save={next=>{
     set(next);
     AsyncStorage.setItem(key,JSON.stringify(next)).catch(()=>{set(saved);Alert.alert("Could not save shortcuts")});
   }}/>
 </View>;
 return <Modal transparent animationType="slide" onRequestClose={close}>
  <View style={{flex:1,backgroundColor:"#0009",justifyContent:"flex-end"}}>
    <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="Dismiss quick actions"/>
    <ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0,maxHeight:"85%",backgroundColor:tokens.background,borderTopLeftRadius:26,borderTopRightRadius:26}} contentContainerStyle={{padding:22,gap:10,paddingBottom:Math.max(insets.bottom+16,32)}}>
      <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
        <Text accessibilityRole="header" style={{flex:1,color:tokens.textPrimary,fontSize:font.title,fontFamily:fontFamily.mobileFontFamily,fontWeight:"700"}}>Quick actions</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Edit shortcuts in settings" style={{padding:12}} onPress={()=>{close();router.push("/settings")}}>
          <Text style={{color:tokens.accent,fontWeight:"700",fontSize:font.body}}>Edit</Text>
        </Pressable>
      </View>
      {loaded!==key?waiting:list.map(x=><Row key={x} label={(["Job","Task","Note","Client","Quote","Invoice"].includes(x)&&(admin||!["Job","Task"].includes(x))?"New ":"")+x} press={()=>{close();router.push(routes[x]!)}}/>)}
      <Row label="Cancel" press={close}/>
    </ScrollView>
  </View>
 </Modal>
}