import { DirectorySearch, matchesDirectory } from "../../../components/DirectorySearch";
import {useNewForm} from "../../../components/QuickActions";
import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePowerSync, useQuery } from "@powersync/react";
import { v4 as uuidv4 } from "uuid";
import { createClientSchema, joinClientName, type Client } from "@jmssaas/shared";
import { useAuth } from "../../../lib/auth-context";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";
import { ThemedModal } from "../../../components/theme/ThemedModal";
import { ThemedFormField } from "../../../components/theme/ThemedFormField";
import { ThemedButton } from "../../../components/theme/ThemedButton";

export default function ClientsScreen() {
  const router = useRouter();
  const powersync = usePowerSync();
  const { profile } = useAuth();
  const { data: clients } = useQuery<Client>("SELECT * FROM clients ORDER BY name");
  const styles = useThemedStyles(createStyles);

  const [modalVisible, setModalVisible] = useState(false);
  useNewForm(setModalVisible);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [suburb, setSuburb] = useState("");
  const [state, setState] = useState("");
  const [postcode, setPostcode] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const resetForm = () => {
    setFirstName("");
    setLastName("");
    setPhone("");
    setEmail("");
    setAddressLine1("");
    setAddressLine2("");
    setSuburb("");
    setState("");
    setPostcode("");
    setFormError(null);
  };

  const closeModal = () => {
    setModalVisible(false);
    resetForm();
  };

  const handleCreate = async () => {
    const result = createClientSchema.safeParse({
      first_name: firstName,
      last_name: lastName,
      phone,
      email,
      address_line1: addressLine1,
      address_line2: addressLine2,
      suburb,
      state,
      postcode,
    });
    if (!result.success) {
      setFormError(result.error.issues[0]?.message ?? "Invalid client");
      return;
    }
    if (!profile) return;

    const now = new Date().toISOString();
    await powersync.execute(
      `INSERT INTO clients
         (id, tenant_id, first_name, last_name, name, phone, email, address_line1, address_line2, suburb, state, postcode, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uuidv4(),
        profile.tenant_id,
        result.data.first_name,
        result.data.last_name || null,
        joinClientName(result.data.first_name, result.data.last_name),
        result.data.phone || null,
        result.data.email || null,
        result.data.address_line1 || null,
        result.data.address_line2 || null,
        result.data.suburb || null,
        result.data.state || null,
        result.data.postcode || null,
        profile.id,
        now,
        now,
      ]
    );

    resetForm();
    setModalVisible(false);
  };

  const [searchText,setSearchText]=useState("");
  const needle = searchText.trim();
  const digits = /^[+()\d\s-]+$/.test(needle) ? needle.replace(/\D/g, "") : "";
  const visibleRows = needle ? clients.filter(item =>
    matchesDirectory(needle, item.name, item.phone, item.email, item.suburb, item.company_name, item.address_line1, item.postcode)
    || (!!digits && item.phone?.replace(/\D/g, "").includes(digits))
  ) : clients;

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8}>
            <Text style={styles.link}>‹ Back</Text>
          </Pressable>
          <Text style={styles.title}>Clients</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Add client" style={styles.addButton} onPress={() => setModalVisible(true)} hitSlop={8}>
            <Text style={styles.addButtonText}>+</Text>
          </Pressable>
        </View>
        <Text style={styles.subtitle}>{needle ? visibleRows.length + " of " : ""}{clients.length} client{clients.length === 1 ? "" : "s"}</Text>

        <View style={{ marginHorizontal: 16 }}>
          <DirectorySearch label="Search clients" value={searchText} set={setSearchText} />
        </View>
        <FlatList keyboardShouldPersistTaps="handled"
          style={styles.list}
          data={visibleRows}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" style={styles.row} onPress={() => router.push(`/sales/clients/${item.id}`)}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{item.client_type === "company" && item.company_name || item.name}</Text>
                {item.client_type === "company" && item.company_name && item.company_name !== item.name ? (
                  <Text style={styles.rowSubtitle}>{item.name}</Text>
                ) : null}
                {item.phone || item.email || item.suburb ? (
                  <Text style={styles.rowSubtitle}>{[item.phone || item.email, item.suburb].filter(Boolean).join(" · ")}</Text>
                ) : null}
                {item.marketing_opt_out ? <Text style={styles.optedOutBadge}>Opted out</Text> : null}
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          )}
          ListEmptyComponent={<Text style={styles.empty}>{needle?"No matching clients.":"No clients yet. Tap + to add your first client."}</Text>}
          contentContainerStyle={visibleRows.length === 0 ? styles.emptyContainer : styles.listContent}
        />
      </SafeAreaView>

      <ThemedModal visible={modalVisible} onClose={closeModal}>
        <Text style={styles.modalTitle}>New Client</Text>
        <ThemedFormField label="First name" placeholder="First name" value={firstName} onChangeText={setFirstName} />
        <ThemedFormField label="Last name (optional)" placeholder="Last name" value={lastName} onChangeText={setLastName} />
        <ThemedFormField label="Phone" placeholder="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <ThemedFormField
          label="Email"
          placeholder="client@example.com"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <ThemedFormField label="Address line 1" placeholder="Street address" value={addressLine1} onChangeText={setAddressLine1} />
        <ThemedFormField label="Address line 2 (optional)" placeholder="Unit, floor, etc." value={addressLine2} onChangeText={setAddressLine2} />
        <View style={styles.addressRow}>
          <View style={styles.addressRowItem}>
            <ThemedFormField label="Suburb" placeholder="Suburb" value={suburb} onChangeText={setSuburb} />
          </View>
          <View style={styles.addressRowItemSmall}>
            <ThemedFormField label="State" placeholder="e.g. NSW" value={state} onChangeText={setState} autoCapitalize="characters" />
          </View>
          <View style={styles.addressRowItemSmall}>
            <ThemedFormField label="Postcode" placeholder="e.g. 2000" value={postcode} onChangeText={setPostcode} keyboardType="number-pad" />
          </View>
        </View>
        {formError ? <Text style={styles.error}>{formError}</Text> : null}
        <View style={styles.modalActions}>
          <Pressable accessibilityRole="button" onPress={closeModal}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
          <ThemedButton label="Save" onPress={handleCreate} />
        </View>
      </ThemedModal>
    </>
  );
}

function createStyles({ tokens, font, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return {
    chevron: { color: tokens.accent, fontSize: 22 },
    container: { flex: 1, backgroundColor: tokens.background },
    header: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      justifyContent: "space-between" as const,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 4,
      gap: 6,
    },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    title: { fontSize: font.title + 7, fontWeight: "800" as const, color: tokens.textPrimary, letterSpacing: 0.2, flex: 1, ...mono },
    addButton: {
      width: 44,
      height: 44,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: tokens.accent,
      alignItems: "center" as const,
      justifyContent: "center" as const,
      backgroundColor: tokens.accentGlow,
    },
    addButtonText: { color: tokens.accent, fontSize: 22, fontWeight: "700" as const, marginTop: -2, ...mono },
    subtitle: { color: tokens.textMuted, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8, fontSize: font.label, ...mono },
    list: { flex: 1 },
    listContent: { paddingBottom: 24 },
    row: { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, marginHorizontal: 12, marginVertical: 5, borderRadius: 20, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,  paddingHorizontal: 16, paddingVertical: 14,  borderBottomColor: tokens.border },
    rowTitle: { fontSize: font.body + 1, fontWeight: "700" as const, color: tokens.textPrimary, ...mono },
    rowSubtitle: { color: tokens.textMuted, marginTop: 2, fontSize: font.label, ...mono },
    optedOutBadge: {
      marginTop: 4,
      alignSelf: "flex-start" as const,
      color: tokens.danger,
      borderWidth: 1,
      borderColor: tokens.danger,
      borderRadius: 15,
      paddingHorizontal: 6,
      paddingVertical: 2,
      fontSize: font.label - 1,
      fontWeight: "700" as const,
      textTransform: "uppercase" as const,
      ...mono,
    },
    empty: { textAlign: "center" as const, color: tokens.textMuted, ...mono },
    emptyContainer: { flex: 1, justifyContent: "center" as const, padding: 24 },
    modalTitle: {
      fontSize: font.title,
      fontWeight: "700" as const,
      color: tokens.accent,
      marginBottom: 4,
      letterSpacing: 1.5,
      textTransform: "uppercase" as const,
      ...mono,
    },
    addressRow: { flexDirection: "row" as const, gap: 8 },
    addressRowItem: { flex: 2 },
    addressRowItemSmall: { flex: 1 },
    modalActions: { flexDirection: "row" as const, justifyContent: "flex-end" as const, alignItems: "center" as const, gap: 20, marginTop: 8 },
    error: { color: tokens.danger, ...mono },
  };
}
