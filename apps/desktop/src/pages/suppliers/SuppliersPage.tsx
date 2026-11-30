import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Supplier } from "@jmssaas/shared";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth-context";
import { getErrorMessage } from "../../lib/errors";
import { ThemedButton } from "../../components/theme/ThemedButton";
import { ThemedModal } from "../../components/theme/ThemedModal";
import { body, danger, fmtDate, inputClass, inputStyle, muted, PageTitle, panel } from "./ui";

// Price Book > Suppliers: everyone you buy from. Each supplier keeps its
// price list (upload a new one to update your price book's costs), its
// catalogue, and its bills. Same list as Inventory's suppliers.

export const SUPPLIERS_KEY = ["suppliers"];

export default function SuppliersPage() {
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const suppliers = useQuery({
    queryKey: SUPPLIERS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase.from("inventory_suppliers").select("*").order("name");
      if (error) throw error;
      return data as Supplier[];
    },
  });
  const counts = useQuery({
    queryKey: [...SUPPLIERS_KEY, "item-counts"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("supplier_item_counts");
      if (error) return new Map<string, number>(); // older database: no counts
      return new Map(((data ?? []) as { supplier_id: string; items: number }[]).map((r) => [r.supplier_id, Number(r.items)]));
    },
  });
  const list = (suppliers.data ?? []).filter((s) => showInactive || s.is_active);

  return (
    <div className="mx-auto max-w-5xl p-6" style={{ fontFamily: "var(--jms-font)" }}>
      <p className="mb-1" style={muted}>
        <Link to="/price-book" className="hover:underline" style={{ color: "var(--jms-accent)" }}>
          ‹ Price Book
        </Link>
      </p>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Suppliers</PageTitle>
        <div className="flex gap-2">
          <ThemedButton variant="secondary" onClick={() => navigate("/bills")}>
            Supplier bills
          </ThemedButton>
          <ThemedButton onClick={() => setAdding(true)} data-testid="add-supplier">
            + Add supplier
          </ThemedButton>
        </div>
      </div>
      <p className="mb-5 max-w-3xl" style={muted}>
        Upload each supplier's price list (CSV, Excel or PDF). Price book items linked to their products follow their prices: upload the new list when prices change and
        your costs update, with your markup kept.
      </p>
      {suppliers.error ? <p style={danger}>{getErrorMessage(suppliers.error, "Couldn't load suppliers")}</p> : null}
      {suppliers.data && !list.length ? <p style={body}>No suppliers yet. Add the ones you buy from.</p> : null}
      <div className="overflow-hidden rounded" style={panel}>
        {list.map((s, i) => (
          <Link
            key={s.id}
            to={`/price-book/suppliers/${s.id}`}
            className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 hover:opacity-90"
            style={{ borderTop: i ? "1px solid var(--jms-border)" : undefined, opacity: s.is_active ? 1 : 0.55 }}
            data-testid="supplier-row"
          >
            <span className="min-w-[200px] flex-1 font-semibold" style={body}>
              {s.name}
              {s.account_number ? <span style={muted}> · acct {s.account_number}</span> : null}
            </span>
            <span className="w-40" style={muted}>
              {counts.data?.get(s.id) ? `${counts.data.get(s.id)} products` : "No price list"}
            </span>
            <span className="w-48" style={muted}>
              {s.price_list_updated_at ? `Prices updated ${fmtDate(s.price_list_updated_at)}` : ""}
            </span>
          </Link>
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2" style={muted}>
        <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} style={{ accentColor: "var(--jms-accent)" }} />
        Show suppliers you no longer use
      </label>
      {adding ? <SupplierForm onClose={() => setAdding(false)} onSaved={(id) => navigate(`/price-book/suppliers/${id}`)} /> : null}
    </div>
  );
}

/** Add or edit a supplier. */
export function SupplierForm({ supplier, onClose, onSaved }: { supplier?: Supplier; onClose: () => void; onSaved?: (id: string) => void }) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const [f, setF] = useState({
    name: supplier?.name ?? "",
    email: supplier?.email ?? "",
    phone: supplier?.phone ?? "",
    account_number: supplier?.account_number ?? "",
    abn: supplier?.abn ?? "",
    website: supplier?.website ?? "",
    bill_from_emails: (supplier?.bill_from_emails ?? []).join(", "),
    xero_account_code: supplier?.xero_account_code ?? "",
    notes: supplier?.notes ?? "",
    is_active: supplier?.is_active ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useMutation({
    mutationFn: async () => {
      if (!profile) throw new Error("Not signed in");
      if (!f.name.trim()) throw new Error("Give the supplier a name.");
      const emails = f.bill_from_emails
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      const bad = emails.find((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
      if (bad) throw new Error(`"${bad}" isn't an email address.`);
      const row = {
        name: f.name.trim(),
        email: f.email.trim() || null,
        phone: f.phone.trim() || null,
        account_number: f.account_number.trim() || null,
        abn: f.abn.trim() || null,
        website: f.website.trim() || null,
        bill_from_emails: emails,
        xero_account_code: f.xero_account_code.trim() || null,
        notes: f.notes.trim() || null,
        is_active: f.is_active,
      };
      if (supplier) {
        const { error: e } = await supabase.from("inventory_suppliers").update(row).eq("id", supplier.id);
        if (e) throw e;
        return supplier.id;
      }
      const { data, error: e } = await supabase.from("inventory_suppliers").insert({ ...row, tenant_id: profile.tenant_id }).select("id").single();
      if (e) throw e;
      return data.id as string;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: SUPPLIERS_KEY });
      onSaved?.(id);
      onClose();
    },
    onError: (e) => setError(getErrorMessage(e, "Couldn't save the supplier")),
  });
  const input = (k: keyof typeof f, label: string, placeholder?: string) => (
    <div>
      <label className="mb-1 block uppercase tracking-wide" style={muted} htmlFor={`sup-${k}`}>
        {label}
      </label>
      <input id={`sup-${k}`} value={String(f[k])} onChange={set(k)} placeholder={placeholder} className={inputClass} style={inputStyle} />
    </div>
  );
  return (
    <ThemedModal open onClose={onClose} title={supplier ? "Edit supplier" : "Add supplier"}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          save.mutate();
        }}
        data-testid="supplier-form"
      >
        {input("name", "Name", "e.g. Reece Plumbing")}
        <div className="grid gap-3 sm:grid-cols-2">
          {input("account_number", "Your account number")}
          {input("abn", "ABN")}
          {input("email", "Email")}
          {input("phone", "Phone")}
        </div>
        {input("bill_from_emails", "Bills come from (emails, comma separated)", "e.g. accounts@reece.com.au")}
        <div className="grid gap-3 sm:grid-cols-2">
          {input("xero_account_code", "Xero account for bills", "default from Settings")}
          {input("website", "Website")}
        </div>
        <div>
          <label className="mb-1 block uppercase tracking-wide" style={muted} htmlFor="sup-notes">
            Notes
          </label>
          <textarea id="sup-notes" value={f.notes} onChange={set("notes")} rows={2} className={inputClass} style={inputStyle} />
        </div>
        {supplier ? (
          <label className="flex items-center gap-2" style={body}>
            <input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} style={{ accentColor: "var(--jms-accent)" }} />
            Still buying from them
          </label>
        ) : null}
        {error ? <p style={danger}>{error}</p> : null}
        <div className="flex gap-3">
          <ThemedButton type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving..." : "Save"}
          </ThemedButton>
          <ThemedButton type="button" variant="secondary" onClick={onClose}>
            Cancel
          </ThemedButton>
        </div>
      </form>
    </ThemedModal>
  );
}
