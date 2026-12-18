import { BackButton } from "../../../components/theme/TouchControls";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";

// Small chooser page - "Quotes & Invoices" on the More screen leads here,
// which just picks between the two existing (unchanged) sections rather
// than merging them into one screen.
export default function QuotesInvoicesScreen() {
  const router = useRouter();
  const styles = useThemedStyles(createStyles);
  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <BackButton onPress={() => router.back()} />
          <Text style={styles.headerTitle}>Quotes & Invoices</Text>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.grid}>
          <Pressable accessibilityRole="button" style={styles.tile} onPress={() => router.push("/sales/quotes")}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.tileLabel}>Quotes</Text>
              <Text style={styles.description}>Review estimates and track approvals</Text>
            </View>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.tile} onPress={() => router.push("/sales/invoices")}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.tileLabel}>Invoices</Text>
              <Text style={styles.description}>Check due dates and outstanding balances</Text>
            </View>
            <Text style={styles.arrow}>›</Text>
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
    header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, gap: 6 },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    headerTitle: { fontSize: font.title + 4, fontWeight: "700" as const, color: tokens.textPrimary, letterSpacing: 0.2, ...mono },
    grid: { padding: 16, gap: 12 },
    tile: {
      flexDirection: "row" as const,
      padding: 18,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.border,
      borderRadius: 20,
      alignItems: "center" as const,
      gap: 12,
    },
    arrow: { ...mono, color: tokens.accent, fontSize: 26 },
    description: { ...mono, color: tokens.textMuted, fontSize: font.body - 1 },
    tileLabel: { ...mono, fontSize: font.body + 2, fontWeight: "700" as const, color: tokens.textPrimary },
  };
}
