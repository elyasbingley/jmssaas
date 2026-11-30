import { useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupplierBill } from "@jmssaas/shared";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth-context";
import { getErrorMessage } from "../../lib/errors";
import { functionErrorMessage } from "../../lib/marketing-photo";
import { ThemedButton } from "../../components/theme/ThemedButton";
import { body, danger, fileToBase64, fmtDate, money, muted, PageTitle, panel, Tabs } from "../suppliers/ui";

// Bills: supplier bills to check, cost to jobs and send to Xero. They come
// from an upload here (PDFs or photos, read by Claude), "Snap a supplier
// bill" on a job on the phone, an email to the bills address, or typed in.

type Tab = "check" | "approved" | "xero" | "all";
export const BILLS_KEY = ["bills"];

export function billState(b: SupplierBill): { label: string; colour: string } {
  if (b.status === "reading") return { label: "Reading...", colour: "var(--jms-text-muted)" };
  if (b.status === "needs_review") return { label: b.read_error ? "Couldn't read" : "To check", colour: b.read_error ? "var(--jms-danger)" : "var(--jms-warning)" };
  if (b.paid_at) return { label: "Paid", colour: "var(--jms-accent)" };
  if (b.xero_bill_id) return { label: `In Xero${b.xero_status ? ` (${b.xero_status.toLowerCase()})` : ""}`, colour: "var(--jms-accent)" };
  if (b.xero_error) return { label: "Xero error", colour: "var(--jms-danger)" };
  return { label: "Approved", colour: "var(--jms-accent)" };
}

