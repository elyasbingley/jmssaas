import { DirectorySearch, matchesDirectory } from "../../../components/DirectorySearch";
import { useState } from "react";
import { FlatList, Pressable, Switch, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePowerSync, useQuery } from "@powersync/react";
import { v4 as uuidv4 } from "uuid";
import {
  createClientContactSchema,
  createClientSchema,
  createClientSiteSchema,
  createJobCardSchema,
  joinClientName,
  type Client,
  type ClientContact,
  type ClientSite,
  type ClientTag,
  type ClientType,
  type JobCard,
  type JobLifecycleStage,
} from "@jmssaas/shared";
import { useAuth } from "../../../lib/auth-context";
import { supabase } from "../../../lib/supabase";
import { useSupabaseFetch } from "../../../lib/use-supabase-fetch";
import { getErrorMessage } from "../../../lib/errors";
import { formatClientAddress } from "../../../lib/format";
import { useThemedStyles, type StyleTheme } from "../../../lib/use-themed-styles";
import { ThemedModal } from "../../../components/theme/ThemedModal";
import { ThemedFormField } from "../../../components/theme/ThemedFormField";
import { ThemedButton } from "../../../components/theme/ThemedButton";
import { ThemedCommunicationLog } from "../../../components/theme/ThemedCommunicationLog";
import { ThemedPickerModal } from "../../../components/theme/ThemedPickerModal";
import { MembershipStatusCard } from "../../../components/MembershipStatusCard";
import { EMPTY_LEAD_SOURCE, LeadSourceFields, leadSourceColumns, type LeadSourceValue } from "../../../components/LeadSourceFields";

interface ClientTagAssignmentRow {
  id: string;
  tag_id: string;
  client_tags: ClientTag;
}

async function fetchAllTags(): Promise<ClientTag[]> {
  const { data, error } = await supabase.from("client_tags").select("*").order("name");
  if (error) throw error;
  return data as ClientTag[];
}

async function fetchClientTagAssignments(clientId: string): Promise<ClientTagAssignmentRow[]> {
  const { data, error } = await supabase.from("client_tag_assignments").select("id, tag_id, client_tags(*)").eq("client_id", clientId);
  if (error) throw error;
  return data as unknown as ClientTagAssignmentRow[];
}

