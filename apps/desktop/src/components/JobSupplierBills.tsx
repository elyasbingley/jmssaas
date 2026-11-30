import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { ThemedPanel } from "./theme/ThemedPanel";

// The job's supplier bill lines (Bills): what was actually spent on
// materials for this job, bill by bill. Approved bills count in Job
// Costing; bills still to check are shown but marked.

interface Row {
  id: string;
  description: string;
  quantity: number;
  line_total_cents: number;
  supplier_bills: { id: string; bill_number: string | null; bill_date: string | null; status: string; supplier_name: string | null; inventory_suppliers: { name: string } | null };
}

const money = (c: number) => `$${(c / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function JobSupplierBills({ jobId }: { jobId: string }) {
  const { data } = useQuery({
    queryKey: ["bills", "job", jobId],
    queryFn: async () => {
      const { data: rows, error } = await supabase
        .from("supplier_bill_lines")
        .select("id, description, quantity, line_total_cents, supplier_bills!inner(id, bill_number, bill_date, status, supplier_name, inventory_suppliers(name))")
        .eq("job_card_id", jobId)
        .order("sort_order");
      if (error) throw error;
      return (rows ?? []) as unknown as Row[];
    },
  });
  const rows = data ?? [];
  const bills = new Map<string, { bill: Row["supplier_bills"]; lines: Row[] }>();
  for (const r of rows) {
    const b = bills.get(r.supplier_bills.id) ?? { bill: r.supplier_bills, lines: [] };
    b.lines.push(r);
    bills.set(r.supplier_bills.id, b);
  }
  const approved = rows.filter((r) => r.supplier_bills.status === "approved").reduce((s, r) => s + Number(r.line_total_cents), 0);
  const pending = rows.filter((r) => r.supplier_bills.status !== "approved").reduce((s, r) => s + Number(r.line_total_cents), 0);
  const muted = { color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" } as const;

  return (
    <ThemedPanel
      title="Supplier bills"
      actions={
        <Link to="/bills" className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
          + Add a bill
        </Link>
      }
    >
      {!rows.length ? (
        <p style={{ color: "var(--jms-text-muted)", fontSize: "var(--jms-font-body)" }}>No supplier bills on this job yet.</p>
      ) : (
        <div className="space-y-3" data-testid="job-bills">
          {[...bills.values()].map(({ bill, lines }) => (
            <div key={bill.id}>
              <Link to={`/bills/${bill.id}`} className="flex justify-between font-semibold hover:underline" style={{ color: "var(--jms-text)", fontSize: "var(--jms-font-body)" }}>
                <span>
                  {bill.inventory_suppliers?.name ?? bill.supplier_name ?? "Supplier"} {bill.bill_number ? `· ${bill.bill_number}` : ""}
                  {bill.status !== "approved" ? <span style={{ color: "var(--jms-warning)", fontWeight: 400 }}> · to check</span> : null}
                </span>
                <span>{money(lines.reduce((s, l) => s + Number(l.line_total_cents), 0))}</span>
              </Link>
              {lines.map((l) => (
                <p key={l.id} className="flex justify-between" style={muted}>
                  <span>
                    {Number(l.quantity) !== 1 ? `${Number(l.quantity)} × ` : ""}
                    {l.description}
                  </span>
                  <span>{money(Number(l.line_total_cents))}</span>
                </p>
              ))}
            </div>
          ))}
          <p className="flex justify-between pt-2 font-bold" style={{ borderTop: "1px solid var(--jms-border)", color: "var(--jms-accent)", fontSize: "var(--jms-font-body)" }}>
            <span>Materials spent (ex GST)</span>
            <span>{money(approved)}</span>
          </p>
          {pending ? <p style={{ ...muted, color: "var(--jms-warning)" }}>Plus {money(pending)} on bills still to check.</p> : null}
        </div>
      )}
    </ThemedPanel>
  );
}
