import { useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@powersync/react";
import { decode as decodeBase64 } from "base64-arraybuffer";
import { complianceDocTypeLabel, complianceStatus, complianceStatusText, complianceToday, type ComplianceDocument } from "@jmssaas/shared";
import { useAuth } from "../../lib/auth-context";
import { useTheme } from "../../lib/theme-context";
import { addComplianceFile, powersync } from "../../lib/powersync";
import { useThemedStyles, type StyleTheme } from "../../lib/use-themed-styles";
import { Panel } from "../../components/theme/Panel";
import { ThemedButton } from "../../components/theme/ThemedButton";
import { ThemedPhotoAttachments } from "../../components/theme/ThemedPhotoAttachments";

// One compliance document on the phone: its details and the certificate
// itself (photos open full screen to show on site; PDFs open in the
// phone's viewer). The owner of a ticket, and admins, can add photos,
// edit and renew it.

function fmtDate(iso: string | null) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export default function ComplianceDocumentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const styles = useThemedStyles(createStyles);
  const { tokens } = useTheme();
  const today = complianceToday();
  const [uploading, setUploading] = useState(false);

  const { data: rows } = useQuery<ComplianceDocument>("SELECT * FROM compliance_documents WHERE id = ?", [id]);
  const doc = rows[0];
  const { data: files } = useQuery<{ id: string; file_name: string | null; mime_type: string | null; local_uri: string | null; upload_state: number | null }>(
    `SELECT f.id, f.file_name, f.mime_type, a.local_uri, a.state AS upload_state
       FROM compliance_files f LEFT JOIN attachments a ON a.id = f.id
      WHERE f.document_id = ? ORDER BY f.created_at`,
    [id]
  );
  const { data: owner } = useQuery<{ full_name: string }>("SELECT full_name FROM profiles WHERE id = ?", [doc?.profile_id ?? ""]);

  if (!doc) {
    return (
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <Text style={styles.link}>‹ Back</Text>
          </Pressable>
        </View>
        <Text style={[styles.muted, { padding: 16 }]}>This document isn't on this phone.</Text>
      </SafeAreaView>
    );
  }

  const isAdmin = profile?.role === "admin";
  const canEdit = isAdmin || (doc.category === "staff" && doc.profile_id === profile?.id);
  const { status } = complianceStatus(doc.expiry_date, today);
  const colour = status === "expired" ? tokens.danger : status === "current" ? tokens.accent : status === "no_expiry" ? tokens.textMuted : tokens.warning;
  const details: [string, string | null][] = [
    ["Type", complianceDocTypeLabel(doc.category, doc.doc_type)],
    [doc.category === "staff" ? "Whose" : doc.category === "vehicle" ? "Vehicle" : doc.category === "equipment" ? "Equipment" : "", doc.category === "staff" ? owner[0]?.full_name ?? null : doc.subject],
    ["Number", doc.reference_number],
    ["Issued by", doc.issuer],
    ["Cover", doc.cover_amount],
    ["Issued", fmtDate(doc.issue_date)],
    ["Expires", doc.expiry_date ? fmtDate(doc.expiry_date) : "Doesn't expire"],
    ["Notes", doc.notes],
  ];

  const upload = async (photo: { base64: string; mimeType: string; fileExtension: string }) => {
    if (!profile) return;
    setUploading(true);
    try {
      await addComplianceFile({
        tenantId: profile.tenant_id,
        documentId: doc.id,
        category: doc.category,
        profileId: doc.profile_id,
        uploadedBy: profile.id,
        data: decodeBase64(photo.base64),
        mediaType: photo.mimeType,
        fileExtension: photo.fileExtension,
      });
    } finally {
      setUploading(false);
    }
  };

  const archive = () =>
    Alert.alert("Archive this document?", "It stops alerting and comes off the lists. It's kept on the desktop under Show renewed and archived.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Archive",
        style: "destructive",
        onPress: async () => {
          await powersync.execute("UPDATE compliance_documents SET archived_at = ?, updated_at = ? WHERE id = ?", [new Date().toISOString(), new Date().toISOString(), doc.id]);
          router.back();
        },
      },
    ]);

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <Text style={styles.link}>‹ Back</Text>
          </Pressable>
          <Text style={styles.title}>{doc.title}</Text>
          <Text style={[styles.status, { color: colour }]}>{complianceStatusText(doc.expiry_date, today)}</Text>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
          <Panel title="Certificate">
            <ThemedPhotoAttachments photos={files} uploading={uploading} onUpload={upload} readOnly={!canEdit} />
            {!files.length && !canEdit ? <Text style={styles.muted}>No copy on file yet.</Text> : null}
          </Panel>
          <Panel title="Details">
            {details
              .filter(([label, value]) => label && value)
              .map(([label, value]) => (
                <View key={label} style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{label}</Text>
                  <Text style={styles.detailValue}>{value}</Text>
                </View>
              ))}
          </Panel>
          {canEdit ? (
            <View style={{ paddingHorizontal: 16, gap: 10 }}>
              <ThemedButton label="Renew (new dates and certificate)" onPress={() => router.push({ pathname: "/compliance/edit", params: { renew: doc.id } })} />
              <ThemedButton label="Edit details" variant="secondary" onPress={() => router.push({ pathname: "/compliance/edit", params: { id: doc.id } })} />
              {isAdmin ? <ThemedButton label="Archive" variant="danger" onPress={archive} /> : null}
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    container: { flex: 1, backgroundColor: tokens.background },
    header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 6 },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    title: { fontSize: font.title + 2, fontWeight: "700" as const, color: tokens.textPrimary, ...mono },
    status: { fontSize: font.body, fontWeight: "700" as const, ...mono },
    muted: { color: tokens.textMuted, fontSize: font.label, ...mono },
    detailRow: { flexDirection: "row" as const, paddingVertical: 6, gap: 12, borderBottomWidth: 1, borderBottomColor: tokens.border },
    detailLabel: { width: 90, color: tokens.textMuted, fontSize: font.label, textTransform: "uppercase" as const, ...mono },
    detailValue: { flex: 1, color: tokens.textPrimary, fontSize: font.body, ...mono },
  };
}
