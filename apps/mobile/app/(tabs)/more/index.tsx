import {filterAccess} from "../../../lib/mobileDirectory";
import {DirectorySearch} from "../../../components/DirectorySearch";
import {useState} from "react";
import {MODULES,OTHER,type MenuItem} from "../../../lib/menu";
import {Row} from "../../../components/FieldUI";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../../../lib/auth-context";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";
import { Panel } from "../../../components/theme/Panel";

function MenuRow({item,onPress}:{item:MenuItem; onPress:()=>void;styles:ReturnType<typeof createStyles>}) {
 return <View style={{marginVertical:3}}><Row label={item.label} press={onPress}/></View>;
}
export default function MoreScreen() {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const isAdmin = profile?.role === "admin";
  const styles = useThemedStyles(createStyles);

  const [term,setTerm]=useState("");
  const visibleModules = filterAccess(MODULES,isAdmin,term);
  const visibleOther = filterAccess(OTHER,isAdmin,term);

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
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 32 }}>
          <View style={{paddingHorizontal:16}}><DirectorySearch label="Find a module" value={term} set={setTerm}/></View>
          {!visibleModules.length&&!visibleOther.length&&<Text style={styles.headerTitle}>No matching modules</Text>}
          <Panel title="Settings">
            <MenuRow item={{ href: "/settings", label: "Settings" }} styles={styles} onPress={() => router.push("/settings")} />
          </Panel>

          {!!visibleModules.length&&<Panel title="Modules">
            {visibleModules.map((item, i) => (
              <View key={item.label}>
                <MenuRow item={item} styles={styles} onPress={() => router.push(item.href)} />
                {i < visibleModules.length - 1 ? <View style={styles.divider} /> : null}
              </View>
            ))}
          </Panel>}

          {visibleOther.length ? (
            <Panel title="Other">
              {visibleOther.map((item, i) => (
                <View key={item.label}>
                  <MenuRow item={item} styles={styles} onPress={() => router.push(item.href)} />
                  {i < visibleOther.length - 1 ? <View style={styles.divider} /> : null}
                </View>
              ))}
            </Panel>
          ) : null}

          <Pressable style={styles.signOutButton} onPress={confirmSignOut}>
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
    row: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, paddingVertical: 12 },
    rowLabel: { fontSize: font.body, color: tokens.textPrimary, ...mono },
    rowChevron: { fontSize: font.body + 2, color: tokens.accent },
    divider: { height: 1, backgroundColor: tokens.border },
    signOutButton: {
      marginHorizontal: 12,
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