export default function ClientDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [jobSearch, setJobSearch] = useState("");
  const router = useRouter();
  const powersync = usePowerSync();
  const { profile } = useAuth();
  const styles = useThemedStyles(createStyles);

  const { data: clientRows } = useQuery<Client>("SELECT * FROM clients WHERE id = ?", [id]);
  const client = clientRows[0];
  const { data: jobCards } = useQuery<JobCard>(
    "SELECT * FROM job_cards WHERE client_id = ? ORDER BY created_at DESC",
    [id]
  );
  const { data: stages } = useQuery<JobLifecycleStage>("SELECT * FROM job_lifecycle_stages ORDER BY position");
  const stageById = new Map(stages.map((s) => [s.id, s]));

  const { data: contacts } = useQuery<ClientContact>(
    "SELECT * FROM client_contacts WHERE client_id = ? ORDER BY is_primary DESC, name",
    [id]
  );
  const { data: sites } = useQuery<ClientSite>(
    "SELECT * FROM client_sites WHERE client_id = ? ORDER BY is_primary DESC, label",
    [id]
  );

  // --- Tags (plain Supabase, not PowerSync - see the client_tags
  // migration's own comment on why this list stays online-only) ---
  const { data: allTags } = useSupabaseFetch<ClientTag[]>(fetchAllTags, []);
  const { data: tagAssignments, refetch: refetchTagAssignments } = useSupabaseFetch<ClientTagAssignmentRow[]>(
    () => fetchClientTagAssignments(id!),
    [id]
  );
  const [tagPickerVisible, setTagPickerVisible] = useState(false);
  const assignedTagIds = new Set((tagAssignments ?? []).map((a) => a.tag_id));
  const unassignedTags = (allTags ?? []).filter((t) => !assignedTagIds.has(t.id));

  const assignTag = async (tagId: string) => {
    if (!profile || !id) return;
    const { error } = await supabase.from("client_tag_assignments").insert({ tenant_id: profile.tenant_id, client_id: id, tag_id: tagId });
    if (!error) {
      refetchTagAssignments();
      setTagPickerVisible(false);
    }
  };

  const removeTag = async (assignmentId: string) => {
    const { error } = await supabase.from("client_tag_assignments").delete().eq("id", assignmentId);
    if (!error) refetchTagAssignments();
  };

  // --- Marketing opt-out (Spam Act 2003) - read-only here, admin-only
  // edit happens on desktop's Client Detail page (see that page's own
  // comment on why this stays its own protected flag, not a tag) ---

  const [modalVisible, setModalVisible] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [source, setSource] = useState<LeadSourceValue>(EMPTY_LEAD_SOURCE);
  const [formError, setFormError] = useState<string | null>(null);

  const handleCreate = async () => {
    const result = createJobCardSchema.safeParse({ client_id: id, title, description, ...leadSourceColumns(source) });
    if (!result.success) {
      setFormError(result.error.issues[0]?.message ?? "Invalid job");
      return;
    }
    if (!profile) return;

    const jobId = uuidv4();
    const now = new Date().toISOString();
    try {
      await powersync.execute(
        `INSERT INTO job_cards (id, tenant_id, client_id, title, description, lead_source_id, referral_partner_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [jobId, profile.tenant_id, id, result.data.title, result.data.description || null, result.data.lead_source_id ?? null, result.data.referral_partner_id ?? null, profile.id, now, now]
      );
    } catch (e) {
      setFormError(getErrorMessage(e, "Failed to create job"));
      return;
    }

    setTitle("");
    setDescription("");
    setSource(EMPTY_LEAD_SOURCE);
    setFormError(null);
    setModalVisible(false);
    router.push(`/jobs/${jobId}`);
  };

  // --- Edit client ---
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editClientType, setEditClientType] = useState<ClientType>("individual");
  const [editCompanyName, setEditCompanyName] = useState("");
  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editAddressLine1, setEditAddressLine1] = useState("");
  const [editAddressLine2, setEditAddressLine2] = useState("");
  const [editSuburb, setEditSuburb] = useState("");
  const [editState, setEditState] = useState("");
  const [editPostcode, setEditPostcode] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const openEditModal = () => {
    if (!client) return;
    setEditClientType(client.client_type ?? "individual");
    setEditCompanyName(client.company_name ?? "");
    setEditFirstName(client.first_name ?? client.name);
    setEditLastName(client.last_name ?? "");
    setEditPhone(client.phone ?? "");
    setEditEmail(client.email ?? "");
    setEditAddressLine1(client.address_line1 ?? "");
    setEditAddressLine2(client.address_line2 ?? "");
    setEditSuburb(client.suburb ?? "");
    setEditState(client.state ?? "");
    setEditPostcode(client.postcode ?? "");
    setEditNotes(client.notes ?? "");
    setEditError(null);
    setEditModalVisible(true);
  };

  const handleSaveEdit = async () => {
    const result = createClientSchema.safeParse({
      client_type: editClientType,
      company_name: editCompanyName,
      first_name: editFirstName,
      last_name: editLastName,
      phone: editPhone,
      email: editEmail,
      address_line1: editAddressLine1,
      address_line2: editAddressLine2,
      suburb: editSuburb,
      state: editState,
      postcode: editPostcode,
      notes: editNotes,
    });
    if (!result.success) {
      setEditError(result.error.issues[0]?.message ?? "Invalid client");
      return;
    }

    try {
      await powersync.execute(
        `UPDATE clients
            SET client_type = ?, company_name = ?, first_name = ?, last_name = ?, name = ?, phone = ?, email = ?, address_line1 = ?, address_line2 = ?,
                suburb = ?, state = ?, postcode = ?, notes = ?, updated_at = ?
          WHERE id = ?`,
        [
          result.data.client_type,
          result.data.company_name || null,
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
          result.data.notes || null,
          new Date().toISOString(),
          id,
        ]
      );
    } catch (e) {
      setEditError(getErrorMessage(e, "Failed to save client"));
      return;
    }

    setEditModalVisible(false);
  };

  // --- Contacts (client_contacts) ---
  const [contactModalVisible, setContactModalVisible] = useState(false);
  const [editingContact, setEditingContact] = useState<ClientContact | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactRole, setContactRole] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactIsPrimary, setContactIsPrimary] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  const openNewContact = () => {
    setEditingContact(null);
    setContactName("");
    setContactRole("");
    setContactPhone("");
    setContactEmail("");
    setContactIsPrimary(false);
    setContactError(null);
    setContactModalVisible(true);
  };

  const openEditContact = (contact: ClientContact) => {
    setEditingContact(contact);
    setContactName(contact.name);
    setContactRole(contact.role ?? "");
    setContactPhone(contact.phone ?? "");
    setContactEmail(contact.email ?? "");
    setContactIsPrimary(contact.is_primary);
    setContactError(null);
    setContactModalVisible(true);
  };

  const handleSaveContact = async () => {
    const result = createClientContactSchema.safeParse({
      client_id: id,
      name: contactName,
      role: contactRole,
      email: contactEmail,
      phone: contactPhone,
      is_primary: contactIsPrimary,
    });
    if (!result.success) {
      setContactError(result.error.issues[0]?.message ?? "Invalid contact");
      return;
    }
    if (!profile) return;

    try {
      if (editingContact) {
        await powersync.execute(
          "UPDATE client_contacts SET name = ?, role = ?, email = ?, phone = ?, is_primary = ? WHERE id = ?",
          [result.data.name, result.data.role || null, result.data.email || null, result.data.phone || null, result.data.is_primary ? 1 : 0, editingContact.id]
        );
      } else {
        await powersync.execute(
          `INSERT INTO client_contacts (id, tenant_id, client_id, name, role, email, phone, is_primary, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            uuidv4(),
            profile.tenant_id,
            result.data.client_id,
            result.data.name,
            result.data.role || null,
            result.data.email || null,
            result.data.phone || null,
            result.data.is_primary ? 1 : 0,
            new Date().toISOString(),
          ]
        );
      }
    } catch (e) {
      setContactError(getErrorMessage(e, "Failed to save contact"));
      return;
    }
    setContactModalVisible(false);
  };

  const handleDeleteContact = async () => {
    if (!editingContact) return;
    try {
      await powersync.execute("DELETE FROM client_contacts WHERE id = ?", [editingContact.id]);
    } catch (e) {
      setContactError(getErrorMessage(e, "Failed to delete contact"));
      return;
    }
    setContactModalVisible(false);
  };

  // --- Addresses (client_sites) ---
  const [siteModalVisible, setSiteModalVisible] = useState(false);
  const [editingSite, setEditingSite] = useState<ClientSite | null>(null);
  const [siteLabel, setSiteLabel] = useState("");
  const [siteAddressLine1, setSiteAddressLine1] = useState("");
  const [siteAddressLine2, setSiteAddressLine2] = useState("");
  const [siteSuburb, setSiteSuburb] = useState("");
  const [siteState, setSiteState] = useState("");
  const [sitePostcode, setSitePostcode] = useState("");
  const [siteIsPrimary, setSiteIsPrimary] = useState(false);
  const [siteNotes, setSiteNotes] = useState("");
  const [siteError, setSiteError] = useState<string | null>(null);

  const openNewSite = () => {
    setEditingSite(null);
    setSiteLabel("");
    setSiteAddressLine1("");
    setSiteAddressLine2("");
    setSiteSuburb("");
    setSiteState("");
    setSitePostcode("");
    setSiteIsPrimary(false);
    setSiteNotes("");
    setSiteError(null);
    setSiteModalVisible(true);
  };

  const openEditSite = (site: ClientSite) => {
    setEditingSite(site);
    setSiteLabel(site.label ?? "");
    setSiteAddressLine1(site.address_line1);
    setSiteAddressLine2(site.address_line2 ?? "");
    setSiteSuburb(site.suburb);
    setSiteState(site.state);
    setSitePostcode(site.postcode);
    setSiteIsPrimary(site.is_primary);
    setSiteNotes(site.notes ?? "");
    setSiteError(null);
    setSiteModalVisible(true);
  };

  const handleSaveSite = async () => {
    const result = createClientSiteSchema.safeParse({
      client_id: id,
      label: siteLabel,
      address_line1: siteAddressLine1,
      address_line2: siteAddressLine2,
      suburb: siteSuburb,
      state: siteState,
      postcode: sitePostcode,
      is_primary: siteIsPrimary,
      notes: siteNotes,
    });
    if (!result.success) {
      setSiteError(result.error.issues[0]?.message ?? "Invalid address");
      return;
    }
    if (!profile) return;

    try {
      if (editingSite) {
        await powersync.execute(
          `UPDATE client_sites SET label = ?, address_line1 = ?, address_line2 = ?, suburb = ?, state = ?,
             postcode = ?, is_primary = ?, notes = ? WHERE id = ?`,
          [
            result.data.label || null,
            result.data.address_line1,
            result.data.address_line2 || null,
            result.data.suburb,
            result.data.state,
            result.data.postcode,
            result.data.is_primary ? 1 : 0,
            result.data.notes || null,
            editingSite.id,
          ]
        );
      } else {
        await powersync.execute(
          `INSERT INTO client_sites (id, tenant_id, client_id, label, address_line1, address_line2, suburb, state, postcode, is_primary, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            uuidv4(),
            profile.tenant_id,
            result.data.client_id,
            result.data.label || null,
            result.data.address_line1,
            result.data.address_line2 || null,
            result.data.suburb,
            result.data.state,
            result.data.postcode,
            result.data.is_primary ? 1 : 0,
            result.data.notes || null,
            new Date().toISOString(),
          ]
        );
      }
    } catch (e) {
      setSiteError(getErrorMessage(e, "Failed to save address"));
      return;
    }
    setSiteModalVisible(false);
  };

  const handleDeleteSite = async () => {
    if (!editingSite) return;
    try {
      await powersync.execute("DELETE FROM client_sites WHERE id = ?", [editingSite.id]);
    } catch (e) {
      setSiteError(getErrorMessage(e, "Failed to delete address"));
      return;
    }
    setSiteModalVisible(false);
  };

  const header = (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8}>
        <Text style={styles.link}>‹ Back</Text>
      </Pressable>
      <Text style={styles.headerTitle}>Client</Text>
      <Pressable accessibilityRole="button" style={styles.addButton} onPress={() => setModalVisible(true)} hitSlop={8}>
        <Text style={styles.addButtonText}>+</Text>
      </Pressable>
    </View>
  );

  if (!client) {
    return (
      <>
        <StatusBar style="light" />
        <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
          {header}
          <Text style={styles.empty}>Loading...</Text>
        </SafeAreaView>
      </>
    );
  }

  const address = formatClientAddress(client);
  const jobsShown = jobSearch.trim() ? jobCards.filter(item =>
    matchesDirectory(jobSearch, item.title, item.number, stageById.get(item.lifecycle_stage_id ?? "")?.name)
  ) : jobCards;

  return (
    <>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        {header}
        <FlatList
          data={jobsShown}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" style={styles.row} onPress={() => router.push(`/jobs/${item.id}`)}>
              <View style={{ flex: 1 }}>
                <View style={styles.rowTitleRow}>
                  <Text style={styles.rowNumber}>{item.number ?? "Pending sync"}</Text>
                  <Text style={styles.rowTitle}>{item.title}</Text>
                </View>
              </View>
              {stageById.get(item.lifecycle_stage_id ?? "") ? (
                <Text style={styles.rowSubtitle}>{stageById.get(item.lifecycle_stage_id ?? "")!.name}</Text>
              ) : null}
            </Pressable>
          )}
          ListHeaderComponent={
            <>
              <View style={styles.clientHeader}>
                <View style={styles.clientHeaderRow}>
                  <Text style={styles.clientName}>
                    {client.client_type === "company" && client.company_name ? client.company_name : client.name}
                  </Text>
                  <Pressable accessibilityRole="button" onPress={openEditModal}>
                    <Text style={styles.link}>Edit</Text>
                  </Pressable>
                </View>
                {client.client_type === "company" && client.company_name ? (
                  <Text selectable style={styles.clientMeta}>{client.name}</Text>
                ) : null}
                {client.phone ? <Text selectable style={styles.clientMeta}>{client.phone}</Text> : null}
                {client.email ? <Text selectable style={styles.clientMeta}>{client.email}</Text> : null}
                {address ? <Text selectable style={styles.clientMeta}>{address}</Text> : null}
                {client.notes ? <Text style={styles.clientNotes}>{client.notes}</Text> : null}
                {client.marketing_opt_out ? <Text style={styles.optedOutBadge}>Opted out of SMS/WhatsApp marketing</Text> : null}
              </View>

              <View style={styles.subSection}>
                <View style={styles.subSectionHeader}>
                  <Text style={styles.sectionTitle}>Tags</Text>
                  <Pressable accessibilityRole="button" onPress={() => setTagPickerVisible(true)}>
                    <Text style={styles.link}>+ Tag</Text>
                  </Pressable>
                </View>
                {(tagAssignments ?? []).length === 0 ? (
                  <Text style={styles.emptySmall}>No tags on this client.</Text>
                ) : (
                  <View style={styles.tagRow}>
                    {(tagAssignments ?? []).map((a) => (
                      <Pressable accessibilityRole="button" key={a.id} style={[styles.tagPill, { borderColor: a.client_tags.color ?? styles.tagPill.borderColor }]} onPress={() => removeTag(a.id)}>
                        <Text style={[styles.tagPillText, a.client_tags.color ? { color: a.client_tags.color } : null]}>{a.client_tags.name} ✕</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>

              <View style={styles.subSection}>
                <View style={styles.subSectionHeader}>
                  <Text style={styles.sectionTitle}>Contacts ({contacts.length})</Text>
                  <Pressable accessibilityRole="button" onPress={openNewContact}>
                    <Text style={styles.link}>+ Add contact</Text>
                  </Pressable>
                </View>
                {contacts.length === 0 ? (
                  <Text style={styles.emptySmall}>No additional contacts on file.</Text>
                ) : (
                  contacts.map((contact) => (
                    <Pressable accessibilityRole="button" key={contact.id} style={styles.subRow} onPress={() => openEditContact(contact)}>
                      <Text style={styles.subRowTitle}>
                        {contact.name}
                        {contact.is_primary ? " (Primary)" : ""}
                        {contact.role ? ` - ${contact.role}` : ""}
                      </Text>
                      {contact.phone ? <Text style={styles.subRowMeta}>{contact.phone}</Text> : null}
                      {contact.email ? <Text style={styles.subRowMeta}>{contact.email}</Text> : null}
                    </Pressable>
                  ))
                )}
              </View>

              <View style={styles.subSection}>
                <View style={styles.subSectionHeader}>
                  <Text style={styles.sectionTitle}>Addresses ({sites.length})</Text>
                  <Pressable accessibilityRole="button" onPress={openNewSite}>
                    <Text style={styles.link}>+ Add address</Text>
                  </Pressable>
                </View>
                {sites.length === 0 ? (
                  <Text style={styles.emptySmall}>No additional addresses on file.</Text>
                ) : (
                  sites.map((site) => (
                    <Pressable accessibilityRole="button" key={site.id} style={styles.subRow} onPress={() => openEditSite(site)}>
                      <Text style={styles.subRowTitle}>
                        {site.label || "Site"}
                        {site.is_primary ? " (Primary)" : ""}
                      </Text>
                      <Text style={styles.subRowMeta}>{formatClientAddress(site)}</Text>
                    </Pressable>
                  ))
                )}
              </View>

              <View style={{ marginHorizontal: 16 }}>
                <MembershipStatusCard clientId={id} />
              </View>

              <Text style={styles.sectionTitle}>Jobs ({jobsShown.length})</Text>
              <View style={{ marginHorizontal: 12 }}>
                <DirectorySearch label="Search jobs by title, number or stage" value={jobSearch} set={setJobSearch} />
              </View>
            </>
          }
          ListEmptyComponent={<Text style={styles.empty}>{jobSearch.trim() ? "No matching jobs." : "No jobs yet for this client."}</Text>}
          contentContainerStyle={jobCards.length === 0 ? styles.emptyContainer : undefined}
          ListFooterComponent={
            // Scoped to this client's own jobs (On The Way/review-request
            // messages) - quote/invoice follow-ups aren't included here since
            // there's no locally-synced way to look up "which quotes/invoices
            // belong to this client" offline (quotes/invoices are online-only,
            // see docs/SETUP.md); the job detail screen shows those, since it
            // already fetches its own linked quotes/invoices from Supabase.
            <View style={styles.commLogSection}>
              <Text style={styles.sectionTitle}>Communication Log</Text>
              <ThemedCommunicationLog entities={jobCards.map((j) => ({ entityType: "job" as const, entityId: j.id }))} />
            </View>
          }
        />
      </SafeAreaView>

      <ThemedModal
        visible={modalVisible}
        onClose={() => {
          setModalVisible(false);
          setFormError(null);
        }}
      >
        <Text style={styles.modalTitle}>New Job</Text>
        {/* Client details are auto-populated by the job_cards.client_id
            link (this same row shown above) rather than re-entered here -
            there's no separate copy of name/address/email/phone to keep in
            sync, so there's nothing that could drift out of date. */}
        <View style={styles.clientSummary}>
          <Text style={styles.clientSummaryLabel}>Client</Text>
          <Text style={styles.clientSummaryText}>{client.name}</Text>
          {client.phone ? <Text style={styles.clientSummarySub}>{client.phone}</Text> : null}
          {client.email ? <Text style={styles.clientSummarySub}>{client.email}</Text> : null}
          {address ? <Text style={styles.clientSummarySub}>{address}</Text> : null}
        </View>
        <ThemedFormField label="Title" placeholder="e.g. Roof inspection" value={title} onChangeText={setTitle} />
        <ThemedFormField
          label="Description (optional)"
          placeholder="e.g. valley channel inspection, supply and install"
          value={description}
          onChangeText={setDescription}
          multiline
          style={styles.multiline}
        />
        <LeadSourceFields value={source} onChange={setSource} />
        {formError ? <Text style={styles.error}>{formError}</Text> : null}
        <View style={styles.modalActions}>
          <Pressable
            onPress={() => {
              setModalVisible(false);
              setFormError(null);
            }}
          >
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
          <ThemedButton label="Save" onPress={handleCreate} />
        </View>
      </ThemedModal>

      <ThemedModal visible={editModalVisible} onClose={() => setEditModalVisible(false)}>
        <Text style={styles.modalTitle}>Edit Client</Text>
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Company client</Text>
          <Switch
            value={editClientType === "company"}
            onValueChange={(v) => setEditClientType(v ? "company" : "individual")}
          />
        </View>
        {editClientType === "company" ? (
          <ThemedFormField label="Company name" placeholder="e.g. McGrath Estate Agents" value={editCompanyName} onChangeText={setEditCompanyName} />
        ) : null}
        <ThemedFormField
          label={editClientType === "company" ? "Primary contact first name" : "First name"}
          placeholder="First name"
          value={editFirstName}
          onChangeText={setEditFirstName}
        />
        <ThemedFormField label="Last name (optional)" placeholder="Last name" value={editLastName} onChangeText={setEditLastName} />
        <ThemedFormField label="Phone" placeholder="Phone number" value={editPhone} onChangeText={setEditPhone} keyboardType="phone-pad" />
        <ThemedFormField
          label="Email"
          placeholder="client@example.com"
          value={editEmail}
          onChangeText={setEditEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <ThemedFormField label="Address line 1" placeholder="Street address" value={editAddressLine1} onChangeText={setEditAddressLine1} />
        <ThemedFormField label="Address line 2 (optional)" placeholder="Unit, floor, etc." value={editAddressLine2} onChangeText={setEditAddressLine2} />
        <View style={styles.addressRow}>
          <View style={styles.addressRowItem}>
            <ThemedFormField label="Suburb" placeholder="Suburb" value={editSuburb} onChangeText={setEditSuburb} />
          </View>
          <View style={styles.addressRowItemSmall}>
            <ThemedFormField label="State" placeholder="e.g. NSW" value={editState} onChangeText={setEditState} autoCapitalize="characters" />
          </View>
          <View style={styles.addressRowItemSmall}>
            <ThemedFormField label="Postcode" placeholder="e.g. 2000" value={editPostcode} onChangeText={setEditPostcode} keyboardType="number-pad" />
          </View>
        </View>
        <ThemedFormField
          label="Notes (optional)"
          placeholder="Notes"
          value={editNotes}
          onChangeText={setEditNotes}
          multiline
          style={styles.multiline}
        />
        {editError ? <Text style={styles.error}>{editError}</Text> : null}
        <View style={styles.modalActions}>
          <Pressable accessibilityRole="button" onPress={() => setEditModalVisible(false)}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
          <ThemedButton label="Save" onPress={handleSaveEdit} />
        </View>
      </ThemedModal>

      <ThemedModal visible={contactModalVisible} onClose={() => setContactModalVisible(false)}>
        <Text style={styles.modalTitle}>{editingContact ? "Edit Contact" : "New Contact"}</Text>
        <ThemedFormField label="Name" placeholder="Contact name" value={contactName} onChangeText={setContactName} />
        <ThemedFormField label="Role (optional)" placeholder="e.g. Property Manager" value={contactRole} onChangeText={setContactRole} />
        <ThemedFormField label="Phone" placeholder="Phone number" value={contactPhone} onChangeText={setContactPhone} keyboardType="phone-pad" />
        <ThemedFormField
          label="Email"
          placeholder="contact@example.com"
          value={contactEmail}
          onChangeText={setContactEmail}
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Primary contact</Text>
          <Switch value={contactIsPrimary} onValueChange={setContactIsPrimary} />
        </View>
        {contactError ? <Text style={styles.error}>{contactError}</Text> : null}
        <View style={styles.modalActionsSplit}>
          {editingContact ? (
            <Pressable accessibilityRole="button" onPress={handleDeleteContact}>
              <Text style={styles.deleteLink}>Delete</Text>
            </Pressable>
          ) : (
            <View />
          )}
          <View style={styles.modalActionsRight}>
            <Pressable accessibilityRole="button" onPress={() => setContactModalVisible(false)}>
              <Text style={styles.link}>Cancel</Text>
            </Pressable>
            <ThemedButton label="Save" onPress={handleSaveContact} />
          </View>
        </View>
      </ThemedModal>

      <ThemedModal visible={siteModalVisible} onClose={() => setSiteModalVisible(false)}>
        <Text style={styles.modalTitle}>{editingSite ? "Edit Address" : "New Address"}</Text>
        <ThemedFormField label="Label (optional)" placeholder="e.g. Rental property" value={siteLabel} onChangeText={setSiteLabel} />
        <ThemedFormField label="Address line 1" placeholder="Street address" value={siteAddressLine1} onChangeText={setSiteAddressLine1} />
        <ThemedFormField label="Address line 2 (optional)" placeholder="Unit, floor, etc." value={siteAddressLine2} onChangeText={setSiteAddressLine2} />
        <View style={styles.addressRow}>
          <View style={styles.addressRowItem}>
            <ThemedFormField label="Suburb" placeholder="Suburb" value={siteSuburb} onChangeText={setSiteSuburb} />
          </View>
          <View style={styles.addressRowItemSmall}>
            <ThemedFormField label="State" placeholder="e.g. NSW" value={siteState} onChangeText={setSiteState} autoCapitalize="characters" />
          </View>
          <View style={styles.addressRowItemSmall}>
            <ThemedFormField label="Postcode" placeholder="e.g. 2000" value={sitePostcode} onChangeText={setSitePostcode} keyboardType="number-pad" />
          </View>
        </View>
        <ThemedFormField label="Notes (optional)" placeholder="Access notes, etc." value={siteNotes} onChangeText={setSiteNotes} multiline style={styles.multiline} />
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Primary address</Text>
          <Switch value={siteIsPrimary} onValueChange={setSiteIsPrimary} />
        </View>
        {siteError ? <Text style={styles.error}>{siteError}</Text> : null}
        <View style={styles.modalActionsSplit}>
          {editingSite ? (
            <Pressable accessibilityRole="button" onPress={handleDeleteSite}>
              <Text style={styles.deleteLink}>Delete</Text>
            </Pressable>
          ) : (
            <View />
          )}
          <View style={styles.modalActionsRight}>
            <Pressable accessibilityRole="button" onPress={() => setSiteModalVisible(false)}>
              <Text style={styles.link}>Cancel</Text>
            </Pressable>
            <ThemedButton label="Save" onPress={handleSaveSite} />
          </View>
        </View>
      </ThemedModal>

      <ThemedPickerModal
        visible={tagPickerVisible}
        title="Add a tag"
        items={unassignedTags}
        getKey={(t) => t.id}
        getLabel={(t) => t.name}
        onSelect={(t) => assignTag(t.id)}
        onClose={() => setTagPickerVisible(false)}
      />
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
      paddingBottom: 4,
      gap: 6,
    },
    link: { color: tokens.accent, fontWeight: "600" as const, ...mono },
    headerTitle: { fontSize: font.title + 7, fontWeight: "800" as const, color: tokens.textPrimary, letterSpacing: 0.2, flex: 1, ...mono },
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
    clientHeader: { marginHorizontal: 12, marginVertical: 5, borderRadius: 20, backgroundColor: tokens.accentGlow, borderWidth: 1, borderColor: tokens.border,  padding: 16,  borderBottomColor: tokens.border, gap: 4 },
    clientHeaderRow: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const },
    clientName: { fontSize: font.title, fontWeight: "800" as const, color: tokens.accent, letterSpacing: 0.2, ...mono },
    clientMeta: { color: tokens.textMuted, fontSize: font.body - 1, ...mono },
    clientNotes: { marginTop: 8, color: tokens.textPrimary, fontSize: font.body - 1, ...mono },
    optedOutBadge: {
      marginTop: 8,
      alignSelf: "flex-start" as const,
      color: tokens.danger,
      borderWidth: 1,
      borderColor: tokens.danger,
      borderRadius: 15,
      paddingHorizontal: 8,
      paddingVertical: 3,
      fontSize: font.label,
      fontWeight: "700" as const,
      textTransform: "uppercase" as const,
      ...mono,
    },
    tagRow: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8, paddingVertical: 4 },
    tagPill: { flexDirection: "row" as const, alignItems: "center" as const, borderWidth: 1, borderColor: tokens.border, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4 },
    tagPillText: { color: tokens.textPrimary, fontSize: font.label, fontWeight: "600" as const, ...mono },
    sectionTitle: {
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 4,
      fontWeight: "700" as const,
      color: tokens.accent,
      fontSize: font.label,
      letterSpacing: 1.5,
      textTransform: "uppercase" as const,
      ...mono,
    },
    commLogSection: { paddingHorizontal: 16, paddingBottom: 24 },
    row: { marginHorizontal: 12, marginVertical: 5, borderRadius: 20, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,  paddingHorizontal: 16, paddingVertical: 14,  borderBottomColor: tokens.border, flexDirection: "row" as const, alignItems: "center" as const },
    rowTitleRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
    rowNumber: { fontSize: font.label, fontWeight: "700" as const, color: tokens.accent, flexShrink: 0, ...mono },
    rowTitle: { fontSize: font.body + 1, fontWeight: "700" as const, color: tokens.textPrimary, flex: 1, ...mono },
    // flexShrink so a long lifecycle stage name (free text, admin-defined,
    // no length cap) can't overflow past the row's edge next to the
    // flex:1 title block - same fix shape as jobs/index.tsx's stageBadgeText.
    rowSubtitle: { color: tokens.textMuted, marginTop: 2, flexShrink: 1, maxWidth: "40%" as const, textAlign: "right" as const, fontSize: font.label, ...mono },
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
    clientSummary: { backgroundColor: tokens.background, borderWidth: 1, borderColor: tokens.border, borderRadius: 15, padding: 12, gap: 2 },
    clientSummaryLabel: {
      fontSize: font.label,
      fontWeight: "700" as const,
      color: tokens.textMuted,
      marginBottom: 2,
      letterSpacing: 0.2,
      textTransform: "uppercase" as const,
      ...mono,
    },
    clientSummaryText: { fontSize: font.body - 1, fontWeight: "600" as const, color: tokens.textPrimary, ...mono },
    clientSummarySub: { fontSize: font.label, color: tokens.textMuted, ...mono },
    addressRow: { flexDirection: "row" as const, gap: 8 },
    addressRowItem: { flex: 2 },
    addressRowItemSmall: { flex: 1 },
    multiline: { minHeight: 80, textAlignVertical: "top" as const },
    modalActions: { flexDirection: "row" as const, justifyContent: "flex-end" as const, alignItems: "center" as const, gap: 20, marginTop: 8 },
    modalActionsSplit: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, marginTop: 8 },
    modalActionsRight: { flexDirection: "row" as const, alignItems: "center" as const, gap: 20 },
    deleteLink: { color: tokens.danger, fontWeight: "600" as const, ...mono },
    error: { color: tokens.danger, ...mono },
    switchRow: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, marginTop: 4, marginBottom: 8, gap: 12 },
    switchLabel: { fontSize: font.body - 1, fontWeight: "600" as const, color: tokens.textPrimary, flex: 1, ...mono },
    subSection: { marginHorizontal: 12, marginVertical: 5, paddingVertical: 13, borderRadius: 20, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,  paddingHorizontal: 16 },
    subSectionHeader: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, marginTop: 4 },
    subRow: { marginHorizontal: 0, marginVertical: 5, paddingHorizontal: 14, borderRadius: 14, backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border,  paddingVertical: 10,  borderBottomColor: tokens.border },
    subRowTitle: { fontSize: font.label + 1, fontWeight: "700" as const, color: tokens.textPrimary, ...mono },
    subRowMeta: { fontSize: font.label, color: tokens.textMuted, marginTop: 1, ...mono },
    emptySmall: { color: tokens.textMuted, fontSize: font.label, paddingVertical: 8, ...mono },
  };
}
