import {Pressable,Text,TextInput,View} from "react-native";
import {useTheme} from "../lib/theme-context";

export {matchesDirectory} from "../lib/mobileDirectory";

type SearchProps = {label:string; value:string; set:(value:string)=>void; count?:number};
export function DirectorySearch({label,value,set,count}:SearchProps){
  const {tokens}=useTheme();
  return <View style={{marginBottom:14,gap:8}}>
    <View style={{backgroundColor:tokens.surface,flexDirection:"row",alignItems:"center",borderWidth:1,borderColor:tokens.border,borderRadius:16,paddingHorizontal:14}}>
      <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={tokens.textMuted}
        value={value} autoCorrect={false} onChangeText={set} returnKeyType="search"
        style={{flex:1,minHeight:50,fontSize:16,color:tokens.textPrimary}}/>
      {!!value&&<Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={()=>set("")}
        style={{minHeight:46,justifyContent:"center",paddingLeft:10}}>
        <Text style={{color:tokens.accent,fontWeight:"700"}}>Clear</Text>
      </Pressable>}
    </View>
    {count!=null&&<Text accessibilityLiveRegion="polite" style={{fontSize:14,color:tokens.textMuted}}>
      {count===0?"No matches":count+" "+(count===1?"result":"results")}
    </Text>}
  </View>;
}
