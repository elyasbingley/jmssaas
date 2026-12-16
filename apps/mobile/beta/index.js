import "react-native-get-random-values";
import React, { useEffect, useState, useRef } from "react";
import { registerRootComponent } from "expo";
import { View, Text, Pressable, StatusBar, TextInput, ScrollView, KeyboardAvoidingView, StyleSheet } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { PowerSyncDatabase, Schema } from "@powersync/react-native";
import { filename, initialise, addNote, allNotes } from "./store";

const database = new PowerSyncDatabase({ schema: new Schema({}), database: { dbFilename: filename } });
const start = async () => { await database.init(); return initialise(database); };
function Trial() {
  const [jobs,setJobs] = useState([]);
  const [selected,select] = useState("B01");
  const [notes,setNotes] = useState([]);
  const [drafts,setDrafts] = useState({});
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const saving = useRef(false);
  const draft = drafts[selected] || "";
  const job = jobs.find(row => row.id === selected);
  const refresh = async () => {
    setError("");
    try {
      const list = await start();
      setNotes(await allNotes(database));
      setJobs(list);
    } catch { setError("Couldn’t load the trial database. Reopen JMS Beta to retry."); }
  };
  useEffect(() => { void refresh(); },[]);
  const save = async () => {
    if (saving.current || !draft.trim()) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await addNote(database,selected,draft);
      setDrafts(prev=>({...prev,[selected]:""}));
      await refresh();
    } catch { setError("Couldn’t save this note. Your draft is still here."); }
    finally { saving.current=false; setBusy(false); }
  };
  return <SafeAreaView style={s.page}>
    <StatusBar barStyle="light-content" />
    <KeyboardAvoidingView style={{flex:1}} behavior="height">
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.stack}>
      <View style={s.row}><Text style={s.brand}>JMS  /  BETA</Text><Text style={s.tag}>OFFLINE TRIAL</Text></View>
      <Text style={s.title}>Practice jobs</Text>
      <Text style={s.muted}>Fictional records on this phone only. Use sample details. Nothing sends to clients.</Text>
      <View style={s.row}>{jobs.map(row=><Pressable key={row.id} accessibilityRole="button" accessibilityLabel={row.id+" "+row.suburb} accessibilityState={{selected:selected===row.id}} onPress={()=>select(row.id)} style={({pressed})=>[s.tab,selected===row.id&&s.active,pressed&&s.press]}><Text style={s.label}>{row.id}</Text></Pressable>)}</View>
      {job && <View style={s.card}>
        <Text style={s.brand}>{job.stage.toUpperCase()}</Text>
        <Text style={s.name}>{job.client}</Text>
        <Text style={s.muted}>{job.suburb} NSW</Text>
        <Text style={s.body}>{job.summary}</Text>
      </View>}
      {!!error && <Text accessibilityRole="alert" style={{color:"#ffad96"}}>{error}</Text>}
      {!job ? <Text style={s.muted}>{error ? "Trial unavailable" : "Opening practice jobs…"}</Text> : <>
        <Text style={s.label}>Local diary</Text>
        <TextInput editable={!busy} style={s.input} placeholderTextColor="#92a8a6" placeholder="Add a practice note" accessibilityLabel="Practice note" value={draft} multiline maxLength={500} onChangeText={value=>setDrafts(prev=>({...prev,[selected]:value}))} />
        <Pressable accessibilityRole="button" disabled={busy||!draft.trim()} onPress={save} style={({pressed})=>[s.save,(!draft.trim()||busy)&&{opacity:0.55},pressed&&s.press]}><Text style={s.saveLabel}>{busy?"Saving…":"Save on this phone"}</Text></Pressable>
        {notes.filter(n=>n.job===selected).map(n=><View style={s.card} key={n.id}><Text style={s.brand}>SAVED LOCALLY</Text><Text style={s.body}>{n.body}</Text></View>)}
      </>}
    </ScrollView></KeyboardAvoidingView>
  </SafeAreaView>;
}
const s=StyleSheet.create({
 page:{flex:1,backgroundColor:"#0b1518"},stack:{padding:22,gap:15,paddingBottom:52},
 row:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:10},
 brand:{fontSize:13,fontWeight:"800",letterSpacing:1.4,color:"#60edca"},
 tag:{fontSize:11,color:"#ffc675",fontWeight:"700",letterSpacing:1},
 title:{fontSize:33,fontWeight:"700",letterSpacing:-1,color:"#f4fbfa"},
 name:{fontSize:24,fontWeight:"700",color:"#f4fbfa"},
 label:{fontSize:17,fontWeight:"600",color:"#f4fbfa"},
 body:{fontSize:17,lineHeight:25,color:"#e2f0ee"},muted:{fontSize:15,lineHeight:22,color:"#a7bdbd"},
 tab:{flex:1,alignItems:"center",justifyContent:"center",minHeight:52,borderRadius:14,backgroundColor:"#17282d"},
 active:{backgroundColor:"#17554c",borderColor:"#60edca",borderWidth:1},press:{opacity:0.7},
 card:{padding:19,borderRadius:18,gap:9,backgroundColor:"#15262a"},
 input:{fontSize:17,textAlignVertical:"top",minHeight:94,padding:15,color:"#fafafa",borderRadius:14,borderWidth:1,borderColor:"#486369"},
 save:{minHeight:56,backgroundColor:"#60edca",borderRadius:16,alignItems:"center",justifyContent:"center"},
 saveLabel:{color:"#09211d",fontSize:17,fontWeight:"700"}
});
function App(){return <SafeAreaProvider><Trial /></SafeAreaProvider>}
registerRootComponent(App);
