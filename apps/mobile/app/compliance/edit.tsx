import { PickerField } from "../../components/theme/TouchControls";
import { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@powersync/react";
import { v4 as uuidv4 } from "uuid";
import { COMPLIANCE_DOC_TYPES, type ComplianceDocument } from "@jmssaas/shared";
import { useAuth } from "../../lib/auth-context";
import { powersync } from "../../lib/powersync";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";
import { ThemedButton } from "../../components/theme/ThemedButton";
import { ThemedFormField } from "../../components/theme/ThemedFormField";
import { ThemedDateField } from "../../components/theme/ThemedDateField";
import { ThemedPickerModal } from "../../components/theme/ThemedPickerModal";

// Add my ticket (no params), edit a document (?id=) or renew one
// (?renew=): renewing saves a new document with the new dates and archives
// the old one, then opens the new one to add the certificate photo. Saved
// on the phone first, so it works without signal.

function toIso(d: Date | null): string | null {
  if (!d) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fromIso(s: string | null | undefined): Date | null {
  if (!s) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

export default function ComplianceEditScreen() {
  const params = useLocalSearchParams<{ id?: string; renew?: string }>();
  const sourceId = params.id ?? params.renew ?? "";
  const isRenew = !!params.renew;
  const isEdit = !!params.id;
  const router = useRouter();
  const { profile } = useAuth();
  const styles = useThemedStyles(createStyles);

  const { data: rows } = useQuery<ComplianceDocument>("SELECT * FROM compliance_documents WHERE id = ?", [sourceId]);
  const source = rows[0];
  const category = source?.category ?? "staff";
  const types = COMPLIANCE_DOC_TYPES[category];

  const [docType, setDocType] = useState(types[0]!.key);
  const [title, setTitle] = useState("");
  const [reference, setReference] = useState("");
  const [issuer, setIssuer] = useState("");
  const [issueDate, setIssueDate] = useState<Date | null>(null);
  const [expiryDate, setExpiryDate] = useState<Date | null>(null);
  const [notes, setNotes] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!source || loaded) return;
    setDocType(source.doc_type);
    setTitle(source.title);
    setReference(source.reference_number ?? "");
    setIssuer(source.issuer ?? "");
    setNotes(source.notes ?? "");
    if (!isRenew) {
      setIssueDate(fromIso(source.issue_date));
      setExpiryDate(fromIso(source.expiry_date));
    }
    setLoaded(true);
  }, [source, loaded, isRenew]);

  const typeLabel = types.find((t) => t.key === docType)?.label ?? "Other";

  const save = async () => {
    if (!profile) return;
    const finalTitle = title.trim() || (docType === "other" ? "" : typeLabel.replace(/ \(.*\)$/, ""));
    if (!finalTitle) return Alert.alert("Give it a name", "e.g. Roof plumbing licence");
    if (isRenew && !expiryDate) return Alert.alert("New expiry date", "Enter the date the renewed one expires.");
    const issue = toIso(issueDate);
    const expiry = toIso(expiryDate);
    if (issue && expiry && expiry < issue) return Alert.alert("Check the dates", "The expiry date is before the issue date.");
    setSaving(true);
    const now = new Date().toISOString();
    try {
      if (isEdit && source) {
        await powersync.execute(
          `UPDATE compliance_documents SET doc_type = ?, title = ?, reference_number = ?, issuer = ?, issue_date = ?, expiry_date = ?, notes = ?, updated_at = ? WHERE id = ?`,
          [docType, finalTitle, reference.trim() || null, issuer.trim() || null, issue, expiry, notes.trim() || null, now, source.id]
        );
        router.back();
        return;
      }
      const id = uuidv4();
      await powersync.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO compliance_documents
             (id, tenant_id, category, profile_id, subject, doc_type, title, reference_number, issuer, cover_amount, issue_date, expiry_date, notes, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            profile.tenant_id,
            category,
            source ? source.profile_id : profile.id,
            source?.subject ?? null,
            docType,
            finalTitle,
            reference.trim() || null,
            issuer.trim() || null,
            source?.cover_amount ?? null,
            issue,
            expiry,
            notes.trim() || null,
            profile.id,
            now,
            now,
          ]
        );
        if (isRenew && source) {
          await tx.execute("UPDATE compliance_documents SET archived_at = ?, replaced_by = ?, updated_at = ? WHERE id = ?", [now, id, now, source.id]);
        }
      });
      // On to the new one, to add the certificate photo.
      router.replace(`/compliance/${id}`);
    } catch (e) {
      Alert.alert("Couldn't save it", e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <Text style={styles.link}>‹ Cancel</Text>
          </Pressable>
          <Text style={styles.title}>{isRenew ? `Renew ${source?.title ?? ""}` : isEdit ? "Edit" : "Add my ticket"}</Text>
          {isRenew ? <Text style={styles.muted}>Enter the new dates. Next you can add a photo of the new card or certificate.</Text> : null}
        </View>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>What it is</Text>
            <PickerField onPress={() => setPickerOpen(true)} style={styles.picker}>
              <Text style={styles.pickerText}>{typeLabel}</Text>
              <Text style={styles.muted}></Text>
            </PickerField>
            <ThemedFormField label="Name" value={title} onChangeText={setTitle} placeholder={docType === "other" ? "e.g. Roof plumbing endorsement" : typeLabel.replace(/ \(.*\)$/, "")} />
            <ThemedFormField label="Number" value={reference} onChangeText={setReference} placeholder="Licence or card number" />
            <ThemedFormField label="Issued by" value={issuer} onChangeText={setIssuer} placeholder="e.g. NSW Fair Trading, SafeWork NSW" />
            <ThemedDateField label="Issued" value={issueDate} onChange={setIssueDate} />
            <ThemedDateField label="Expires" value={expiryDate} onChange={setExpiryDate} placeholder="Doesn't expire" />
            {expiryDate ? (
              <Pressable onPress={() => setExpiryDate(null)} hitSlop={8} style={{ marginTop: -6, marginBottom: 12 }}>
                <Text style={styles.link}>It doesn't expire</Text>
              </Pressable>
            ) : null}
            <ThemedFormField label="Notes" value={notes} onChangeText={setNotes} multiline style={{ minHeight: 60, textAlignVertical: "top" }} />
            <ThemedButton label={saving ? "Saving..." : isRenew ? "Save renewal" : isEdit ? "Save" : "Save and add a photo"} onPress={() => void save()} disabled={saving || (!!sourceId && !source)} />
          </ScrollView>
        </KeyboardAvoidingView>
        <ThemedPickerModal
          visible={pickerOpen}
          title="What it is"
          items={types}
          getLabel={(t) => t.label}
          getKey={(t) => t.key}
          onSelect={(t) => {
            setDocType(t.key);
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      </SafeAreaView>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    container: { flex: 1, backgroundColor: tokens.background },
    header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, gap: 6 },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    title: { fontSize: font.title + 2, fontWeight: "800" as const, color: tokens.textPrimary, ...mono },
    muted: { color: tokens.textMuted, fontSize: font.label, ...mono },
    content: { padding: 16, paddingBottom: 48 },
    label: { color: tokens.textMuted, fontSize: font.label,  letterSpacing: 0.2, marginBottom: 6, ...mono },
    picker: {
      flexDirection: "row" as const,
      justifyContent: "space-between" as const,
      alignItems: "center" as const,
      borderWidth: 1,
      borderColor: tokens.border,
      borderRadius: 14,
      padding: 10,
      marginBottom: 16,
      backgroundColor: tokens.background,
    },
    pickerText: { color: tokens.textPrimary, fontSize: font.body, flex: 1, ...mono },
  };
}
