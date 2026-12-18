import { useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { formatCentsAsAud, type Quote, type Invoice } from "@jmssaas/shared";
import { DirectorySearch, matchesDirectory } from "./DirectorySearch";
import { useTheme } from "../lib/theme-context";
import { useThemedStyles, type StyleTheme } from "../lib/use-themed-styles";

type SalesRow = (Quote | Invoice) & { clients: { name: string } | null };
type Props = {
  rows: SalesRow[];
  noun: "quote" | "invoice";
  labels: Record<string, string>;
  loading: boolean;
  error: string | null;
  reload: () => void;
  open: (id: string) => void;
};

function numberOf(row: SalesRow) {
  return "invoice_number" in row ? row.invoice_number : row.quote_number;
}

// Calendar-only dates must remain on the same local day, even when travelling.
function dateLabel(value: string) {
  return new Date(value.slice(0, 10) + "T12:00:00").toLocaleDateString("en-AU", {
    day: "numeric", month: "short", year: "numeric",
  });
}

export function SalesRegister({ rows, noun, labels, loading, error, reload, open }: Props) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const styles = useThemedStyles(createStyles);
  const { tokens } = useTheme();
  const matches = rows.filter(row => matchesDirectory(query, numberOf(row), row.clients?.name));
  const visible = status === "all" ? matches : matches.filter(row => row.status === status);
  const filtered = !!query.trim() || status !== "all";

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
        <DirectorySearch label={"Client or " + noun + " number"} value={query} set={setQuery} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
          {["all", ...Object.keys(labels)].map(key => {
            const count = key === "all" ? matches.length : matches.filter(row => row.status === key).length;
            const selected = key === status;
            return (
              <Pressable key={key} onPress={() => setStatus(key)} accessibilityRole="button"
                accessibilityState={{ selected }} style={[styles.chip, selected && styles.activeChip]}>
                <Text style={[styles.meta, selected && { color: tokens.accent }]}>
                  {key === "all" ? "All" : labels[key]} · {count}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      {error && <Pressable style={styles.feedback} onPress={reload} accessibilityRole="button">
        <Text style={{ color: tokens.danger }}>{error}</Text>
        <Text style={styles.action}>Try again</Text>
      </Pressable>}
      <FlatList
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 10 }}
        data={visible}
        keyExtractor={item => item.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={tokens.accent} colors={[tokens.accent]} />}
        renderItem={({ item }) => {
          const invoice = "invoice_number" in item;
          const end = invoice ? item.due_date : item.expiry_date;
          const due = invoice && (item.status === "sent" || item.status === "overdue")
            ? Math.max(0, item.total_cents - item.amount_paid_cents) : 0;
          const color = item.status === "overdue" || item.status === "declined" ? tokens.danger
            : item.status === "paid" || item.status === "accepted" ? tokens.accent
            : item.status === "sent" ? tokens.warning : tokens.textMuted;
          return (
            <Pressable accessibilityRole="button" onPress={() => open(item.id)}
              style={({ pressed }) => [styles.card, pressed && styles.activeChip]}>
              <View style={styles.split}>
                <Text style={styles.number}>{numberOf(item)}</Text>
                <Text style={[styles.badge, { color }]}>{labels[item.status] ?? item.status}</Text>
              </View>
              <View style={styles.split}>
                <Text style={styles.name}>{item.clients?.name || "Unknown client"}</Text>
                <Text style={styles.amount}>{formatCentsAsAud(item.total_cents)}</Text>
              </View>
              <View style={styles.split}>
                <Text style={styles.meta}>
                  {end ? (invoice ? "Due " : "Expiry ") + dateLabel(end) : "Issued " + dateLabel(item.issue_date)}
                </Text>
                {due > 0 && due < item.total_cents && <Text style={styles.meta}>{formatCentsAsAud(due)} owing</Text>}
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={!loading && !error ? (
          <View style={styles.feedback}>
            <Text style={styles.meta}>{filtered ? "No matching " + noun + "s." : "No " + noun + "s yet."}</Text>
            {filtered && <Pressable accessibilityRole="button" onPress={() => { setStatus("all"); setQuery(""); }}>
              <Text style={styles.action}>Clear filters</Text>
            </Pressable>}
          </View>
        ) : null}
      />
    </View>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const family = { fontFamily: fontFamily.mobileFontFamily };
  return {
    card: { gap: 9, padding: 16, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border, borderRadius: 19 },
    split: { flexDirection: "row" as const, alignItems: "center" as const, flexWrap: "wrap" as const, justifyContent: "space-between" as const, gap: 8 },
    chip: { minHeight: 44, paddingHorizontal: 14, justifyContent: "center" as const, borderRadius: 14, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border },
    activeChip: { backgroundColor: tokens.accentGlow, borderColor: tokens.accent },
    number: { ...family, color: tokens.textMuted, fontSize: font.label + 1, fontWeight: "700" as const },
    badge: { ...family, fontSize: font.label, fontWeight: "700" as const, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 10, backgroundColor: tokens.background },
    name: { ...family, color: tokens.textPrimary, fontSize: font.body, flexGrow: 1, flexBasis: "44%" as const, fontWeight: "600" as const },
    amount: { ...family, color: tokens.textPrimary, fontSize: font.body + 2, fontWeight: "800" as const },
    meta: { ...family, color: tokens.textMuted, fontSize: font.label + 1 },
    action: { ...family, color: tokens.accent, fontSize: font.body, fontWeight: "700" as const, paddingVertical: 14 },
    feedback: { padding: 16, alignItems: "center" as const },
  };
}
