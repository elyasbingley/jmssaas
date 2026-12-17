import {Alert, Linking, PermissionsAndroid} from "react-native";
import {File, Paths} from "expo-file-system";
import {db} from "./db";
import {queuePhoto} from "./store";

export async function allowCamera() {
  try {
    const permission=PermissionsAndroid.PERMISSIONS.CAMERA;
    if(await PermissionsAndroid.check(permission))return true;
    const choice=await PermissionsAndroid.request(permission);
    if(choice===PermissionsAndroid.RESULTS.GRANTED)return true;
    if(choice===PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN){
      Alert.alert("Camera access is off","Allow camera access in JMS Beta settings or choose Import.",[
        {text:"Cancel",style:"cancel"},
        {text:"Open settings",onPress:()=>Linking.openSettings().catch(()=>{})}
      ]);
    }
  } catch {Alert.alert("Camera permission unavailable","You can still import images.");}
  return false;
}

export async function stage(job,asset) {
  const ext={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[asset.mimeType];
  if(!ext) throw Error("Unsupported image");
  const copy=new File(Paths.document,"capture-"+job+"-"+Date.now()+"-"+Math.random().toString(36).slice(2)+"."+ext);
  try {
    await new File(asset.uri).copy(copy);
    const result=await queuePhoto(db,job,copy.uri);
    return {job,uri:copy.uri,id:result.lastInsertRowId,decision:null};
  } catch(e){try{if(copy.exists)await copy.delete();}catch{} throw e;}
}

export async function importBatch(job,onItem) {
  const {getDocumentAsync}=require("expo-document-picker");
  const result=await getDocumentAsync({type:["image/jpeg","image/png","image/webp"],multiple:true,copyToCacheDirectory:true});
  if(result.canceled)return false;
  for(const asset of result.assets) onItem(await stage(job,asset));
  return result.assets.length>0;
}
