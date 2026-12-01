import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createJobMaterialOrderSchema,
  type EmailAttachment,
  type JobCard,
  type JobMaterialOrder,
  type MaterialOrderLineItem,
  type MaterialOrderStatus,
  type MaterialTallyItem,
  type Tenant,
} from "@jmssaas/shared";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth-context";
import { getErrorMessage } from "../../lib/errors";
import { exportPdf } from "../../lib/print";
import { buildMaterialOrderPdfHtml } from "../../lib/material-order-pdf";
import { queueAndSendEmail } from "../../lib/send-email";
import { ThemedFormField, ThemedSelectField } from "../theme/ThemedFormField";
import { ThemedButton } from "../theme/ThemedButton";
import { EmailComposeModal } from "../EmailComposeModal";

const STATUS_OPTIONS: MaterialOrderStatus[] = ["DRAFT", "ORDERED", "DELIVERED", "CANCELLED"];
const lineInput = "w-full rounded-md border px-2 py-1.5 focus:outline-none";
const lineInputStyle = { backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" } as const;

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

// Job Material Order Form - a requisition form scoped to one job. Items
// are either added manually or imported in one click from the Material
// Tally tool (see the `prefillItems` prop, populated by MaterialTally's
// "Transfer to Material Order Form" button via QuoteToolsSection's shared
// state - a pure in-memory handoff between two sibling tools, no DB
// round-trip needed). order_number is server-assigned (see the
// migration's assign_material_order_number trigger) - never set here.
export function MaterialOrderForm({
  jobCardId,
  prefillItems,
  onConsumedPrefill,
}: {
  jobCardId: string;
  prefillItems: MaterialTallyItem[] | null;
  onConsumedPrefill: () => void;
}) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const { data: orders } = useQuery({ queryKey: ["job-material-orders", jobCardId], queryFn: () => fetchOrders(jobCardId) });
  const { data: job } = useQuery({ queryKey: ["job", jobCardId], queryFn: () => fetchJob(jobCardId) });
  const { data: tenant } = useQuery({ queryKey: ["tenant", profile?.tenant_id], queryFn: () => fetchTenant(profile!.tenant_id), enabled: !!profile });

  const [supplierName, setSupplierName] = useState("");
  const [deliveryDate, setDeliveryDate] = useState("");
  const [status, setStatus] = useState<MaterialOrderStatus>("DRAFT");
  const [lineItems, setLineItems] = useState<MaterialOrderLineItem[]>([]);
  const [newItemName, setNewItemName] = useState("");
  const [newItemQty, setNewItemQty] = useState("1");
  const [newItemUnit, setNewItemUnit] = useState("ea");
  // The saved order being edited in the form (null: making a new one).
  const [editing, setEditing] = useState<JobMaterialOrder | null>(null);
  const isAdmin = profile?.role === "admin";

  const resetForm = () => {
    setEditing(null);
    setSupplierName("");
    setDeliveryDate("");
    setStatus("DRAFT");
    setLineItems([]);
    setSaveError(null);
  };
  const startEditing = (order: JobMaterialOrder) => {
    setEditing(order);
    setSupplierName(order.supplier_name ?? "");
    setDeliveryDate(order.delivery_date ?? "");
    setStatus(order.status);
    setLineItems(order.line_items.map((i) => ({ ...i, notes: i.notes ?? "" })));
    setSaveError(null);
    formTop.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const formTop = useRef<HTMLDivElement | null>(null);
  const updateItem = (index: number, patch: Partial<MaterialOrderLineItem>) =>
    setLineItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const moveItem = (index: number, by: -1 | 1) =>
    setLineItems((prev) => {
      const next = [...prev];
      const target = index + by;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });

  useEffect(() => {
    if (!prefillItems) return;
    setLineItems((prev) => [
      ...prev,
      ...prefillItems.map((i) => ({ item_name: i.name, quantity: i.count, unit_type: "ea", notes: i.category })),
    ]);
    onConsumedPrefill();
  }, [prefillItems, onConsumedPrefill]);

  const handleAddItem = () => {
    if (!newItemName.trim()) return;
    setLineItems((prev) => [...prev, { item_name: newItemName.trim(), quantity: Number(newItemQty) || 1, unit_type: newItemUnit || "ea", notes: "" }]);
    setNewItemName("");
    setNewItemQty("1");
  };
  const handleRemoveItem = (index: number) => setLineItems((prev) => prev.filter((_, i) => i !== index));

  const [saveError, setSaveError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      if (!profile) throw new Error("Not signed in");
      const bad = lineItems.findIndex((i) => !i.item_name.trim() || !(i.quantity > 0));
      if (bad >= 0) throw new Error(`Item ${bad + 1} needs a name and a quantity above 0.`);
      const result = createJobMaterialOrderSchema.safeParse({
        job_card_id: jobCardId,
        supplier_name: supplierName || undefined,
        delivery_date: deliveryDate || undefined,
        line_items: lineItems.map((i) => ({ ...i, item_name: i.item_name.trim() })),
        status,
      });
      if (!result.success) throw new Error(result.error.issues[0]?.message ?? "Add at least one line item first");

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
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["job-material-orders", jobCardId] });
      resetForm();
    },
    onError: (e) => setSaveError(getErrorMessage(e, "Failed to save order")),
  });

  const [listError, setListError] = useState<string | null>(null);
  const setOrderStatus = useMutation({
    mutationFn: async ({ order, next }: { order: JobMaterialOrder; next: MaterialOrderStatus }) => {
      const { error } = await supabase.from("job_material_orders").update({ status: next }).eq("id", order.id);
      if (error) throw error;
    },
    onSuccess: () => {
      setListError(null);
      queryClient.invalidateQueries({ queryKey: ["job-material-orders", jobCardId] });
    },
    onError: (e) => setListError(getErrorMessage(e, "Couldn't change the status")),
  });
  const removeOrder = useMutation({
    mutationFn: async (order: JobMaterialOrder) => {
      const { error } = await supabase.from("job_material_orders").delete().eq("id", order.id);
      if (error) throw error;
      return order;
    },
    onSuccess: (order) => {
      setListError(null);
      if (editing?.id === order.id) resetForm();
      queryClient.invalidateQueries({ queryKey: ["job-material-orders", jobCardId] });
    },
    onError: (e) => setListError(getErrorMessage(e, "Couldn't delete the order")),
  });

  const handleExportPdf = (order: JobMaterialOrder) => {
    if (!tenant || !job) return;
    const html = buildMaterialOrderPdfHtml({
      tenant,
      job,
      orderNumber: order.order_number,
      supplierName: order.supplier_name,
      deliveryDate: order.delivery_date,
      lineItems: order.line_items,
    });
    exportPdf(html, `Material Order ${order.order_number}`);
  };

  const [emailOrder, setEmailOrder] = useState<JobMaterialOrder | null>(null);
  const handleSendOrderEmail = async (payload: { to: string; cc: string; bcc: string; subject: string; body: string; attachments: EmailAttachment[] }) => {
    if (!profile || !job) throw new Error("Not signed in");
    await queueAndSendEmail({ tenantId: profile.tenant_id, entityType: "job", entityId: job.id, triggerKey: "material_order_email", ...payload });
  };

  return (
    <div ref={formTop}>
      {editing ? (
        <div className="mb-3 flex items-center justify-between rounded px-3 py-2" style={{ border: "1px solid var(--jms-accent)" }}>
          <span className="font-bold" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }} data-testid="editing-order">
            Editing {editing.order_number}
          </span>
          <button onClick={resetForm} className="font-semibold hover:underline" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            Cancel
          </button>
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <ThemedFormField label="Supplier (optional)" placeholder='e.g. "Bunnings"' value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
        <ThemedFormField label="Delivery date (optional)" type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
      </div>
      <div className="mt-3">
        <ThemedSelectField
          label="Status"
          value={status}
          onChange={(v) => v && setStatus(v as MaterialOrderStatus)}
          options={STATUS_OPTIONS.map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase() }))}
        />
      </div>

      <div className="mt-3 mb-3 grid grid-cols-[1fr,80px,90px,auto] gap-2">
        <input
          type="text"
          placeholder="Item name"
          value={newItemName}
          onChange={(e) => setNewItemName(e.target.value)}
          className="rounded-md border px-3 py-2 focus:outline-none"
          style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
        />
        <input
          type="number"
          placeholder="Qty"
          value={newItemQty}
          onChange={(e) => setNewItemQty(e.target.value)}
          className="rounded-md border px-3 py-2 focus:outline-none"
          style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
        />
        <input
          type="text"
          placeholder="Unit"
          value={newItemUnit}
          onChange={(e) => setNewItemUnit(e.target.value)}
          className="rounded-md border px-3 py-2 focus:outline-none"
          style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}
        />
        <ThemedButton onClick={handleAddItem} disabled={!newItemName.trim()}>
          + Add
        </ThemedButton>
      </div>

      {lineItems.length === 0 ? (
        <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>
          No items yet - add one above, or transfer a tally from the Material Tally tool.
        </p>
      ) : (
        <div className="space-y-1" data-testid="order-lines">
          <div className="grid grid-cols-[1fr,70px,70px,1fr,auto] gap-2 px-1" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            <span>Item</span>
            <span>Qty</span>
            <span>Unit</span>
            <span>Notes</span>
            <span />
          </div>
          {lineItems.map((item, index) => (
            <div key={index} className="grid grid-cols-[1fr,70px,70px,1fr,auto] items-center gap-2" data-testid="order-line">
              <input value={item.item_name} onChange={(e) => updateItem(index, { item_name: e.target.value })} aria-label={`Item ${index + 1} name`} className={lineInput} style={lineInputStyle} />
              <input
                type="number"
                min={0}
                step="any"
                value={Number.isFinite(item.quantity) ? item.quantity : ""}
                onChange={(e) => updateItem(index, { quantity: e.target.value === "" ? Number.NaN : Number(e.target.value) })}
                aria-label={`Item ${index + 1} quantity`}
                className={lineInput}
                style={lineInputStyle}
              />
              <input value={item.unit_type} onChange={(e) => updateItem(index, { unit_type: e.target.value })} aria-label={`Item ${index + 1} unit`} className={lineInput} style={lineInputStyle} />
              <input value={item.notes ?? ""} onChange={(e) => updateItem(index, { notes: e.target.value })} placeholder="Notes" aria-label={`Item ${index + 1} notes`} className={lineInput} style={lineInputStyle} />
              <span className="flex items-center gap-2" style={{ fontSize: "var(--jms-font-label)" }}>
                <button onClick={() => moveItem(index, -1)} disabled={index === 0} aria-label={`Move item ${index + 1} up`} style={{ color: "var(--jms-text-muted)", opacity: index === 0 ? 0.3 : 1 }}>
                  ↑
                </button>
                <button onClick={() => moveItem(index, 1)} disabled={index === lineItems.length - 1} aria-label={`Move item ${index + 1} down`} style={{ color: "var(--jms-text-muted)", opacity: index === lineItems.length - 1 ? 0.3 : 1 }}>
                  ↓
                </button>
                <button onClick={() => handleRemoveItem(index)} className="font-semibold hover:underline" style={{ color: "var(--jms-danger)" }}>
                  Remove
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      {saveError ? (
        <p className="mt-3" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
          {saveError}
        </p>
      ) : null}
      <div className="mt-4 flex items-center gap-3">
        <ThemedButton onClick={() => save.mutate()} disabled={save.isPending || lineItems.length === 0}>
          {save.isPending ? "Saving..." : editing ? `Save changes to ${editing.order_number}` : "Save Material Order"}
        </ThemedButton>
        {editing ? (
          <ThemedButton variant="secondary" onClick={resetForm}>
            Cancel
          </ThemedButton>
        ) : null}
      </div>

      {orders && orders.length > 0 ? (
        <div className="mt-6">
          <h3 className="mb-2 font-bold uppercase tracking-wide" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
            Past orders
          </h3>
          {listError ? (
            <p className="mb-2" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
              {listError}
            </p>
          ) : null}
          <div className="space-y-2">
            {orders.map((order) => (
              <div key={order.id} className="rounded-lg p-3" style={{ border: "1px solid var(--jms-border)" }}>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-bold" style={{ color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}>
                    {order.order_number}
                  </span>
                  <select
                    value={order.status}
                    onChange={(e) => setOrderStatus.mutate({ order, next: e.target.value as MaterialOrderStatus })}
                    aria-label={`${order.order_number} status`}
                    className="rounded border px-2 py-0.5 font-semibold"
                    style={{ backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-label)" }}
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s.charAt(0) + s.slice(1).toLowerCase()}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mb-2" style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }}>
                  {order.supplier_name ?? "No supplier"} &middot; {order.line_items.length} item{order.line_items.length === 1 ? "" : "s"}
                  {order.delivery_date ? ` · delivery ${order.delivery_date}` : ""}
                  {editing?.id === order.id ? " · editing above" : ""}
                </p>
                <div className="flex flex-wrap gap-3 font-semibold" style={{ fontSize: "var(--jms-font-label)" }}>
                  <button onClick={() => startEditing(order)} className="hover:underline" style={{ color: "var(--jms-accent)" }} data-testid="edit-order">
                    Edit
                  </button>
                  <button onClick={() => handleExportPdf(order)} className="hover:underline" style={{ color: "var(--jms-accent)" }}>
                    Export Material Order PDF
                  </button>
                  <button onClick={() => setEmailOrder(order)} className="hover:underline" style={{ color: "var(--jms-accent)" }}>
                    Email Order to Supplier
                  </button>
                  {isAdmin ? (
                    <button
                      onClick={() => window.confirm(`Delete material order ${order.order_number}?`) && removeOrder.mutate(order)}
                      className="ml-auto hover:underline"
                      style={{ color: "var(--jms-danger)" }}
                    >
                      Delete
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <EmailComposeModal
        open={!!emailOrder}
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
        recipientOptions={[]}
        onSend={handleSendOrderEmail}
      />
    </div>
  );
}
