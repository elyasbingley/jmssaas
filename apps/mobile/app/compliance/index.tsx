import { BackButton } from "../../components/theme/TouchControls";
import {DirectorySearch,matchesDirectory} from "../../components/DirectorySearch";
import {useState as useDirectoryState} from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@powersync/react";
import { compareCompliance, complianceStatus, complianceStatusText, complianceToday, type ComplianceDocument, type ComplianceStatus } from "@jmssaas/shared";
import { useAuth } from "../../lib/auth-context";
import { useTheme } from "../../lib/theme-context";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";
import { ThemedButton } from "../../components/theme/ThemedButton";

// More > Compliance on the phone. Works offline (PowerSync): everyone sees
// their own tickets and the company, vehicle and equipment documents (to
// show on site); admins also see everyone's tickets. Staff add and renew
// their own tickets here; everything else is managed on the desktop.

export default function ComplianceScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const isAdmin = profile?.role === "admin";
  const styles = useThemedStyles(createStyles);
  const today = complianceToday();

  const { data: docs } = useQuery<ComplianceDocument>("SELECT * FROM compliance_documents WHERE archived_at IS NULL");
  const { data: people } = useQuery<{ id: string; full_name: string }>("SELECT id, full_name FROM profiles ORDER BY full_name");
  const names = new Map(people.map((p) => [p.id, p.full_name]));
  const [term,setTerm]=useDirectoryState("");
  const filtered=docs.filter(d=>matchesDirectory(term,d.title,d.subject,names.get(d.profile_id??""),d.expiry_date));

  const mine = filtered.filter((d) => d.category === "staff" && d.profile_id === profile?.id).sort(compareCompliance);
  const team = filtered.filter((d) => d.category === "staff" && d.profile_id !== profile?.id).sort((a, b) => (names.get(a.profile_id ?? "") ?? "").localeCompare(names.get(b.profile_id ?? "") ?? "") || compareCompliance(a, b));
  const company = filtered.filter((d) => d.category === "company").sort(compareCompliance);
  const vehicles = filtered.filter((d) => d.category === "vehicle").sort((a, b) => (a.subject ?? "").localeCompare(b.subject ?? "") || compareCompliance(a, b));
  const equipment = filtered.filter((d) => d.category === "equipment").sort((a, b) => (a.subject ?? "").localeCompare(b.subject ?? "") || compareCompliance(a, b));
  const mineNeedsAttention = docs.filter(d=>d.category==="staff"&&d.profile_id===profile?.id).filter((d) => ["expired", "due_soon", "due"].includes(complianceStatus(d.expiry_date, today).status));

  const section = (title: string, list: ComplianceDocument[], owner: (d: ComplianceDocument) => string | null, empty?: string) =>
    list.length || empty ? (
      <View style={{ marginBottom: 20 }}>
        <Text style={styles.section}>{title}</Text>
        {list.length ? list.map((d) => <Row key={d.id} doc={d} owner={owner(d)} today={today} onPress={() => router.push(`/compliance/${d.id}`)} />) : <Text style={styles.muted}>{empty}</Text>}
      </View>
    ) : null;

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <BackButton onPress={() => router.back()} />
          <Text style={styles.title}>Compliance</Text>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <Text style={styles.subtitle}>Your tickets and licences, and the company's certificates. Tap one to show it on site. Works without signal.</Text>
          {mineNeedsAttention.length ? (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>
                ⚠ {mineNeedsAttention.map((d) => `${d.title}: ${complianceStatusText(d.expiry_date, today).toLowerCase()}`).join("\n⚠ ")}
              </Text>
            </View>
          ) : null}
          <DirectorySearch label="Search licences, staff or equipment" value={term} set={setTerm}/>
          {section("My tickets", mine, () => null, term ? "No matching tickets." : "Nothing yet. Add your licence, White Card and other tickets so you can show them on site.")}
          <View style={{ marginTop: -8, marginBottom: 20 }}>
            <ThemedButton label="+ Add my ticket or licence" onPress={() => router.push("/compliance/edit")} />
          </View>
          {isAdmin ? section("Team tickets", team, (d) => names.get(d.profile_id ?? "") ?? "Former staff") : null}
          {section("Company", company, () => null)}
          {section("Vehicles", vehicles, (d) => d.subject)}
          {section("Equipment", equipment, (d) => d.subject)}
          {!term && !company.length && !vehicles.length && !equipment.length ? (
            <Text style={styles.muted}>{isAdmin ? "Add company insurances and licences, vehicles and equipment on the desktop (More > Compliance)." : "No company documents yet."}</Text>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </>
  );
}

function Row({ doc, owner, today, onPress }: { doc: ComplianceDocument; owner: string | null; today: string; onPress: () => void }) {
  const styles = useThemedStyles(createStyles);
  const { tokens } = useTheme();
  const { status } = complianceStatus(doc.expiry_date, today);
  return (
    <Pressable onPress={onPress} style={styles.row}>
      <View style={[styles.dot, { backgroundColor: statusColour(tokens, status) }]} />
      <View style={{ flex: 1 }}>
        <Text style={styles.body}>{doc.title}</Text>
        <Text style={styles.muted}>{owner ? `${owner} · ` : ""}{complianceStatusText(doc.expiry_date, today)}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

function statusColour(tokens: StyleTheme["tokens"], status: ComplianceStatus): string {
  return status === "expired" ? tokens.danger : status === "due_soon" || status === "due" ? tokens.warning : status === "current" ? tokens.accent : tokens.textMuted;
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    container: { flex: 1, backgroundColor: tokens.background },
    header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, gap: 6 },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    title: { fontSize: font.title + 4, fontWeight: "800" as const, color: tokens.textPrimary, letterSpacing: 0.2, ...mono },
    subtitle: { color: tokens.textMuted, paddingBottom: 12, fontSize: font.label, ...mono },
    content: { padding: 16, paddingBottom: 48 },
    section: { color: tokens.accent, fontWeight: "700" as const, fontSize: font.label, letterSpacing: 0.4,  marginBottom: 6, ...mono },
    muted: { color: tokens.textMuted, fontSize: font.label, ...mono },
    body: { color: tokens.textPrimary, fontSize: font.body, fontWeight: "600" as const, ...mono },
    row: { flexDirection: "row" as const, alignItems: "center" as const, gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: tokens.border },
    dot: { width: 10, height: 10, borderRadius: 5 },
    chevron: { color: tokens.textMuted, fontSize: font.title, ...mono },
    banner: { borderWidth: 1, borderColor: tokens.warning, borderRadius: 14, padding: 10, marginBottom: 16 },
    bannerText: { color: tokens.warning, fontSize: font.body, ...mono },
  };
}
