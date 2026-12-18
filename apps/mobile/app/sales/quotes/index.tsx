import { SalesRegister } from "../../../components/SalesRegister";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Quote, QuoteStatus } from "@jmssaas/shared";
import { useAuth } from "../../../lib/auth-context";
import { useIsOnline } from "../../../lib/connectivity";
import { useRefetchOnFocus, useSupabaseFetch } from "../../../lib/use-supabase-fetch";
import { supabase } from "../../../lib/supabase";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";
import { ThemedRequiresConnectionNotice } from "../../../components/theme/ThemedRequiresConnectionNotice";

const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
  expired: "Expired",
};

type QuoteRow = Quote & { clients: { name: string } | null };

export default function QuotesScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const isOnline = useIsOnline();
  const styles = useThemedStyles(createStyles);

  const { data: quotes, loading, error, refetch } = useSupabaseFetch<QuoteRow[]>(async () => {
    const { data, error } = await supabase
      .from("quotes")
      .select("*, clients(name)")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as QuoteRow[];
  }, [isOnline]);
  useRefetchOnFocus(refetch);

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <Text style={styles.link}>‹ Back</Text>
          </Pressable>
          <Text style={styles.title}>Quotes</Text>
          {profile?.role === "admin" ? (
            <Pressable accessibilityRole="button" accessibilityLabel="New quote" style={styles.addButton} onPress={() => router.push("/sales/quotes/new")} hitSlop={8}>
              <Text style={styles.addButtonText}>+</Text>
            </Pressable>
          ) : (
            <View style={styles.addButtonSpacer} />
          )}
        </View>

        {!isOnline ? (
          <ThemedRequiresConnectionNotice label="Quotes" />
        ) : (
          <SalesRegister
            rows={quotes ?? []}
            noun="quote"
            labels={STATUS_LABELS}
            loading={loading}
            error={error}
            reload={refetch}
            open={id => router.push(`/sales/quotes/${id}`)}
          />
        )}
      </SafeAreaView>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    screen: { flex: 1, backgroundColor: tokens.background },
    header: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 10,
      gap: 6,
    },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    title: { fontSize: font.title + 4, fontWeight: "700" as const, color: tokens.textPrimary, letterSpacing: 0.2, flex: 1, ...mono },
    addButton: {
      width: 46,
      height: 46,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: tokens.accent,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      backgroundColor: tokens.accentGlow,
    },
    addButtonSpacer: { width: 46, height: 46 },
    addButtonText: { color: tokens.accent, fontSize: 22, fontWeight: "700" as const, marginTop: -2, ...mono },
  };
}
