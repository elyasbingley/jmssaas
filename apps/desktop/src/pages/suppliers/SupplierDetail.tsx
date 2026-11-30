import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Supplier, SupplierBill, SupplierItem, SupplierPriceList } from "@jmssaas/shared";
import { supabase } from "../../lib/supabase";
import { getErrorMessage } from "../../lib/errors";
import { ThemedButton } from "../../components/theme/ThemedButton";
import { ThemedModal } from "../../components/theme/ThemedModal";
import { body, danger, fmtDate, inputClass, inputStyle, money, muted, PageTitle, panel, Tabs } from "./ui";
import { SupplierForm, SUPPLIERS_KEY } from "./SuppliersPage";
import { PriceListImport } from "./PriceListImport";

// One supplier: their details, their products (from price lists) and which
// price book items follow each product's price, the price lists uploaded,
// and their bills.

type Tab = "products" | "lists" | "bills";

interface LinkRow {
  kind: "item" | "material" | "variation_material";
  id: string; // the price book item, or the material line
  supplier_item_id: string;
  supplier_qty: number;
  label: string;
  item_id: string;
}

async function fetchLinks(itemIds: string[]): Promise<LinkRow[]> {
  if (!itemIds.length) return [];
  const out: LinkRow[] = [];
  for (let i = 0; i < itemIds.length; i += 200) {
    const ids = itemIds.slice(i, i + 200);
    const [items, mats, vmats] = await Promise.all([
      supabase.from("price_book_items").select("id, description, supplier_item_id, supplier_qty").in("supplier_item_id", ids),
      supabase.from("price_book_item_materials").select("id, description, supplier_item_id, supplier_qty, price_book_item_id, price_book_items(description)").in("supplier_item_id", ids),
      supabase
        .from("price_book_item_variation_materials")
        .select("id, description, supplier_item_id, supplier_qty, price_book_item_variations(name, price_book_item_id, price_book_items(description))")
        .in("supplier_item_id", ids),
    ]);
    for (const r of (items.data ?? []) as any[]) out.push({ kind: "item", id: r.id, supplier_item_id: r.supplier_item_id, supplier_qty: Number(r.supplier_qty), label: `${r.description} (material cost)`, item_id: r.id });
    for (const r of (mats.data ?? []) as any[])
      out.push({ kind: "material", id: r.id, supplier_item_id: r.supplier_item_id, supplier_qty: Number(r.supplier_qty), label: `${r.price_book_items?.description ?? "Item"}: ${r.description}`, item_id: r.price_book_item_id });
    for (const r of (vmats.data ?? []) as any[]) {
      const v = r.price_book_item_variations;
      out.push({ kind: "variation_material", id: r.id, supplier_item_id: r.supplier_item_id, supplier_qty: Number(r.supplier_qty), label: `${v?.price_book_items?.description ?? "Item"} (${v?.name ?? "variation"}): ${r.description}`, item_id: v?.price_book_item_id });
    }
  }
  return out;
}

