import { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import {
  collectRecipientEmails,
  createJobMaterialOrderSchema,
  type Client,
  type ClientContact,
  type EmailAttachment,
  type JobCard,
  type JobMaterialOrder,
  type MaterialOrderLineItem,
  type MaterialOrderStatus,
  type MaterialTallyItem,
  type Tenant,
} from "@jmssaas/shared";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth-context";
import { getErrorMessage } from "../lib/errors";
import { triggerImmediateDispatch } from "../lib/dispatch-now";
import { exportPdf } from "../lib/print";
import { buildMaterialOrderPdfHtml } from "../lib/material-order-pdf";
import { useThemedStyles, type StyleTheme } from "../lib/use-themed-styles";
import { ThemedFormField } from "./theme/ThemedFormField";
import { ThemedDateField } from "./theme/ThemedDateField";
import { EmailComposeModal } from "./EmailComposeModal";

const STATUS_OPTIONS: MaterialOrderStatus[] = ["DRAFT", "ORDERED", "DELIVERED", "CANCELLED"];
const STATUS_LABELS: Record<MaterialOrderStatus, string> = {
  DRAFT: "Draft",
  ORDERED: "Ordered",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

async function fetchOrders(jobCardId: string): Promise<JobMaterialOrder[]> {
  const { data, error } = await supabase.from("job_material_orders").select("*").eq("job_card_id", jobCardId).order("created_at", { ascending: false });
  if (error) throw error;
  return data as JobMaterialOrder[];
}
async function fetchJob(jobCardId: string): Promise<JobCard> {
  const { data, error } = await supabase.from("job_cards").select("*").eq("id", jobCardId).single();
  if (error) throw error;
  return data as JobCard;
}
async function fetchTenant(tenantId: string): Promise<Tenant> {
  const { data, error } = await supabase.from("tenants").select("*").eq("id", tenantId).single();
  if (error) throw error;
  return data as Tenant;
}
async function fetchClient(clientId: string): Promise<Client> {
  const { data, error } = await supabase.from("clients").select("*").eq("id", clientId).single();
  if (error) throw error;
  return data as Client;
}
async function fetchClientContacts(clientId: string): Promise<ClientContact[]> {
  const { data, error } = await supabase.from("client_contacts").select("*").eq("client_id", clientId);
  if (error) throw error;
  return data as ClientContact[];
}

// Job Material Order Form (mobile) - same requisition-form idea as
// desktop's MaterialOrderForm.tsx: items added manually or imported from
// the Material Tally tool via the `prefillItems` handoff, order_number is
// server-assigned (assign_material_order_number trigger), PDF export via
// expo-print's share sheet and email send via the same inline
// scheduled_communications + triggerImmediateDispatch pattern the job
// card's own free-form email button uses (see jobs/[id].tsx).
export function MaterialOrderFormTool({
  jobCardId,
  prefillItems,
  onConsumedPrefill,
}: {
  jobCardId: string;
  prefillItems: MaterialTallyItem[] | null;
  onConsumedPrefill: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const { profile } = useAuth();
  const [orders, setOrders] = useState<JobMaterialOrder[]>([]);
  const [job, setJob] = useState<JobCard | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [recipientOptions, setRecipientOptions] = useState<string[]>([]);

  const reload = async () => {
    const updated = await fetchOrders(jobCardId);
    setOrders(updated);
  };

  useMemo(() => {
    reload().catch((e) => console.error("[MaterialOrderForm] Failed to load orders", e));
    fetchJob(jobCardId)
      .then(async (j) => {
        setJob(j);
        const client = await fetchClient(j.client_id);
        const contacts = await fetchClientContacts(j.client_id);
        setRecipientOptions(collectRecipientEmails({ clientEmail: client.email, contactEmails: contacts.map((c) => c.email) }));
      })
      .catch((e) => console.error("[MaterialOrderForm] Failed to load job", e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobCardId]);

  useMemo(() => {
    if (!profile) return;
    fetchTenant(profile.tenant_id)
      .then(setTenant)
      .catch((e) => console.error("[MaterialOrderForm] Failed to load tenant", e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.tenant_id]);

  const [supplierName, setSupplierName] = useState("");
  const [deliveryDate, setDeliveryDate] = useState<Date | null>(null);
  const [status, setStatus] = useState<MaterialOrderStatus>("DRAFT");
  const [lineItems, setLineItems] = useState<MaterialOrderLineItem[]>([]);
  const [newItemName, setNewItemName] = useState("");
  const [newItemQty, setNewItemQty] = useState("1");
  const [newItemUnit, setNewItemUnit] = useState("ea");

  useMemo(() => {
    if (!prefillItems) return;
    setLineItems((prev) => [
      ...prev,
      ...prefillItems.map((i) => ({ item_name: i.name, quantity: i.count, unit_type: "ea", notes: i.category })),
    ]);
    onConsumedPrefill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillItems]);

  const handleAddItem = () => {
    if (!newItemName.trim()) return;
    setLineItems((prev) => [...prev, { item_name: newItemName.trim(), quantity: Number(newItemQty) || 1, unit_type: newItemUnit || "ea", notes: "" }]);
    setNewItemName("");
    setNewItemQty("1");
  };
  const handleRemoveItem = (index: number) => setLineItems((prev) => prev.filter((_, i) => i !== index));
  const updateItem = (index: number, patch: Partial<MaterialOrderLineItem>) =>
    setLineItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  // Quantities are typed as text so "1." or "" can be on the way to a number.
  const [qtyText, setQtyText] = useState<Record<number, string>>({});

  // The saved order being edited (it opens in its own card below); null
  // while making a new one in the form at the top.
  const [editing, setEditing] = useState<JobMaterialOrder | null>(null);
  const isAdmin = profile?.role === "admin";
  const resetForm = () => {
    setEditing(null);
    setSupplierName("");
    setDeliveryDate(null);
    setStatus("DRAFT");
    setLineItems([]);
    setQtyText({});
    setSaveError(null);
  };
  const startEditing = (order: JobMaterialOrder) => {
    setEditing(order);
    setSupplierName(order.supplier_name ?? "");
    setDeliveryDate(order.delivery_date ? new Date(`${order.delivery_date}T00:00:00`) : null);
    setStatus(order.status);
    setLineItems(order.line_items.map((i) => ({ ...i, notes: i.notes ?? "" })));
    setQtyText({});
    setSaveError(null);
  };

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleSave = async () => {
    if (!profile) return;
    const bad = lineItems.findIndex((i) => !i.item_name.trim() || !(i.quantity > 0));
    if (bad >= 0) {
      setSaveError(`Item ${bad + 1} needs a name and a quantity above 0.`);
      return;
    }
    const localDate = deliveryDate
      ? `${deliveryDate.getFullYear()}-${String(deliveryDate.getMonth() + 1).padStart(2, "0")}-${String(deliveryDate.getDate()).padStart(2, "0")}`
      : undefined;
    const result = createJobMaterialOrderSchema.safeParse({
      job_card_id: jobCardId,
      supplier_name: supplierName || undefined,
      delivery_date: localDate,
      line_items: lineItems.map((i) => ({ ...i, item_name: i.item_name.trim() })),
      status,
    });
    if (!result.success) {
      setSaveError(result.error.issues[0]?.message ?? "Add at least one line item first");
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const fields = {
        supplier_name: result.data.supplier_name?.trim() || null,
        delivery_date: result.data.delivery_date || null,
        line_items: result.data.line_items,
        status: result.data.status,
      };
      const { error } = editing
        ? await supabase.from("job_material_orders").update(fields).eq("id", editing.id)
        : await supabase.from("job_material_orders").insert({ ...fields, tenant_id: profile.tenant_id, job_card_id: jobCardId, created_by: profile.id });
      if (error) throw error;

      await reload();
      resetForm();
    } catch (e) {
      setSaveError(getErrorMessage(e, "Failed to save order"));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = (order: JobMaterialOrder) =>
    Alert.alert(`${order.order_number} status`, undefined, [
      ...STATUS_OPTIONS.filter((s) => s !== order.status).map((s) => ({
        text: STATUS_LABELS[s],
        onPress: async () => {
          const { error } = await supabase.from("job_material_orders").update({ status: s }).eq("id", order.id);
          if (error) Alert.alert("Couldn't change it", error.message);
          await reload();
        },
      })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  const deleteOrder = (order: JobMaterialOrder) =>
    Alert.alert(`Delete ${order.order_number}?`, "This can't be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const { error } = await supabase.from("job_material_orders").delete().eq("id", order.id);
          if (error) Alert.alert("Couldn't delete it", error.message);
          if (editing?.id === order.id) resetForm();
          await reload();
        },
      },
    ]);

  const handleExportPdf = async (order: JobMaterialOrder) => {
    if (!tenant || !job) return;
    const html = buildMaterialOrderPdfHtml({
      tenant,
      job,
      orderNumber: order.order_number,
      supplierName: order.supplier_name,
      deliveryDate: order.delivery_date,
      lineItems: order.line_items,
    });
    try {
      await exportPdf(html, `Material Order ${order.order_number}`);
    } catch (e) {
      Alert.alert("Export failed", getErrorMessage(e, "Failed to export the material order PDF"));
    }
  };

  const [emailOrder, setEmailOrder] = useState<JobMaterialOrder | null>(null);
  const handleSendOrderEmail = async (payload: { to: string; cc: string; bcc: string; subject: string; body: string; attachments: EmailAttachment[] }) => {
    if (!profile || !job) throw new Error("Not signed in");
    const { data: row, error: insertError } = await supabase
      .from("scheduled_communications")
      .insert({
        tenant_id: profile.tenant_id,
        entity_type: "job",
        entity_id: job.id,
        trigger_key: "material_order_email",
        template_id: null,
        channel: "email",
        recipient_phone_or_email: payload.to,
        cc_emails: payload.cc ? payload.cc.split(",").map((s) => s.trim()).filter(Boolean) : [],
        bcc_emails: payload.bcc ? payload.bcc.split(",").map((s) => s.trim()).filter(Boolean) : [],
        rendered_subject: payload.subject,
        rendered_body: payload.body,
        attachments: payload.attachments,
        scheduled_for: new Date().toISOString(),
        status: "pending",
      })
      .select("id")
      .single();
    if (insertError) throw insertError;
    const wasSent = await triggerImmediateDispatch(row.id);
    Alert.alert(wasSent ? "Sent" : "Queued", wasSent ? "The order email has been sent." : "The order email is queued and will go out shortly.");
  };

  // The order form: at the top for a new order, or inside the card of the
  // order being edited.
  const renderForm = () => (
    <View>
      <ThemedFormField label="Supplier (optional)" placeholder='e.g. "Bunnings"' value={supplierName} onChangeText={setSupplierName} />
      <View style={{ marginTop: 8 }}>
        <ThemedDateField label="Delivery date (optional)" value={deliveryDate} onChange={setDeliveryDate} />
      </View>

      <Text style={styles.sectionLabel}>Status</Text>
      <View style={styles.statusRow}>
        {STATUS_OPTIONS.map((s) => (
          <Pressable key={s} accessibilityRole="button" accessibilityState={{ selected: status === s }} style={[styles.statusChip, status === s && styles.statusChipActive]} onPress={() => setStatus(s)}>
            <Text style={[styles.statusChipText, status === s && styles.statusChipTextActive]}>{STATUS_LABELS[s]}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.sectionLabel}>Add item</Text>
      <View style={styles.addRow}>
        <TextInput style={[styles.addInput, { flex: 2 }]} placeholder="Item name" placeholderTextColor={styles.placeholder.color} value={newItemName} onChangeText={setNewItemName} />
        <TextInput style={[styles.addInput, { flex: 1 }]} placeholder="Qty" placeholderTextColor={styles.placeholder.color} keyboardType="numeric" value={newItemQty} onChangeText={setNewItemQty} />
        <TextInput style={[styles.addInput, { flex: 1 }]} placeholder="Unit" placeholderTextColor={styles.placeholder.color} value={newItemUnit} onChangeText={setNewItemUnit} />
      </View>
      <Pressable style={[styles.addButton, !newItemName.trim() && styles.addButtonDisabled]} onPress={handleAddItem} disabled={!newItemName.trim()}>
        <Text style={styles.addButtonText}>+ Add</Text>
      </Pressable>

      {lineItems.length === 0 ? (
        <Text style={styles.subtitle}>No items yet - add one above, or transfer a tally from the Material Tally tool.</Text>
      ) : (
        <View style={{ marginTop: 10, gap: 6 }}>
          {lineItems.map((item, index) => (
            <View key={index} style={styles.editRow}>
              <View style={styles.addRow}>
                <TextInput style={[styles.addInput, { flex: 2 }]} value={item.item_name} onChangeText={(t) => updateItem(index, { item_name: t })} placeholder="Item name" placeholderTextColor={styles.placeholder.color} accessibilityLabel={`Item ${index + 1} name`} />
                <TextInput
                  style={[styles.addInput, { flex: 1 }]}
                  value={qtyText[index] ?? (Number.isFinite(item.quantity) ? String(item.quantity) : "")}
                  onChangeText={(t) => {
                    setQtyText((q) => ({ ...q, [index]: t }));
                    updateItem(index, { quantity: t.trim() === "" ? Number.NaN : Number(t) });
                  }}
                  keyboardType="decimal-pad"
                  placeholder="Qty"
                  placeholderTextColor={styles.placeholder.color}
                  accessibilityLabel={`Item ${index + 1} quantity`}
                />
                <TextInput style={[styles.addInput, { flex: 1 }]} value={item.unit_type} onChangeText={(t) => updateItem(index, { unit_type: t })} placeholder="Unit" placeholderTextColor={styles.placeholder.color} accessibilityLabel={`Item ${index + 1} unit`} />
              </View>
              <View style={[styles.addRow, { alignItems: "center" }]}>
                <TextInput style={[styles.addInput, { flex: 1 }]} value={item.notes ?? ""} onChangeText={(t) => updateItem(index, { notes: t })} placeholder="Notes" placeholderTextColor={styles.placeholder.color} accessibilityLabel={`Item ${index + 1} notes`} />
                <Pressable
                  onPress={() => {
                    handleRemoveItem(index);
                    setQtyText({});
                  }}
                  hitSlop={8}
                >
                  <Text style={styles.deleteLink}>Remove</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}

      {saveError ? <Text style={styles.error}>{saveError}</Text> : null}
      <Pressable style={[styles.saveButton, (saving || lineItems.length === 0) && styles.saveButtonDisabled]} onPress={handleSave} disabled={saving || lineItems.length === 0}>
        <Text style={styles.saveButtonText}>{saving ? "Saving..." : editing ? `Save changes to ${editing.order_number}` : "Save Material Order"}</Text>
      </Pressable>
      {editing ? (
        <Pressable style={styles.cancelButton} onPress={resetForm}>
          <Text style={styles.cancelButtonText}>Cancel</Text>
        </Pressable>
      ) : null}

    </View>
  );

  return (
    <View>
      {editing ? (
        <Text style={styles.subtitle}>Editing {editing.order_number} below. Save or cancel it to start a new order.</Text>
      ) : (
        renderForm()
      )}

      {orders.length > 0 ? (
        <View style={styles.pastList}>
          <Text style={styles.pastHeading}>Past orders</Text>
          {orders.map((order) => (
            <View key={order.id} style={styles.orderCard}>
              <View style={styles.orderCardTop}>
                <Text style={styles.orderNumber}>{order.order_number}</Text>
                <Pressable onPress={() => changeStatus(order)} hitSlop={8}>
                  <Text style={styles.orderStatus}>{STATUS_LABELS[order.status]} ▾</Text>
                </Pressable>
              </View>
              <Text style={styles.orderMeta}>
                {order.supplier_name ?? "No supplier"} · {order.line_items.length} item{order.line_items.length === 1 ? "" : "s"}
                {order.delivery_date ? ` · delivery ${order.delivery_date}` : ""}
              </Text>
              {editing?.id === order.id ? <View style={{ marginTop: 6 }}>{renderForm()}</View> : null}
              <View style={styles.orderActions}>
                {editing?.id !== order.id ? (
                  <Pressable onPress={() => startEditing(order)}>
                    <Text style={styles.link}>Edit</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => handleExportPdf(order)}>
                  <Text style={styles.link}>Export Material Order PDF</Text>
                </Pressable>
                <Pressable onPress={() => setEmailOrder(order)}>
                  <Text style={styles.link}>Email Order to Supplier</Text>
                </Pressable>
                {isAdmin ? (
                  <Pressable onPress={() => deleteOrder(order)}>
                    <Text style={styles.deleteLink}>Delete</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}

      <EmailComposeModal
        visible={!!emailOrder}
        onClose={() => setEmailOrder(null)}
        title="Email material order"
        defaultTo=""
        defaultSubject={emailOrder ? `Material Order ${emailOrder.order_number}${job ? ` - ${job.title}` : ""}` : ""}
        defaultBody={
          emailOrder
            ? [
                `Please find our material order ${emailOrder.order_number} below.`,
                "",
                ...emailOrder.line_items.map((i) => `- ${i.item_name}: ${i.quantity} ${i.unit_type}${i.notes ? ` (${i.notes})` : ""}`),
                emailOrder.delivery_date ? `\nRequested delivery date: ${emailOrder.delivery_date}` : "",
              ].join("\n")
            : ""
        }
        recipientOptions={recipientOptions}
        onSend={handleSendOrderEmail}
      />
    </View>
  );
}

function createStyles({ tokens, fontFamily }: StyleTheme) {
  const mono = { fontFamily: fontFamily.mobileFontFamily };
  return StyleSheet.create({
    sectionLabel: { fontSize: 13, fontWeight: "600", color: tokens.textMuted, marginTop: 14, marginBottom: 6, ...mono },
    statusRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    statusChip: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 22, backgroundColor: tokens.background, borderWidth: 1, borderColor: tokens.border },
    statusChipActive: { backgroundColor: tokens.accent, borderColor: tokens.accent },
    statusChipText: { color: tokens.textMuted, fontWeight: "600", fontSize: 13, ...mono },
    statusChipTextActive: { color: tokens.background },
    addRow: { flexDirection: "row", gap: 8 },
    addInput: { borderWidth: 1, borderColor: tokens.border, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 10, fontSize: 14, color: tokens.textPrimary, backgroundColor: tokens.background, ...mono },
    placeholder: { color: tokens.textMuted },
    addButton: { minHeight: 48, backgroundColor: tokens.accent, borderRadius: 14, paddingVertical: 10, alignItems: "center", marginTop: 8 },
    addButtonDisabled: { opacity: 0.6 },
    addButtonText: { color: tokens.background, fontWeight: "700", ...mono },
    subtitle: { color: tokens.textMuted, fontSize: 13, marginTop: 10, ...mono },
    itemRow: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: tokens.border, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8 },
    itemName: { flex: 2, fontSize: 14, fontWeight: "600", color: tokens.textPrimary, ...mono },
    itemQty: { flex: 1, fontSize: 13, color: tokens.textPrimary, ...mono },
    deleteLink: { color: tokens.danger, fontWeight: "600", fontSize: 12, ...mono },
    error: { color: tokens.danger, marginTop: 10, ...mono },
    saveButton: { minHeight: 48, backgroundColor: tokens.accent, borderRadius: 14, paddingVertical: 14, alignItems: "center", marginTop: 16 },
    saveButtonDisabled: { opacity: 0.6 },
    saveButtonText: { color: tokens.background, fontWeight: "700", fontSize: 15, ...mono },
    pastList: { marginTop: 20, gap: 8 },
    pastHeading: { fontSize: 15, fontWeight: "700", color: tokens.textMuted, marginBottom: 4, ...mono },
    orderCard: { backgroundColor: tokens.surface, borderWidth: 1, borderColor: tokens.border, borderRadius: 18, padding: 14, gap: 8 },
    orderCardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    orderNumber: { fontSize: 14, fontWeight: "700", color: tokens.textPrimary, ...mono },
    orderStatus: { fontSize: 12, fontWeight: "600", color: tokens.textMuted, ...mono },
    orderMeta: { fontSize: 12, color: tokens.textMuted, ...mono },
    orderActions: { flexDirection: "row", flexWrap: "wrap", gap: 16, marginTop: 4 },
    editRow: { borderWidth: 1, borderColor: tokens.border, borderRadius: 14, padding: 8, gap: 6 },
    cancelButton: { minHeight: 48, borderRadius: 14, paddingVertical: 12, alignItems: "center", marginTop: 8, borderWidth: 1, borderColor: tokens.border },
    cancelButtonText: { color: tokens.textMuted, fontWeight: "700", ...mono },
    link: { color: tokens.accent, fontWeight: "600", fontSize: 12, ...mono },
  });
}
