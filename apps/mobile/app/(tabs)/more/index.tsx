import {filterAccess} from "../../../lib/mobileDirectory";
import {DirectorySearch} from "../../../components/DirectorySearch";
import {useState} from "react";
import {MODULES,OTHER} from "../../../lib/menu";
import {Row} from "../../../components/FieldUI";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../../../lib/auth-context";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";

export default function MoreScreen() {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const isAdmin = profile?.role === "admin";
  const styles = useThemedStyles(createStyles);

  const [term,setTerm]=useState("");
  const visibleModules = filterAccess(MODULES,isAdmin,term);
  const visibleOther = filterAccess(OTHER,isAdmin,term);

  const showSettings="settings".includes(term.trim().toLowerCase());

  const confirmSignOut = () => {
    Alert.alert("Sign out", "Are you sure you want to sign out?", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => signOut() },
    ]);
  };

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen} edges={["top"]}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>More</Text>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingHorizontal:16,paddingBottom:32,gap:8}}>
          <DirectorySearch label="Find a module" value={term} set={setTerm}/>
          {showSettings&&<Row label="Settings" press={()=>router.push("/settings")}/>}
          {!showSettings&&!visibleModules.length&&!visibleOther.length&&<Text style={styles.empty}>No matching modules</Text>}
          {!!visibleModules.length&&<Text accessibilityRole="header" style={styles.group}>Modules</Text>}
          {visibleModules.map(item=><Row key={item.label} label={item.label} press={()=>router.push(item.href)}/>)}
          {!!visibleOther.length&&<Text accessibilityRole="header" style={styles.group}>Other</Text>}
          {visibleOther.map(item=><Row key={item.label} label={item.label} press={()=>router.push(item.href)}/>)}

          <Pressable accessibilityRole="button" style={styles.signOutButton} onPress={confirmSignOut}>
            <Text style={styles.signOutText}>Sign Out</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    screen: { flex: 1, backgroundColor: tokens.background },
    header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
    headerTitle: { fontSize: font.title + 4, fontWeight: "700" as const, color: tokens.textPrimary, letterSpacing: 1, ...mono },
    group: {marginTop:12,fontSize:font.label,fontWeight:"700" as const,letterSpacing:1,color:tokens.accent,textTransform:"uppercase" as const,...mono},
    empty: {color:tokens.textMuted,fontSize:font.body,...mono},
    signOutButton: {
      marginTop: 20,
      borderWidth: 1,
      borderColor: tokens.danger,
      borderRadius: 16,
      paddingVertical: 12,
      alignItems: "center" as const,
    },
    signOutText: { color: tokens.danger, fontWeight: "700" as const, letterSpacing: 1.5, textTransform: "uppercase" as const, ...mono },
  };
}