export default function BillsPage() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = (["check", "approved", "xero", "all"] as Tab[]).includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "check";
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);

  const bills = useQuery({
    queryKey: BILLS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("supplier_bills")
        .select("*, inventory_suppliers(name), supplier_bill_lines(job_card_id, job_cards(number))")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return data as (SupplierBill & { inventory_suppliers: { name: string } | null; supplier_bill_lines: { job_card_id: string | null; job_cards: { number: string | null } | null }[] })[];
    },
    // Bills being read in the background (emailed in) finish on their own.
    refetchInterval: (q) => ((q.state.data ?? []).some((b) => b.status === "reading") ? 4000 : false),
  });
  const tenant = useQuery({
    queryKey: ["tenant-inbox"],
    queryFn: async () => {
      const { data } = await supabase.from("tenants").select("inbox_local_part").eq("id", profile!.tenant_id).maybeSingle();
      return data as { inbox_local_part: string | null } | null;
    },
    enabled: !!profile,
  });
  const domain = import.meta.env.VITE_INBOX_DOMAIN as string | undefined;
  const billsAddress = tenant.data?.inbox_local_part && domain ? `${tenant.data.inbox_local_part}-bills@${domain}` : null;

  const upload = async (files: File[]) => {
    setUploadErrors([]);
    const errors: string[] = [];
    let last: string | null = null;
    for (let i = 0; i < files.length; i++) {
      const f = files[i]!;
      setProgress(`Reading ${i + 1} of ${files.length}: ${f.name}`);
      try {
        const { data, error } = await supabase.functions.invoke("supplier-bill-read", {
          body: { file_base64: await fileToBase64(f), file_name: f.name, mime_type: f.type || null },
        });
        if (error) throw new Error(await functionErrorMessage(error, "Couldn't read it"));
        last = (data as { bill_id: string }).bill_id;
      } catch (e) {
        errors.push(`${f.name}: ${getErrorMessage(e, "Couldn't read it")}`);
      }
      void queryClient.invalidateQueries({ queryKey: BILLS_KEY });
    }
    setProgress(null);
    setUploadErrors(errors);
    if (files.length === 1 && last) navigate(`/bills/${last}`);
  };

  const manual = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from("supplier_bills").insert({ tenant_id: profile!.tenant_id, source: "manual", status: "needs_review", created_by: profile!.id }).select("id").single();
      if (error) throw error;
      return data.id as string;
    },
    onSuccess: (id) => navigate(`/bills/${id}`),
  });

  const all = bills.data ?? [];
  const list = all.filter((b) =>
    tab === "check" ? b.status !== "approved" : tab === "approved" ? b.status === "approved" && !b.xero_bill_id : tab === "xero" ? !!b.xero_bill_id : true
  );
  const toCheck = all.filter((b) => b.status !== "approved").length;

  return (
    <div
      className="mx-auto max-w-6xl p-6"
      style={{ fontFamily: "var(--jms-font)" }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const files = [...e.dataTransfer.files].filter((f) => /pdf|image/.test(f.type) || /\.(pdf|jpe?g|png|webp)$/i.test(f.name));
        if (files.length) void upload(files);
      }}
    >
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Supplier bills</PageTitle>
        <div className="flex flex-wrap gap-2">
          <Link to="/price-book/suppliers" className="self-center hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
            Suppliers
          </Link>
          <ThemedButton variant="secondary" onClick={() => manual.mutate()} disabled={manual.isPending}>
            Type one in
          </ThemedButton>
          <ThemedButton onClick={() => fileInput.current?.click()} disabled={!!progress} data-testid="upload-bills">
            ⬆ Upload bills
          </ThemedButton>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) void upload(files);
            }}
            aria-label="Bill files"
          />
        </div>
      </div>
      <p className="mb-4 max-w-3xl" style={muted}>
        Upload PDFs or photos (or drop them here) and Claude fills in the supplier, lines and totals for you to check. Each line is costed to a job; approved bills count
        in Job Costing and can go to Xero.{" "}
        {billsAddress ? (
          <>
            Suppliers can also email bills to <strong style={{ color: "var(--jms-text)" }}>{billsAddress}</strong>, and techs can snap one on a job on the phone.
          </>
        ) : (
          "Techs can also snap one on a job on the phone."
        )}
      </p>

      {dragging ? (
        <div className="mb-4 rounded p-6 text-center" style={{ border: "2px dashed var(--jms-accent)", color: "var(--jms-accent)" }}>
          Drop bills to upload
        </div>
      ) : null}
      {progress ? <p className="mb-3" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>{progress} (about 20 seconds each)</p> : null}
      {uploadErrors.map((e, i) => (
        <p key={i} className="mb-1" style={danger}>
          {e}
        </p>
      ))}
      {bills.error ? <p style={danger}>{getErrorMessage(bills.error, "Couldn't load bills")}</p> : null}

      <Tabs
        tabs={[
          ["check", `To check${toCheck ? ` · ${toCheck}` : ""}`],
          ["approved", "Approved"],
          ["xero", "In Xero"],
          ["all", "All"],
        ]}
        value={tab}
        onChange={(t) => setParams(t === "check" ? {} : { tab: t }, { replace: true })}
      />
      {bills.data && !list.length ? <p style={body}>{tab === "check" ? "Nothing to check." : "None yet."}</p> : null}
      {list.length ? (
        <div className="overflow-hidden rounded" style={panel}>
          {list.map((b, i) => {
            const st = billState(b);
            const jobs = [...new Set(b.supplier_bill_lines.map((l) => l.job_cards?.number).filter(Boolean))];
            const unassigned = b.supplier_bill_lines.some((l) => !l.job_card_id);
            return (
              <Link
                key={b.id}
                to={`/bills/${b.id}`}
                className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2.5 hover:opacity-90"
                style={{ borderTop: i ? "1px solid var(--jms-border)" : undefined }}
                data-testid="bill-row"
              >
                <span className="min-w-[180px] flex-1 font-semibold" style={body}>
                  {b.inventory_suppliers?.name ?? b.supplier_name ?? (b.status === "reading" ? b.file_name : "Unknown supplier")}
                  {b.concerns.length && b.status !== "approved" ? <span style={{ color: "var(--jms-warning)" }}> ⚠</span> : null}
                </span>
                <span className="w-28" style={muted}>
                  {b.bill_number ?? ""}
                </span>
                <span className="w-28" style={muted}>
                  {fmtDate(b.bill_date)}
                </span>
                <span className="w-28 text-right" style={body}>
                  {b.status === "reading" ? "" : money(b.total_cents)}
                </span>
                <span className="w-36" style={muted}>
                  {jobs.join(", ")}
                  {unassigned && b.status !== "reading" ? <span style={{ color: "var(--jms-warning)" }}>{jobs.length ? " +" : ""} no job</span> : null}
                </span>
                <span className="w-36 font-semibold" style={{ color: st.colour, fontSize: "var(--jms-font-label)" }}>
                  {st.label}
                </span>
                <span className="w-14" style={muted}>
                  {b.source === "phone" ? "📱" : b.source === "email" ? "✉" : b.source === "manual" ? "✍" : ""}
                </span>
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
