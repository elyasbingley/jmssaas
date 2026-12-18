import {filterAccess} from "../../lib/mobileDirectory";
import {useStatus} from "@powersync/react";
import Constants from "expo-constants";
import {useState} from "react";
import {DirectorySearch,matchesDirectory} from "../../components/DirectorySearch";
import {QuickActions} from "../../components/QuickActions";
import { ScrollView, Pressable, Text, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../../lib/auth-context";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";

// Narrowed down to just the small config/preference screens (see the More
// screen restructure) - Team/Staff, Automation & Messaging, Real Estate &
// Strata, Forms & Certificates, Subcontractors, B2B & Referrals and Inbox
// all moved out to be direct buttons on the More screen instead, one tap
// closer than nesting them under Settings.
interface SettingsTile {
  href: Href;
  label: string;
  emoji: string;
  adminOnly?: boolean;
}

const ITEMS: SettingsTile[] = [
  { href: "/dashboard-settings", label: "Dashboard", emoji: "📊" },
  { href: "/google-calendar-settings", label: "Google Calendar", emoji: "📅" },
  { href: "/company-settings", label: "Company Details", emoji: "🏢", adminOnly: true },
  { href: "/job-setup", label: "Job Card Setup", emoji: "🛠️", adminOnly: true },
  { href: "/inventory-setup", label: "Inventory Setup", emoji: "📦", adminOnly: true },
  { href: "/channels/templates", label: "SMS Templates", emoji: "💬", adminOnly: true },
  { href: "/channels/whatsapp-templates", label: "WhatsApp Templates", emoji: "🟢", adminOnly: true },
];

export default function SettingsScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const styles = useThemedStyles(createStyles);

  const [term,setTerm]=useState("");
  const {connected,hasSynced}=useStatus();
  const extra=Constants.expoConfig?.extra;
  const visibleItems = filterAccess([...ITEMS,{href:"/ui-settings" as Href,label:"Appearance",emoji:"🎨",adminOnly:false}],isAdmin,term);

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.container} edges={["top"]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <Text style={styles.link}>‹ Back</Text>
          </Pressable>
          <Text style={styles.title}>Settings</Text>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingHorizontal:15,paddingBottom:44,gap:14}}>
          <View style={styles.summary}>
            <Text style={styles.eyebrow}>JMS BETA  ·  1.21.0</Text>
            <Text style={styles.name}>{profile?.full_name}</Text>
            <Text style={styles.hint}>{isAdmin?"Owner":"Technician"} · {connected?"Sync connected":hasSynced?"Offline · Changes sync on reconnect":"Waiting for first sync"}</Text>
            <Text style={styles.hint}>Live account · Changes affect your business</Text>
            {(!extra?.betaPush||!extra?.betaMaps)&&<Text style={styles.hint}>Awaiting beta setup · {[!extra?.betaPush&&"Push notifications",!extra?.betaMaps&&"Map tiles"].filter(Boolean).join(" and ")}</Text>}
          </View>
          <DirectorySearch label="Find a setting" value={term} set={setTerm}/>
          {matchesDirectory(term,"Quick actions shortcuts")&&<QuickActions/>}
          {!visibleItems.length&&!matchesDirectory(term,"Quick actions shortcuts")&&<Text style={styles.hint}>No matching settings</Text>}
          <View style={{gap:9}}>
          {visibleItems.map((item) => (
            <Pressable key={item.label} style={styles.tile} onPress={() => router.push(item.href)}>
              <Text style={styles.tileEmoji}>{item.emoji}</Text>
              <Text style={styles.tileLabel}>{item.label}</Text><Text style={styles.link}>›</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView></SafeAreaView>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    container: { flex: 1, backgroundColor: tokens.background },
    header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, gap: 6 },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    title: { fontSize: font.title + 4, fontWeight: "800" as const, color: tokens.textPrimary, letterSpacing: 0.2, ...mono },
    summary: {gap:7,padding:17,borderRadius:20,borderWidth:1,borderColor:tokens.border,backgroundColor:tokens.surface},
    eyebrow: {fontWeight:"800" as const,fontSize:13,color:tokens.accent,letterSpacing:1},
    name: {fontSize:22,fontWeight:"800" as const,color:tokens.textPrimary},
    hint: {fontSize:font.label+1,color:tokens.textMuted,lineHeight:21},
    tile:{minHeight:62,flexDirection:"row" as const,alignItems:"center" as const,gap:13,padding:15,borderRadius:17,backgroundColor:tokens.surface,borderWidth:1,borderColor:tokens.border},
    tileEmoji:{fontSize:20},
    tileLabel:{flex:1,fontSize:font.body,fontWeight:"700" as const,color:tokens.textPrimary,...mono},
  };
}
