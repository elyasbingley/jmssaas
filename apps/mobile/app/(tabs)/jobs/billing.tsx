import { BackButton } from "../../../components/theme/TouchControls";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatCentsAsAud, type Invoice, type Quote } from "@jmssaas/shared";
import { useAuth } from "../../../lib/auth-context";
import { useIsOnline } from "../../../lib/connectivity";
import { useRefetchOnFocus, useSupabaseFetch } from "../../../lib/use-supabase-fetch";
import { supabase } from "../../../lib/supabase";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";
import { Panel } from "../../../components/theme/Panel";
import { ThemedButton } from "../../../components/theme/ThemedButton";

// Combined Billing entry point for a job - both quotes and invoices, each
// with its own total (never summed together). Tapping either navigates to
// the existing quote/invoice detail screen, same as everywhere else in the
// app, so editing/sending/creating works exactly as normal.
export default function JobBillingScreen() {
  const { jobCardId } = useLocalSearchParams<{ jobCardId: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const isOnline = useIsOnline();
  const styles = useThemedStyles(createStyles);

  // "+ New Quote"/"+ New Invoice" below need this job's client_id to pass
  // through as the clientId param - quotes/new.tsx and invoices/new.tsx
  // lock the client picker whenever jobCardId is present (expecting it to
  // auto-fill from clientId), so arriving with jobCardId but no clientId
  // left the field locked AND empty with no way to pick a client at all.
  const { data: jobCard, loading: jobCardLoading, refetch: retryClient } = useSupabaseFetch<{ client_id: string } | null>(async () => {
    if (!isOnline) return null;
    const { data, error } = await supabase.from("job_cards").select("client_id").eq("id", jobCardId).single();
    if (error) throw error;
    return data as { client_id: string };
  }, [jobCardId, isOnline]);

  const { data: quotes, loading: quotesLoading, error: quotesError, refetch: refetchQuotes } = useSupabaseFetch<Quote[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("quotes").select("*").eq("job_card_id", jobCardId);
    if (error) throw error;
    return (data ?? []) as Quote[];
  }, [jobCardId, isOnline]);
  useRefetchOnFocus(refetchQuotes);

  const { data: invoices, loading: invoicesLoading, error: invoicesError, refetch: refetchInvoices } = useSupabaseFetch<Invoice[]>(async () => {
    if (!isOnline) return [];
    const { data, error } = await supabase.from("invoices").select("*").eq("job_card_id", jobCardId);
    if (error) throw error;
    return (data ?? []) as Invoice[];
  }, [jobCardId, isOnline]);
  useRefetchOnFocus(refetchInvoices);

  const isAdmin = profile?.role === "admin";

  return (
    <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <BackButton onPress={() => router.back()} />
        <Text style={styles.headerTitle}>Billing</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
        {isOnline && isAdmin && !jobCardLoading && !jobCard?.client_id && (
          <Pressable onPress={() => retryClient()} accessibilityRole="button">
            <Text style={styles.empty}>Client unavailable. Tap to retry before creating a document.</Text>
          </Pressable>
        )}
        <Panel title="Quotes">
          {(quotes ?? []).map((q) => (
            <Pressable key={q.id} style={styles.row} onPress={() => router.push(`/sales/quotes/${q.id}`)}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowText}>{q.quote_number}</Text>
                <Text style={styles.rowMeta}>{q.status.charAt(0).toUpperCase() + q.status.slice(1)}</Text>
              </View>
              <Text style={styles.rowTotal}>{formatCentsAsAud(q.total_cents)}</Text>
            </Pressable>
          ))}
          {isOnline && quotesError ? (
            <Pressable accessibilityRole="button" onPress={() => refetchQuotes()}>
              <Text style={styles.empty}>Couldn’t load quotes. Tap to retry.</Text>
            </Pressable>
          ) : isOnline && quotesLoading ? <Text style={styles.empty}>Loading quotes…</Text>
            : isOnline && (quotes ?? []).length === 0 ? <Text style={styles.empty}>No quotes linked to this job.</Text> : null}
          {!isOnline ? (
            <Text style={styles.empty}>Connect to view or create quotes.</Text>
          ) : isAdmin ? (
            <ThemedButton
              variant="secondary"
              label={jobCardLoading ? "Loading..." : "+ New Quote"}
              disabled={jobCardLoading || !jobCard?.client_id}
              onPress={() => router.push({ pathname: "/sales/quotes/new", params: { jobCardId, clientId: jobCard?.client_id } })}
            />
          ) : null}
        </Panel>

        <Panel title="Invoices">
          {(invoices ?? []).map((inv) => (
            <Pressable key={inv.id} style={styles.row} onPress={() => router.push(`/sales/invoices/${inv.id}`)}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowText}>{inv.invoice_number}</Text>
                <Text style={styles.rowMeta}>
                  {inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                  {inv.status !== "paid" && inv.status !== "void" && inv.amount_paid_cents > 0
                    ? ` · ${formatCentsAsAud(Math.max(inv.total_cents - inv.amount_paid_cents, 0))} owing`
                    : ""}
                </Text>
              </View>
              <Text style={styles.rowTotal}>{formatCentsAsAud(inv.total_cents)}</Text>
            </Pressable>
          ))}
          {isOnline && invoicesError ? (
            <Pressable accessibilityRole="button" onPress={() => refetchInvoices()}>
              <Text style={styles.empty}>Couldn’t load invoices. Tap to retry.</Text>
            </Pressable>
          ) : isOnline && invoicesLoading ? <Text style={styles.empty}>Loading invoices…</Text>
            : isOnline && (invoices ?? []).length === 0 ? <Text style={styles.empty}>No invoices linked to this job.</Text> : null}
          {!isOnline ? (
            <Text style={styles.empty}>Connect to view or create invoices.</Text>
          ) : isAdmin ? (
            <ThemedButton
              variant="secondary"
              label={jobCardLoading ? "Loading..." : "+ New Invoice"}
              disabled={jobCardLoading || !jobCard?.client_id}
              onPress={() => router.push({ pathname: "/sales/invoices/new", params: { jobCardId, clientId: jobCard?.client_id } })}
            />
          ) : null}
        </Panel>
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  return {
    container: { flex: 1, backgroundColor: tokens.background },
    header: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: tokens.border,
    },
    backLink: { color: tokens.accent, fontFamily: fontFamily.mobileFontFamily, fontSize: font.body, letterSpacing: 0.2 },
    headerTitle: {
      color: tokens.textPrimary,
      fontFamily: fontFamily.mobileFontFamily,
      fontSize: font.title,
      fontWeight: "700" as const,
    },
    row: { marginHorizontal: 12, marginVertical: 5, paddingHorizontal: 14, borderRadius: 20, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,
      flexDirection: "row" as const,
      justifyContent: "space-between" as const,
      alignItems: "center" as const,
      paddingVertical: 14,
    },
    rowText: { color: tokens.textPrimary, fontWeight: "600" as const, fontSize: font.body, fontFamily: fontFamily.mobileFontFamily },
    rowMeta: { color: tokens.textMuted, fontSize: font.label, marginTop: 2, fontFamily: fontFamily.mobileFontFamily },
    rowTotal: { color: tokens.accent, fontWeight: "700" as const, fontSize: font.body, fontFamily: fontFamily.mobileFontFamily },
    empty: { textAlign: "center" as const, color: tokens.textMuted, padding: 12, fontFamily: fontFamily.mobileFontFamily },
  };
}
