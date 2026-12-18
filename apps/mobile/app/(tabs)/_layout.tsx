import {useTheme} from "../../lib/theme-context";
import {Tabs} from "expo-router";
import {useState} from "react";
import {View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {Navigation} from "../../components/FieldBar";
import {QuickActions} from "../../components/QuickActions";
type TabRoute = { key: string; name: string; params?: object; state?: { routes: { name: string }[] } };


export default function TabsLayout(){
 const {tokens}=useTheme();
 const [quick,setQuick]=useState(false);
 const insets=useSafeAreaInsets();
 const names:Record<string,string>={Home:"index",Jobs:"jobs",Calendar:"planner",More:"more"};
 return <>
 <Tabs screenOptions={{headerShown:false}} tabBar={({state,navigation})=>{
   const active=Object.keys(names).find(k=>names[k]===state.routes[state.index]?.name)||"";
   return <View style={{paddingBottom:insets.bottom,backgroundColor:tokens.background}}>
     <Navigation active={active} disabled={false} go={name=>{
       if(name==="Add"){setQuick(true);return}
       const route=state.routes.find(r=>r.name===names[name]);
       if(!route)return;
       const event=navigation.emit({type:"tabPress",target:route.key,canPreventDefault:true});
       if(!event.defaultPrevented&&name!==active)navigation.navigate(route.name);
     }}/>
   </View>
 }}>
 <Tabs.Screen name="index"/>
 <Tabs.Screen name="jobs"
 listeners={({ navigation }) => ({
          // Tapping Jobs always shows the job list, even when the tab was
          // last left on a job card (or a job was opened from Home, so the
          // tab holds a card with no list underneath). Resetting the tab's
          // route without its nested state starts it fresh on the list.
          tabPress: (e) => {
            const state = navigation.getState() as { routes: TabRoute[] };
            const jobs = state.routes.find((r) => r.name === "jobs");
            const nested = jobs?.state;
            const onList = !nested || (nested.routes.length === 1 && nested.routes[0]?.name === "index");
            if (!jobs || onList) return;
            e.preventDefault();
            navigation.reset({
              index: state.routes.indexOf(jobs),
              routes: state.routes.map((r) => (r === jobs ? { key: r.key, name: r.name, params: r.params } : r)),
            });
          },
        })}
      />

 <Tabs.Screen name="planner"/>
 <Tabs.Screen name="more"/>
 <Tabs.Screen name="notifications" options={{href:null}}/>
 </Tabs>
 {quick&&<QuickActions close={()=>setQuick(false)}/>}
 </>
}