export default function SupplierDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const tab = (["products", "lists", "bills"] as Tab[]).includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "products";
  const [editing, setEditing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "changed" | "linked" | "discontinued">("all");
  const [linking, setLinking] = useState<SupplierItem | null>(null);

  const supplier = useQuery({
    queryKey: [...SUPPLIERS_KEY, id],
    queryFn: async () => {
      const { data, error } = await supabase.from("inventory_suppliers").select("*").eq("id", id!).single();
      if (error) throw error;
      return data as Supplier;
    },
  });
  const items = useQuery({
    queryKey: [...SUPPLIERS_KEY, id, "items"],
    queryFn: async () => {
      const all: SupplierItem[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("supplier_items").select("*").eq("supplier_id", id!).order("code").range(from, from + 999);
        if (error) throw error;
        all.push(...((data ?? []) as SupplierItem[]));
        if (!data || data.length < 1000) break;
      }
      return all;
    },
  });
  const links = useQuery({
    queryKey: [...SUPPLIERS_KEY, id, "links", items.data?.length ?? 0],
    queryFn: () => fetchLinks((items.data ?? []).map((i) => i.id)),
    enabled: !!items.data,
  });
  const linksByItem = useMemo(() => {
    const m = new Map<string, LinkRow[]>();
    for (const l of links.data ?? []) m.set(l.supplier_item_id, [...(m.get(l.supplier_item_id) ?? []), l]);
    return m;
  }, [links.data]);

  const s = supplier.data;
  const q = search.trim().toLowerCase();
  const recentChange = (i: SupplierItem) => !!i.cost_changed_at && Date.now() - new Date(i.cost_changed_at).getTime() < 60 * 86_400_000;
  const shown = (items.data ?? []).filter((i) => {
    if (filter === "changed" && !recentChange(i)) return false;
    if (filter === "linked" && !linksByItem.has(i.id)) return false;
    if (filter === "discontinued" ? !i.discontinued_at : filter !== "all" && i.discontinued_at) return false;
    return !q || i.code.toLowerCase().includes(q) || i.description.toLowerCase().includes(q);
  });

  if (supplier.error) return <p className="p-6" style={danger}>{getErrorMessage(supplier.error, "Couldn't load the supplier")}</p>;
  if (!s) return null;

  return (
    <div className="mx-auto max-w-6xl p-6" style={{ fontFamily: "var(--jms-font)" }}>
      <p className="mb-1" style={muted}>
        <Link to="/price-book/suppliers" className="hover:underline" style={{ color: "var(--jms-accent)" }}>
          ‹ Suppliers
        </Link>
      </p>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{s.name}</PageTitle>
        <div className="flex gap-2">
          <ThemedButton variant="secondary" onClick={() => setEditing(true)}>
            Edit details
          </ThemedButton>
          <ThemedButton onClick={() => setImporting(true)} disabled={!items.data} data-testid="upload-price-list">
            ⬆ Upload price list
          </ThemedButton>
        </div>
      </div>
      <p className="mb-5" style={muted}>
        {[
          s.account_number && `Account ${s.account_number}`,
          s.abn && `ABN ${s.abn}`,
          s.email,
          s.phone,
          s.bill_from_emails.length ? `Bills from ${s.bill_from_emails.join(", ")}` : null,
          s.price_list_updated_at ? `Prices updated ${fmtDate(s.price_list_updated_at)}` : "No price list yet",
          !s.is_active && "No longer used",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>

      <Tabs
        tabs={[
          ["products", `Products${items.data ? ` · ${items.data.filter((i) => !i.discontinued_at).length}` : ""}`],
          ["lists", "Price lists"],
          ["bills", "Bills"],
        ]}
        value={tab}
        onChange={(t) => setParams(t === "products" ? {} : { tab: t }, { replace: true })}
      />

      {tab === "products" ? (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code or description" className={`${inputClass} max-w-xs`} style={inputStyle} aria-label="Search products" />
            {(
              [
                ["all", "All"],
                ["changed", "Price changed (60 days)"],
                ["linked", "In your price book"],
                ["discontinued", "Discontinued"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className="rounded-full px-3 py-1 font-semibold"
                style={{ border: "1px solid var(--jms-accent)", backgroundColor: filter === k ? "var(--jms-accent)" : "transparent", color: filter === k ? "var(--jms-bg)" : "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
              >
                {label}
              </button>
            ))}
          </div>
          {items.data && !items.data.length ? <p style={body}>No products yet. Upload {s.name}'s price list to bring them in.</p> : null}
          {shown.length ? (
            <div className="overflow-hidden rounded" style={panel}>
              <table className="w-full" style={body}>
                <thead style={muted}>
                  <tr className="uppercase">
                    <th className="px-3 py-2 text-left">Code</th>
                    <th className="px-3 py-2 text-left">Description</th>
                    <th className="px-3 py-2 text-left">Unit</th>
                    <th className="px-3 py-2 text-right">Cost (ex GST)</th>
                    <th className="px-3 py-2 text-right">Was</th>
                    <th className="px-3 py-2 text-left">In your price book</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.slice(0, 300).map((i) => {
                    const l = linksByItem.get(i.id) ?? [];
                    const change = i.previous_cost_cents && recentChange(i) ? ((i.cost_cents - i.previous_cost_cents) / i.previous_cost_cents) * 100 : null;
                    return (
                      <tr key={i.id} style={{ borderTop: "1px solid var(--jms-border)", opacity: i.discontinued_at ? 0.5 : 1 }} data-testid="product-row">
                        <td className="px-3 py-1.5 font-semibold">{i.code}</td>
                        <td className="px-3 py-1.5">
                          {i.description}
                          {i.discontinued_at ? <span style={{ ...muted, color: "var(--jms-warning)" }}> · discontinued</span> : null}
                        </td>
                        <td className="px-3 py-1.5" style={muted}>
                          {i.unit}
                        </td>
                        <td className="px-3 py-1.5 text-right">{money(i.cost_cents)}</td>
                        <td className="px-3 py-1.5 text-right" style={muted}>
                          {change !== null ? (
                            <span style={{ color: change > 0 ? "var(--jms-danger)" : "var(--jms-accent)" }} title={`Changed ${fmtDate(i.cost_changed_at)}`}>
                              {money(i.previous_cost_cents)} ({change > 0 ? "+" : ""}
                              {change.toFixed(1)}%)
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-1.5" style={{ fontSize: "var(--jms-font-label)" }}>
                          {l.map((x) => (
                            <Link key={x.id} to={`/price-book/items/${x.item_id}`} className="mr-2 block hover:underline" style={{ color: "var(--jms-accent)" }}>
                              {x.label}
                              {x.supplier_qty !== 1 ? ` ×${x.supplier_qty}` : ""}
                            </Link>
                          ))}
                          <button type="button" onClick={() => setLinking(i)} className="font-semibold hover:underline" style={{ color: "var(--jms-text-muted)" }}>
                            + Link
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {shown.length > 300 ? <p className="px-3 py-2" style={muted}>Showing 300 of {shown.length}. Search to narrow it down.</p> : null}
            </div>
          ) : null}
        </>
      ) : null}
      {tab === "lists" ? <PriceListHistory supplierId={s.id} /> : null}
      {tab === "bills" ? <SupplierBills supplierId={s.id} /> : null}

      {editing ? <SupplierForm supplier={s} onClose={() => setEditing(false)} /> : null}
      {importing && items.data ? <PriceListImport supplier={s} existing={items.data} onClose={() => setImporting(false)} /> : null}
      {linking ? <LinkModal item={linking} existing={linksByItem.get(linking.id) ?? []} onClose={() => setLinking(null)} /> : null}
    </div>
  );
}

function PriceListHistory({ supplierId }: { supplierId: string }) {
  const lists = useQuery({
    queryKey: [...SUPPLIERS_KEY, supplierId, "lists"],
    queryFn: async () => {
      const { data, error } = await supabase.from("supplier_price_lists").select("*").eq("supplier_id", supplierId).order("uploaded_at", { ascending: false });
      if (error) throw error;
      return data as SupplierPriceList[];
    },
  });
  const open = async (path: string) => {
    const { data } = await supabase.storage.from("job-files").createSignedUrl(path, 300);
    if (data) window.open(data.signedUrl, "_blank", "noopener");
  };
  if (lists.data && !lists.data.length) return <p style={body}>No price lists uploaded yet.</p>;
  return (
    <div className="overflow-hidden rounded" style={panel}>
      {(lists.data ?? []).map((l, i) => (
        <div key={l.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2.5" style={{ borderTop: i ? "1px solid var(--jms-border)" : undefined }}>
          <span className="w-44" style={body}>
            {new Date(l.uploaded_at).toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
          </span>
          <span className="flex-1" style={muted}>
            {l.row_count} prices: {l.new_count} new, {l.changed_count} changed, {l.discontinued_count} discontinued · {l.price_book_updates} price book update
            {l.price_book_updates === 1 ? "" : "s"}
          </span>
          {l.storage_path ? (
            <button type="button" onClick={() => void open(l.storage_path!)} className="hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
              📄 {l.file_name ?? "File"}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function SupplierBills({ supplierId }: { supplierId: string }) {
  const bills = useQuery({
    queryKey: ["bills", "supplier", supplierId],
    queryFn: async () => {
      const { data, error } = await supabase.from("supplier_bills").select("*").eq("supplier_id", supplierId).order("bill_date", { ascending: false, nullsFirst: true }).limit(200);
      if (error) throw error;
      return data as SupplierBill[];
    },
  });
  if (bills.data && !bills.data.length) return <p style={body}>No bills from this supplier yet.</p>;
  return (
    <div className="overflow-hidden rounded" style={panel}>
      {(bills.data ?? []).map((b, i) => (
        <Link key={b.id} to={`/bills/${b.id}`} className="flex flex-wrap gap-x-6 px-4 py-2.5 hover:opacity-90" style={{ borderTop: i ? "1px solid var(--jms-border)" : undefined }}>
          <span className="w-28" style={body}>
            {b.bill_number ?? "(no number)"}
          </span>
          <span className="w-28" style={muted}>
            {fmtDate(b.bill_date)}
          </span>
          <span className="w-28 text-right" style={body}>
            {money(b.total_cents)}
          </span>
          <span style={muted}>{b.paid_at ? "Paid" : b.xero_bill_id ? "In Xero" : b.status === "approved" ? "Approved" : "To check"}</span>
        </Link>
      ))}
    </div>
  );
}

// Make a price book item (its material cost) or one of its material lines
// follow this product's price.
function LinkModal({ item, existing, onClose }: { item: SupplierItem; existing: LinkRow[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState(item.description.split(/\s+/).slice(0, 2).join(" "));
  const [qty, setQty] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const results = useQuery({
    queryKey: ["link-search", search],
    queryFn: async () => {
      const term = search.trim();
      if (term.length < 2) return [];
      const { data, error: e } = await supabase
        .from("price_book_items")
        .select("id, description, pricing_model, material_cost_cents, supplier_item_id, price_book_item_materials(id, description, quantity, unit_cost_cents, supplier_item_id)")
        .ilike("description", `%${term.replace(/[%_]/g, "")}%`)
        .order("description")
        .limit(20);
      if (e) throw e;
      return data as any[];
    },
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: SUPPLIERS_KEY });
  const link = useMutation({
    mutationFn: async (target: { table: "price_book_items" | "price_book_item_materials"; id: string } | { newMaterialFor: string; position: number }) => {
      const factor = Number(qty);
      if (!(factor > 0)) throw new Error("The quantity should be more than 0.");
      if ("newMaterialFor" in target) {
        const { data: parent } = await supabase.from("price_book_items").select("tenant_id").eq("id", target.newMaterialFor).single();
        const { error: e } = await supabase.from("price_book_item_materials").insert({
          tenant_id: parent!.tenant_id,
          price_book_item_id: target.newMaterialFor,
          description: item.description,
          quantity: 1,
          unit_cost_cents: item.cost_cents,
          sort_order: target.position,
          supplier_item_id: item.id,
          supplier_qty: factor,
        });
        if (e) throw e;
      } else {
        const { error: e } = await supabase.from(target.table).update({ supplier_item_id: item.id, supplier_qty: factor }).eq("id", target.id);
        if (e) throw e;
      }
    },
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError: (e) => setError(getErrorMessage(e, "Couldn't link it")),
  });
  const unlink = useMutation({
    mutationFn: async (l: LinkRow) => {
      const table = l.kind === "item" ? "price_book_items" : l.kind === "material" ? "price_book_item_materials" : "price_book_item_variation_materials";
      const { error: e } = await supabase.from(table).update({ supplier_item_id: null }).eq("id", l.id);
      if (e) throw e;
    },
    onSuccess: refresh,
    onError: (e) => setError(getErrorMessage(e, "Couldn't unlink it")),
  });
  const factor = Number(qty) > 0 ? Number(qty) : 1;

  return (
    <ThemedModal open onClose={onClose} title={`Link ${item.code}`}>
      <div className="space-y-3" data-testid="link-modal">
        <p style={body}>
          {item.description} · {money(item.cost_cents)}
          {item.unit ? ` per ${item.unit}` : ""}
        </p>
        {existing.length ? (
          <div>
            <p className="uppercase tracking-wide" style={muted}>
              Already linked
            </p>
            {existing.map((l) => (
              <p key={l.id} style={body}>
                {l.label} ×{l.supplier_qty}{" "}
                <button type="button" onClick={() => unlink.mutate(l)} className="hover:underline" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-label)" }}>
                  Unlink
                </button>
              </p>
            ))}
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
          <div>
            <label className="mb-1 block uppercase tracking-wide" style={muted} htmlFor="link-search">
              Find a price book item
            </label>
            <input id="link-search" value={search} onChange={(e) => setSearch(e.target.value)} className={inputClass} style={inputStyle} />
          </div>
          <div>
            <label className="mb-1 block uppercase tracking-wide" style={muted} htmlFor="link-qty">
              Their units in yours
            </label>
            <input id="link-qty" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" className={inputClass} style={inputStyle} />
          </div>
        </div>
        <p style={muted}>
          Your cost will be {money(Math.round(item.cost_cents * factor))}. Use 6 if they sell per metre and yours is a 6m length, or 0.1 for one from a box of 10.
        </p>
        <div className="max-h-72 space-y-2 overflow-y-auto">
          {(results.data ?? []).map((p) => (
            <div key={p.id} className="rounded p-2" style={{ border: "1px solid var(--jms-border)" }}>
              <p className="font-semibold" style={body}>
                {p.description}
              </p>
              {p.pricing_model === "itemized" ? (
                <div className="mt-1 space-y-1">
                  {(p.price_book_item_materials ?? []).map((m: any) => (
                    <div key={m.id} className="flex items-center justify-between gap-2" style={muted}>
                      <span>
                        {m.description} · {money(m.unit_cost_cents)}
                        {m.supplier_item_id ? " · linked" : ""}
                      </span>
                      <button type="button" onClick={() => link.mutate({ table: "price_book_item_materials", id: m.id })} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)" }}>
                        Use for this material
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => link.mutate({ newMaterialFor: p.id, position: (p.price_book_item_materials ?? []).length })}
                    className="font-semibold hover:underline"
                    style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
                  >
                    + Add as a material line
                  </button>
                </div>
              ) : (
                <div className="mt-1 flex items-center justify-between" style={muted}>
                  <span>
                    Material cost {money(p.material_cost_cents)}
                    {p.supplier_item_id ? " · linked to another product" : ""}
                  </span>
                  <button type="button" onClick={() => link.mutate({ table: "price_book_items", id: p.id })} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)" }} data-testid="use-as-material-cost">
                    Use as material cost
                  </button>
                </div>
              )}
            </div>
          ))}
          {results.data && !results.data.length && search.trim().length >= 2 ? <p style={muted}>No price book items match.</p> : null}
        </div>
        {error ? <p style={danger}>{error}</p> : null}
      </div>
    </ThemedModal>
  );
}
