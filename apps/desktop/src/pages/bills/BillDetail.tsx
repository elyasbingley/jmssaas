import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { billTotalsProblems, type Supplier, type SupplierBill, type SupplierBillLine } from "@jmssaas/shared";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth-context";
import { getErrorMessage } from "../../lib/errors";
import { functionErrorMessage } from "../../lib/marketing-photo";
import { ThemedButton } from "../../components/theme/ThemedButton";
import { body, danger, inputClass, inputStyle, money, muted, panel, warning } from "../suppliers/ui";
import { billState, BILLS_KEY } from "./BillsPage";

// One supplier bill: the bill itself beside what was read from it. Check
// the supplier, number, dates and lines, cost each line to a job, approve
// it (it then counts in Job Costing), and send it to Xero.

interface LineDraft {
  key: string;
  code: string;
  description: string;
  quantity: string;
  unit: string; // unit cost, dollars ex GST
  total: string; // line total, dollars ex GST
  gst: boolean;
  job: string; // job id or ""
  supplier_item_id: string | null;
}

const dollars = (cents: number) => (cents / 100).toFixed(2);
const toCents = (s: string) => {
  const n = Number(String(s).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};

export default function BillDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const queryClient = useQueryClient();

  const bill = useQuery({
    queryKey: [...BILLS_KEY, id],
    queryFn: async () => {
      const { data, error } = await supabase.from("supplier_bills").select("*").eq("id", id!).single();
      if (error) throw error;
      return data as SupplierBill;
    },
    refetchInterval: (q) => (q.state.data?.status === "reading" ? 3000 : false),
  });
  const lines = useQuery({
    queryKey: [...BILLS_KEY, id, "lines", bill.data?.status],
    queryFn: async () => {
      const { data, error } = await supabase.from("supplier_bill_lines").select("*").eq("bill_id", id!).order("sort_order");
      if (error) throw error;
      return data as SupplierBillLine[];
    },
    enabled: !!bill.data && bill.data.status !== "reading",
  });
  const suppliers = useQuery({
    queryKey: ["suppliers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("inventory_suppliers").select("*").order("name");
      if (error) throw error;
      return data as Supplier[];
    },
  });
  const jobs = useQuery({
    queryKey: ["bill-jobs"],
    queryFn: async () => {
      const { data, error } = await supabase.from("job_cards").select("id, number, title").order("created_at", { ascending: false }).limit(1000);
      if (error) throw error;
      return data as { id: string; number: string | null; title: string }[];
    },
  });
  const xero = useQuery({
    queryKey: ["xero-status"],
    queryFn: async () => {
      const { data } = await supabase.rpc("get_xero_connection_status");
      return data as { connected?: boolean } | null;
    },
  });
  const fileUrl = useQuery({
    queryKey: [...BILLS_KEY, id, "file", bill.data?.storage_path],
    queryFn: async () => {
      const { data } = await supabase.storage.from("job-files").createSignedUrl(bill.data!.storage_path!, 3600);
      return data?.signedUrl ?? null;
    },
    enabled: !!bill.data?.storage_path,
    staleTime: 50 * 60_000,
  });

  const b = bill.data;
  const [form, setForm] = useState<{ supplier: string; number: string; date: string; due: string; reference: string; subtotal: string; gst: string; total: string; notes: string } | null>(null);
  const [draft, setDraft] = useState<LineDraft[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load the form once the bill (and its lines) are read.
  useEffect(() => {
    if (!b || b.status === "reading" || !lines.data || form) return;
    setForm({
      supplier: b.supplier_id ?? "",
      number: b.bill_number ?? "",
      date: b.bill_date ?? "",
      due: b.due_date ?? "",
      reference: b.reference ?? "",
      subtotal: dollars(b.subtotal_cents),
      gst: dollars(b.gst_cents),
      total: dollars(b.total_cents),
      notes: b.notes ?? "",
    });
    setDraft(
      lines.data.map((l) => ({
        key: l.id,
        code: l.code ?? "",
        description: l.description,
        quantity: String(Number(l.quantity)),
        unit: dollars(l.unit_cost_cents),
        total: dollars(l.line_total_cents),
        gst: l.gst_applicable,
        job: l.job_card_id ?? "",
        supplier_item_id: l.supplier_item_id,
      }))
    );
  }, [b, lines.data, form]);

  const locked = !!b && b.status === "approved";
  const inXero = !!b?.xero_bill_id;
  const problems = useMemo(() => {
    if (!form || !draft) return [];
    return billTotalsProblems(
      { subtotal_cents: toCents(form.subtotal), gst_cents: toCents(form.gst), total_cents: toCents(form.total) },
      draft.map((l) => ({ line_total_cents: toCents(l.total), gst_applicable: l.gst }))
    );
  }, [form, draft]);
  const noJob = (draft ?? []).filter((l) => !l.job).length;
  const duplicate = useQuery({
    queryKey: [...BILLS_KEY, id, "dup", form?.supplier, form?.number],
    queryFn: async () => {
      const { data } = await supabase.from("supplier_bills").select("id, created_at").eq("supplier_id", form!.supplier).ilike("bill_number", form!.number.trim()).neq("id", id!).limit(1);
      return data?.[0] ?? null;
    },
    enabled: !!form?.supplier && !!form?.number.trim(),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: BILLS_KEY });
  };

  const save = useMutation({
    mutationFn: async (opts: { approve?: boolean; unapprove?: boolean }) => {
      if (!b || !form || !draft || !profile) throw new Error("Not loaded yet");
      const rows = draft.map((l, i) => {
        const qty = Number(l.quantity);
        const total = toCents(l.total);
        const unit = toCents(l.unit);
        if (!l.description.trim()) throw new Error(`Line ${i + 1} needs a description.`);
        if (!Number.isFinite(qty) || qty === 0) throw new Error(`Line ${i + 1}'s quantity isn't a number.`);
        if (Number.isNaN(total) || Number.isNaN(unit)) throw new Error(`Line ${i + 1}'s amounts aren't numbers.`);
        return {
          tenant_id: b.tenant_id,
          bill_id: b.id,
          sort_order: i,
          code: l.code.trim() || null,
          description: l.description.trim(),
          quantity: qty,
          unit_cost_cents: unit,
          line_total_cents: total,
          gst_applicable: l.gst,
          job_card_id: l.job || null,
          supplier_item_id: l.supplier_item_id,
        };
      });
      const subtotal = toCents(form.subtotal);
      const gst = toCents(form.gst);
      const total = toCents(form.total);
      if ([subtotal, gst, total].some(Number.isNaN)) throw new Error("The totals aren't numbers.");
      if (opts.approve) {
        if (!form.supplier) throw new Error("Pick the supplier before approving.");
        if (!rows.length) throw new Error("Add at least one line before approving.");
        if (problems.length && !window.confirm(`The numbers don't add up:\n\n${problems.join("\n")}\n\nApprove anyway?`)) throw new Error("Not approved.");
      }
      const { error: e1 } = await supabase
        .from("supplier_bills")
        .update({
          supplier_id: form.supplier || null,
          bill_number: form.number.trim() || null,
          bill_date: form.date || null,
          due_date: form.due || null,
          reference: form.reference.trim() || null,
          subtotal_cents: subtotal,
          gst_cents: gst,
          total_cents: total,
          notes: form.notes.trim() || null,
          ...(opts.approve ? { status: "approved", approved_by: profile.id, approved_at: new Date().toISOString() } : {}),
          ...(opts.unapprove ? { status: "needs_review", approved_by: null, approved_at: null } : {}),
        })
        .eq("id", b.id);
      if (e1) throw e1;
      const { error: e2 } = await supabase.from("supplier_bill_lines").delete().eq("bill_id", b.id);
      if (e2) throw e2;
      if (rows.length) {
        const { error: e3 } = await supabase.from("supplier_bill_lines").insert(rows);
        if (e3) throw e3;
      }
      return opts;
    },
    onSuccess: (opts) => {
      setError(null);
      setMessage(opts.approve ? "Approved. It now counts in Job Costing." : opts.unapprove ? "Back to checking." : "Saved.");
      setForm(null); // reload from the database
      refresh();
    },
    onError: (e) => {
      setMessage(null);
      setError(getErrorMessage(e, "Couldn't save the bill"));
    },
  });
  const toXero = useMutation({
    mutationFn: async () => {
      const { data, error: e } = await supabase.functions.invoke("xero-sync", { body: { action: "push_bill", bill_id: id } });
      if (e) throw new Error(await functionErrorMessage(e, "Couldn't send it to Xero"));
      return data as { attachment_error: string | null; status: string };
    },
    onSuccess: (data) => {
      // A failed PDF attachment is saved on the bill and shown with it,
      // so it isn't repeated here.
      setError(null);
      setMessage(`Sent to Xero (${data.status.toLowerCase()})${data.attachment_error ? "" : ", with the bill attached"}.`);
      refresh();
    },
    onError: (e) => {
      setMessage(null);
      setError(getErrorMessage(e, "Couldn't send it to Xero"));
      refresh();
    },
  });
  const reread = useMutation({
    mutationFn: async () => {
      const { error: e } = await supabase.functions.invoke("supplier-bill-read", { body: { bill_id: id } });
      if (e) throw new Error(await functionErrorMessage(e, "Couldn't read it again"));
    },
    onSuccess: () => {
      setForm(null);
      refresh();
    },
    onError: (e) => setError(getErrorMessage(e, "Couldn't read it again")),
  });
  const remove = useMutation({
    mutationFn: async () => {
      if (b?.storage_path) await supabase.storage.from("job-files").remove([b.storage_path]);
      const { error: e } = await supabase.from("supplier_bills").delete().eq("id", id!);
      if (e) throw e;
    },
    onSuccess: () => {
      refresh();
      navigate("/bills");
    },
    onError: (e) => setError(getErrorMessage(e, "Couldn't delete it")),
  });
  const addSupplier = useMutation({
    mutationFn: async () => {
      const { data, error: e } = await supabase.from("inventory_suppliers").insert({ tenant_id: profile!.tenant_id, name: b!.supplier_name!.trim(), bill_from_emails: b!.from_email ? [b!.from_email.toLowerCase()] : [] }).select("id").single();
      if (e) throw e;
      return data.id as string;
    },
    onSuccess: (sid) => {
      setForm((f) => (f ? { ...f, supplier: sid } : f));
      void queryClient.invalidateQueries({ queryKey: ["suppliers"] });
    },
    onError: (e) => setError(getErrorMessage(e, "Couldn't add the supplier")),
  });

  if (bill.error) return <p className="p-6" style={danger}>{getErrorMessage(bill.error, "Couldn't load the bill")}</p>;
  if (!b) return null;
  const st = billState(b);
  const setLine = (i: number, patch: Partial<LineDraft>) =>
    setDraft((d) =>
      (d ?? []).map((l, j) => {
        if (j !== i) return l;
        const next = { ...l, ...patch };
        // Quantity or unit cost changed: work out the line total.
        if ((patch.quantity !== undefined || patch.unit !== undefined) && Number(next.quantity) && !Number.isNaN(toCents(next.unit))) {
          next.total = dollars(Math.round(Number(next.quantity) * toCents(next.unit)));
        }
        return next;
      })
    );
  const jobLabel = (j: { number: string | null; title: string }) => `${j.number ?? "—"} · ${j.title}`.slice(0, 60);
  const fromLines = () => {
    if (!draft || !form) return;
    const sub = draft.reduce((s, l) => s + (toCents(l.total) || 0), 0);
    const g = Math.round(draft.filter((l) => l.gst).reduce((s, l) => s + (toCents(l.total) || 0), 0) / 10);
    setForm({ ...form, subtotal: dollars(sub), gst: dollars(g), total: dollars(sub + g) });
  };

  return (
    <div className="p-6" style={{ fontFamily: "var(--jms-font)" }}>
      <p className="mb-1" style={muted}>
        <Link to="/bills" className="hover:underline" style={{ color: "var(--jms-accent)" }}>
          ‹ Bills
        </Link>
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h1 className="uppercase tracking-widest" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-title)" }}>
          {suppliers.data?.find((s) => s.id === b.supplier_id)?.name ?? b.supplier_name ?? "Supplier bill"} {b.bill_number ? `· ${b.bill_number}` : ""}
        </h1>
        <span className="rounded px-2 py-0.5 font-semibold" style={{ border: `1px solid ${st.colour}`, color: st.colour, fontSize: "var(--jms-font-label)" }} data-testid="bill-status">
          {st.label}
        </span>
        {b.source === "email" && b.from_email ? <span style={muted}>Emailed from {b.from_email}</span> : null}
        {b.source === "phone" ? <span style={muted}>Snapped on the phone</span> : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        {/* The bill itself */}
        <div className="rounded" style={{ ...panel, minHeight: 400 }}>
          {!b.storage_path ? (
            <p className="p-4" style={muted}>
              Typed in: no file.
            </p>
          ) : !fileUrl.data ? (
            <p className="p-4" style={muted}>
              Loading the bill...
            </p>
          ) : b.mime_type === "application/pdf" ? (
            <iframe src={fileUrl.data} title="Bill" className="h-[78vh] w-full rounded" />
          ) : (
            <a href={fileUrl.data} target="_blank" rel="noreferrer">
              <img src={fileUrl.data} alt="Bill" className="w-full rounded" />
            </a>
          )}
        </div>

        {/* What was read */}
        <div className="space-y-4">
          {b.status === "reading" ? <p style={body}>Claude is reading the bill. This takes about 20 seconds...</p> : null}
          {b.read_error ? (
            <p style={danger}>
              Couldn't read it: {b.read_error} Fill it in below, or{" "}
              <button type="button" className="underline" onClick={() => reread.mutate()} disabled={reread.isPending}>
                try again
              </button>
              .
            </p>
          ) : null}
          {b.concerns.length && !locked ? (
            <div className="space-y-1" data-testid="bill-concerns">
              {b.concerns.map((c, i) => (
                <p key={i} style={warning}>
                  ⚠ {c}
                </p>
              ))}
            </div>
          ) : null}
          {duplicate.data ? <p style={warning}>⚠ A bill from this supplier with number {form?.number} was already entered on {new Date(duplicate.data.created_at).toLocaleDateString("en-AU")}.</p> : null}

          {form && draft ? (
            <fieldset disabled={locked} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block uppercase tracking-wide" style={muted} htmlFor="bill-supplier">
                    Supplier
                  </label>
                  <div className="flex gap-2">
                    <select id="bill-supplier" value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} className={inputClass} style={inputStyle}>
                      <option value="">Pick a supplier</option>
                      {(suppliers.data ?? []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {!form.supplier && b.supplier_name ? (
                      <ThemedButton type="button" variant="secondary" onClick={() => addSupplier.mutate()} disabled={addSupplier.isPending}>
                        Add "{b.supplier_name.slice(0, 24)}"
                      </ThemedButton>
                    ) : null}
                  </div>
                </div>
                <Input label="Bill number" value={form.number} onChange={(v) => setForm({ ...form, number: v })} />
                <Input label="Order / job reference" value={form.reference} onChange={(v) => setForm({ ...form, reference: v })} />
                <Input label="Bill date" type="date" value={form.date} onChange={(v) => setForm({ ...form, date: v })} />
                <Input label="Due" type="date" value={form.due} onChange={(v) => setForm({ ...form, due: v })} />
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="uppercase tracking-wide" style={muted}>
                    Lines (ex GST)
                  </span>
                  <label className="flex items-center gap-2" style={muted}>
                    All lines to job
                    <select
                      value=""
                      onChange={(e) => e.target.value && setDraft(draft.map((l) => ({ ...l, job: e.target.value === "none" ? "" : e.target.value })))}
                      className="rounded border px-1 py-0.5"
                      style={inputStyle}
                      aria-label="All lines to job"
                    >
                      <option value="">Choose...</option>
                      <option value="none">No job (stock / overheads)</option>
                      {(jobs.data ?? []).map((j) => (
                        <option key={j.id} value={j.id}>
                          {jobLabel(j)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="overflow-x-auto rounded" style={panel}>
                  <table className="w-full" style={body}>
                    <thead style={muted}>
                      <tr className="uppercase">
                        <th className="px-2 py-1 text-left">Description</th>
                        <th className="w-16 px-2 py-1 text-right">Qty</th>
                        <th className="w-24 px-2 py-1 text-right">Each</th>
                        <th className="w-24 px-2 py-1 text-right">Total</th>
                        <th className="w-10 px-2 py-1">GST</th>
                        <th className="px-2 py-1 text-left">Job</th>
                        <th className="w-6" />
                      </tr>
                    </thead>
                    <tbody>
                      {draft.map((l, i) => (
                        <tr key={l.key} style={{ borderTop: "1px solid var(--jms-border)" }} data-testid="bill-line">
                          <td className="px-2 py-1">
                            <input value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} className={inputClass} style={inputStyle} aria-label={`Line ${i + 1} description`} />
                            {l.code ? <span style={muted}>{l.code}{l.supplier_item_id ? " · in price list" : ""}</span> : null}
                          </td>
                          <td className="px-2 py-1">
                            <input value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} className={`${inputClass} text-right`} style={inputStyle} aria-label={`Line ${i + 1} quantity`} />
                          </td>
                          <td className="px-2 py-1">
                            <input value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} className={`${inputClass} text-right`} style={inputStyle} aria-label={`Line ${i + 1} each`} />
                          </td>
                          <td className="px-2 py-1">
                            <input value={l.total} onChange={(e) => setLine(i, { total: e.target.value })} className={`${inputClass} text-right`} style={inputStyle} aria-label={`Line ${i + 1} total`} />
                          </td>
                          <td className="px-2 py-1 text-center">
                            <input type="checkbox" checked={l.gst} onChange={(e) => setLine(i, { gst: e.target.checked })} aria-label={`Line ${i + 1} GST`} style={{ accentColor: "var(--jms-accent)" }} />
                          </td>
                          <td className="px-2 py-1">
                            <select
                              value={l.job}
                              onChange={(e) => setLine(i, { job: e.target.value })}
                              className={inputClass}
                              style={{ ...inputStyle, borderColor: l.job ? "var(--jms-border)" : "var(--jms-warning)" }}
                              aria-label={`Line ${i + 1} job`}
                            >
                              <option value="">No job</option>
                              {(jobs.data ?? []).map((j) => (
                                <option key={j.id} value={j.id}>
                                  {jobLabel(j)}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-1">
                            <button type="button" onClick={() => setDraft(draft.filter((_, j) => j !== i))} aria-label={`Remove line ${i + 1}`} style={{ color: "var(--jms-danger)" }}>
                              ×
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button
                  type="button"
                  className="mt-1 font-semibold hover:underline"
                  style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}
                  onClick={() => setDraft([...draft, { key: crypto.randomUUID(), code: "", description: "", quantity: "1", unit: "0.00", total: "0.00", gst: true, job: draft.at(-1)?.job ?? "", supplier_item_id: null }])}
                >
                  + Add line
                </button>
                {noJob ? <p className="mt-1" style={muted}>{noJob} line{noJob === 1 ? " isn't" : "s aren't"} on a job (fine for stock or overheads).</p> : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Input label="Subtotal (ex GST)" value={form.subtotal} onChange={(v) => setForm({ ...form, subtotal: v })} />
                <Input label="GST" value={form.gst} onChange={(v) => setForm({ ...form, gst: v })} />
                <Input label="Total" value={form.total} onChange={(v) => setForm({ ...form, total: v })} />
              </div>
              {problems.length ? (
                <div className="space-y-1">
                  {problems.map((p, i) => (
                    <p key={i} style={warning}>
                      ⚠ {p}
                    </p>
                  ))}
                  <button type="button" onClick={fromLines} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
                    Work out the totals from the lines
                  </button>
                </div>
              ) : (
                <p style={{ ...muted, color: "var(--jms-accent)" }}>✓ The lines, GST and total add up.</p>
              )}
              <Input label="Notes" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} />
            </fieldset>
          ) : null}

          {message ? <p style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>{message}</p> : null}
          {error ? <p style={danger}>{error}</p> : null}
          {b.xero_error && !inXero ? <p style={danger}>Xero: {b.xero_error}</p> : null}
          {b.xero_attachment_error ? <p style={warning}>{b.xero_attachment_error}</p> : null}

          {form && draft ? (
            <div className="flex flex-wrap items-center gap-3">
              {!locked ? (
                <>
                  <ThemedButton onClick={() => save.mutate({ approve: true })} disabled={save.isPending} data-testid="approve-bill">
                    {save.isPending ? "Saving..." : "Approve"}
                  </ThemedButton>
                  <ThemedButton variant="secondary" onClick={() => save.mutate({})} disabled={save.isPending}>
                    Save for later
                  </ThemedButton>
                </>
              ) : (
                <>
                  {xero.data?.connected && (!inXero || ["DRAFT", "SUBMITTED"].includes(b.xero_status ?? "")) ? (
                    <ThemedButton onClick={() => toXero.mutate()} disabled={toXero.isPending} data-testid="send-to-xero">
                      {toXero.isPending ? "Sending..." : inXero ? "Update in Xero" : "Send to Xero"}
                    </ThemedButton>
                  ) : null}
                  {inXero ? (
                    <a href={`https://go.xero.com/AccountsPayable/View.aspx?InvoiceID=${b.xero_bill_id}`} target="_blank" rel="noreferrer" className="hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
                      Open in Xero ↗
                    </a>
                  ) : null}
                  {!inXero ? (
                    <ThemedButton variant="secondary" onClick={() => save.mutate({ unapprove: true })} disabled={save.isPending}>
                      Back to checking
                    </ThemedButton>
                  ) : null}
                  {!xero.data?.connected ? <span style={muted}>Connect Xero in Settings to send bills there.</span> : null}
                </>
              )}
              {!inXero ? (
                <button
                  type="button"
                  className="ml-auto hover:underline"
                  style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-label)" }}
                  onClick={() => window.confirm("Delete this bill and its file?") && remove.mutate()}
                >
                  Delete
                </button>
              ) : null}
            </div>
          ) : null}
          {locked ? <p style={muted}>Approved bills are locked. {inXero ? "It's in Xero, so change it there." : "Back to checking to change it."}</p> : null}
          <p style={muted}>Total {money(toCents(form?.total ?? "0") || b.total_cents)} inc GST</p>
        </div>
      </div>
    </div>
  );
}

function Input({ label, value, onChange, type }: { label: string; value: string; onChange: (v: string) => void; type?: string }) {
  const id = `bill-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <div>
      <label className="mb-1 block uppercase tracking-wide" style={muted} htmlFor={id}>
        {label}
      </label>
      <input id={id} type={type ?? "text"} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} style={inputStyle} />
    </div>
  );
}
