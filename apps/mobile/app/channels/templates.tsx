import { BackButton } from "../../components/theme/TouchControls";
import { useState } from "react";
import { Alert, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { GENERIC_MESSAGE_PLACEHOLDER_TOKENS, createChannelMessageTemplateSchema, updateChannelMessageTemplateSchema, type ChannelMessageTemplate } from "@jmssaas/shared";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth-context";
import { useIsOnline } from "../../lib/connectivity";
import { useRefetchOnFocus, useSupabaseFetch } from "../../lib/use-supabase-fetch";
import { getErrorMessage } from "../../lib/errors";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";
import { ThemedRequiresConnectionNotice } from "../../components/theme/ThemedRequiresConnectionNotice";
import { ThemedModal } from "../../components/theme/ThemedModal";
import { ThemedFormField } from "../../components/theme/ThemedFormField";
import { ThemedButton } from "../../components/theme/ThemedButton";

// Reachable from SendSmsModal's "Manage templates" link (both the Quote
// "Send via SMS" button and Channels' "New Message" compose use that same
// modal) - plain admin-only CRUD over channel_message_templates. Everyone
// on the tenant can read the list (RLS: tenant read), same as the picker
// itself; only an admin sees the create/edit/delete affordances (RLS:
// admin writes - this screen mirrors that in the UI rather than letting a
// non-admin tap something that fails server-side).
export default function ChannelMessageTemplatesScreen() {
  const router = useRouter();
  const { profile } = useAuth();
  const isOnline = useIsOnline();
  const isAdmin = profile?.role === "admin";
  const styles = useThemedStyles(createStyles);

  const { data: templates, loading, error, refetch } = useSupabaseFetch<ChannelMessageTemplate[]>(async () => {
    if (!isOnline) return [];
    const { data, error: fetchError } = await supabase.from("channel_message_templates").select("*").order("name");
    if (fetchError) throw fetchError;
    return data as ChannelMessageTemplate[];
  }, [isOnline]);
  useRefetchOnFocus(refetch);

  const [editorVisible, setEditorVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [bodySelection, setBodySelection] = useState({ start: 0, end: 0 });
  const [isQuoteDefault, setIsQuoteDefault] = useState(false);
  const [isInvoiceDefault, setIsInvoiceDefault] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openNew = () => {
    setEditingId(null);
    setName("");
    setBody("");
    setBodySelection({ start: 0, end: 0 });
    setIsQuoteDefault(false);
    setIsInvoiceDefault(false);
    setFormError(null);
    setEditorVisible(true);
  };

  const openEdit = (template: ChannelMessageTemplate) => {
    setEditingId(template.id);
    setName(template.name);
    setBody(template.body);
    setBodySelection({ start: template.body.length, end: template.body.length });
    setIsQuoteDefault(template.is_quote_default);
    setIsInvoiceDefault(template.is_invoice_default);
    setFormError(null);
    setEditorVisible(true);
  };

  const insertToken = (token: string) => {
    const insert = `{${token}}`;
    const start = bodySelection.start;
    const end = bodySelection.end;
    const next = body.slice(0, start) + insert + body.slice(end);
    setBody(next);
    const cursor = start + insert.length;
    setBodySelection({ start: cursor, end: cursor });
  };

  // At most one is_quote_default row per tenant (enforced server-side by a
  // partial unique index too) - clear whichever other row currently holds
  // it in its own statement before setting/creating this one, since a
  // plain insert/update racing the unique index would just fail outright.
  const clearOtherQuoteDefaults = async (excludeId?: string) => {
    let query = supabase.from("channel_message_templates").update({ is_quote_default: false }).eq("tenant_id", profile?.tenant_id).eq("is_quote_default", true);
    if (excludeId) query = query.neq("id", excludeId);
    const { error } = await query;
    if (error) throw error;
  };

  // Same idea as clearOtherQuoteDefaults - its own partial unique index.
  const clearOtherInvoiceDefaults = async (excludeId?: string) => {
    let query = supabase
      .from("channel_message_templates")
      .update({ is_invoice_default: false })
      .eq("tenant_id", profile?.tenant_id)
      .eq("is_invoice_default", true);
    if (excludeId) query = query.neq("id", excludeId);
    const { error } = await query;
    if (error) throw error;
  };

  const handleSave = async () => {
    setSaving(true);
    setFormError(null);
    try {
      if (editingId) {
        const result = updateChannelMessageTemplateSchema.safeParse({ name, body });
        if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid template");
        if (isQuoteDefault) await clearOtherQuoteDefaults(editingId);
        if (isInvoiceDefault) await clearOtherInvoiceDefaults(editingId);
        const { error: updateError } = await supabase
          .from("channel_message_templates")
          .update({ ...result.data, is_quote_default: isQuoteDefault, is_invoice_default: isInvoiceDefault })
          .eq("id", editingId);
        if (updateError) throw updateError;
      } else {
        const result = createChannelMessageTemplateSchema.safeParse({ name, body });
        if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Invalid template");
        if (isQuoteDefault) await clearOtherQuoteDefaults();
        if (isInvoiceDefault) await clearOtherInvoiceDefaults();
        const { error: insertError } = await supabase.from("channel_message_templates").insert({
          ...result.data,
          is_quote_default: isQuoteDefault,
          is_invoice_default: isInvoiceDefault,
          tenant_id: profile?.tenant_id,
          created_by: profile?.id,
        });
        if (insertError) throw insertError;
      }
      setEditorVisible(false);
      refetch();
    } catch (e) {
      setFormError(getErrorMessage(e, "Failed to save template"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!editingId) return;
    Alert.alert("Delete template", `Delete "${name}"? This can't be undone.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const { error: deleteError } = await supabase.from("channel_message_templates").delete().eq("id", editingId);
          if (deleteError) {
            setFormError(getErrorMessage(deleteError, "Failed to delete template"));
            return;
          }
          setEditorVisible(false);
          refetch();
        },
      },
    ]);
  };

  const header = (
    <View style={styles.header}>
      <BackButton onPress={() => router.back()} />
      <View style={styles.headerRow}>
        <Text style={styles.headerTitle}>SMS Templates</Text>
        {isAdmin ? (
          <Pressable style={styles.newButton} onPress={openNew}>
            <Text style={styles.newButtonText}>+ New</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  if (!isOnline) {
    return (
      <>
        <StatusBar style="light" />
        <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
          {header}
          <ThemedRequiresConnectionNotice label="Templates" />
        </SafeAreaView>
      </>
    );
  }

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        {header}
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {loading ? <Text style={styles.empty}>Loading...</Text> : null}
          {!loading && (templates ?? []).length === 0 ? (
            <Text style={styles.empty}>No templates yet{isAdmin ? " - tap + New to add one." : "."}</Text>
          ) : null}
          {(templates ?? []).map((t) => (
            <Pressable key={t.id} style={styles.row} disabled={!isAdmin} onPress={() => openEdit(t)}>
              <View style={styles.rowTitleRow}>
                <Text style={styles.rowTitle}>{t.name}</Text>
                {t.is_quote_default ? <Text style={styles.defaultBadge}>★ Quote default</Text> : null}
                {t.is_invoice_default ? <Text style={styles.defaultBadge}>★ Invoice default</Text> : null}
              </View>
              <Text style={styles.rowBody} numberOfLines={2}>
                {t.body}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </SafeAreaView>

      <ThemedModal visible={editorVisible} onClose={() => setEditorVisible(false)}>
        <Text style={styles.modalTitle}>{editingId ? "Edit template" : "New template"}</Text>
        <ThemedFormField label="Name" placeholder="e.g. Quote follow-up" value={name} onChangeText={setName} />

        <Text style={styles.fieldLabel}>Insert tag</Text>
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} style={styles.tokenScroll}>
          {GENERIC_MESSAGE_PLACEHOLDER_TOKENS.map((token) => (
            <Pressable key={token} style={styles.tokenChip} onPress={() => insertToken(token)}>
              <Text style={styles.tokenChipText}>{`{${token}}`}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <ThemedFormField
          label="Message"
          placeholder="Hi {client_first_name}, ..."
          value={body}
          onChangeText={setBody}
          selection={bodySelection}
          onSelectionChange={(e) => setBodySelection(e.nativeEvent.selection)}
          multiline
          style={styles.multiline}
        />

        <View style={styles.defaultRow}>
          <Text style={styles.fieldLabel}>Default for "Send Quote via SMS"</Text>
          <Switch value={isQuoteDefault} onValueChange={setIsQuoteDefault} />
        </View>
        <View style={styles.defaultRow}>
          <Text style={styles.fieldLabel}>Default for "Send Invoice via SMS"</Text>
          <Switch value={isInvoiceDefault} onValueChange={setIsInvoiceDefault} />
        </View>

        {formError ? <Text style={styles.error}>{formError}</Text> : null}
        <View style={styles.modalActions}>
          {editingId ? (
            <Pressable onPress={handleDelete}>
              <Text style={styles.deleteLink}>Delete</Text>
            </Pressable>
          ) : (
            <View />
          )}
          <View style={styles.modalActionsRight}>
            <Pressable onPress={() => setEditorVisible(false)}>
              <Text style={styles.link}>Cancel</Text>
            </Pressable>
            <ThemedButton label={saving ? "Saving..." : "Save"} onPress={handleSave} disabled={saving} />
          </View>
        </View>
      </ThemedModal>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    container: { flex: 1, backgroundColor: tokens.background },
    header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, gap: 6 },
    headerRow: { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const },
    headerTitle: { fontSize: font.title + 4, fontWeight: "800" as const, color: tokens.textPrimary, letterSpacing: 0.2, ...mono },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    newButton: { minHeight: 44, justifyContent: "center" as const, borderWidth: 1, borderColor: tokens.accent, borderRadius: 14, paddingVertical: 6, paddingHorizontal: 10 },
    newButtonText: { color: tokens.accent, fontWeight: "700" as const, fontSize: font.label,  ...mono },
    row: { borderWidth: 1, borderColor: tokens.border, backgroundColor: tokens.surface, borderRadius: 18, padding: 12, marginBottom: 10, gap: 4 },
    rowTitleRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
    rowTitle: { fontSize: font.body - 1, fontWeight: "700" as const, color: tokens.textPrimary, ...mono },
    defaultBadge: { fontSize: font.label, fontWeight: "700" as const, color: tokens.accent, ...mono },
    rowBody: { fontSize: font.label, color: tokens.textMuted, ...mono },
    fieldLabel: {
      color: tokens.textMuted,
      fontSize: font.label,
      letterSpacing: 0.2,

      marginTop: 12,
      marginBottom: 6,
      ...mono,
    },
    tokenScroll: { flexGrow: 0, marginBottom: 6 },
    tokenChip: { minHeight: 44, justifyContent: "center" as const, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.accent, borderRadius: 14, paddingVertical: 5, paddingHorizontal: 8, marginRight: 6 },
    tokenChipText: { fontSize: font.label, fontWeight: "700" as const, color: tokens.accent, ...mono },
    defaultRow: { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, marginTop: 12 },
    empty: { textAlign: "center" as const, color: tokens.textMuted, padding: 24, ...mono },
    error: { color: tokens.danger, marginBottom: 8, ...mono },
    modalTitle: {
      fontSize: font.title,
      fontWeight: "700" as const,
      color: tokens.accent,
      letterSpacing: 0.4,

      ...mono,
    },
    multiline: { minHeight: 100, textAlignVertical: "top" as const },
    modalActions: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, marginTop: 8 },
    modalActionsRight: { flexDirection: "row" as const, alignItems: "center" as const, gap: 20 },
    deleteLink: { color: tokens.danger, fontWeight: "600" as const, ...mono },
  };
}
