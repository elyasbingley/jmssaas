import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import readXlsxFile from "read-excel-file";
import {
  diffPriceList,
  guessPriceListColumns,
  parseDelimited,
  readPriceListRows,
  type PriceListColumns,
  type PriceListRow,
  type Supplier,
  type SupplierItem,
} from "@jmssaas/shared";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth-context";
import { getErrorMessage } from "../../lib/errors";
import { functionErrorMessage } from "../../lib/marketing-photo";
import { ThemedButton } from "../../components/theme/ThemedButton";
import { ThemedModal } from "../../components/theme/ThemedModal";
import { body, danger, fileToBase64, inputClass, inputStyle, money, muted, warning } from "./ui";
import { SUPPLIERS_KEY } from "./SuppliersPage";

// Upload a supplier's price list: CSV or Excel is read here (choose which
// columns are the code, description, unit and price - remembered for next
// time); a PDF is read by Claude (supplier-price-list-read). Then you see
// what would change - new products, price rises and drops, products no
// longer on the list - before applying it (supplier_price_list_apply).

type Step = "pick" | "columns" | "preview" | "done";

export function PriceListImport({ supplier, existing, onClose }: { supplier: Supplier; existing: SupplierItem[]; onClose: () => void }) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>("pick");
  const [file, setFile] = useState<File | null>(null);
  const [table, setTable] = useState<string[][]>([]);
  const [headerRow, setHeaderRow] = useState(0);
  const [columns, setColumns] = useState<Partial<PriceListColumns>>({});
  const [rows, setRows] = useState<PriceListRow[]>([]);
  const [skipped, setSkipped] = useState<{ row: number; reason: string }[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [fullList, setFullList] = useState(true);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, number> | null>(null);

  const diff = useMemo(() => diffPriceList(rows, existing), [rows, existing]);

  const pick = async (f: File) => {
    setError(null);
    setFile(f);
    setReading(true);
    try {
      const name = f.name.toLowerCase();
      if (name.endsWith(".pdf") || f.type === "application/pdf") {
        const { data, error: e } = await supabase.functions.invoke("supplier-price-list-read", { body: { file_base64: await fileToBase64(f) } });
        if (e) throw new Error(await functionErrorMessage(e, "Couldn't read the PDF"));
        const out = data as { rows: PriceListRow[]; prices_include_gst: boolean; concerns: string[] };
        if (!out.rows.length) throw new Error("No products with a code and a price were found in that PDF.");
        setRows(out.rows);
        setSkipped([]);
        setNotes([...(out.prices_include_gst ? ["The list's prices include GST, so they were divided by 1.1."] : []), ...out.concerns]);
        setStep("preview");
        return;
      }
      let cells: string[][];
      if (/\.(xlsx|xlsm)$/.test(name)) {
        const sheet = await readXlsxFile(f);
        cells = sheet.map((r) => r.map((c) => (c === null || c === undefined ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c))));
      } else if (/\.xls$/.test(name)) {
        throw new Error("That's an old Excel file (.xls). Open it in Excel and Save As .xlsx or CSV, then upload that.");
      } else {
        cells = parseDelimited(await f.text());
      }
      if (cells.length < 2) throw new Error("That file has no rows.");
      const guess = guessPriceListColumns(cells, supplier.price_list_columns);
      setTable(cells);
      setHeaderRow(guess.headerRow);
      setColumns({ includes_gst: supplier.price_list_columns?.includes_gst ?? false, ...guess.columns });
      setStep("columns");
    } catch (e) {
      setError(getErrorMessage(e, "Couldn't read that file"));
    } finally {
      setReading(false);
    }
  };

  const readColumns = () => {
    setError(null);
    try {
      const out = readPriceListRows(table, headerRow, columns as PriceListColumns);
      if (!out.rows.length) throw new Error("No rows had a code and a price. Check the columns.");
      setRows(out.rows);
      setSkipped(out.skipped);
      setNotes(columns.includes_gst ? ["Prices include GST, so they were divided by 1.1."] : []);
      setStep("preview");
    } catch (e) {
      setError(getErrorMessage(e, "Check the columns"));
    }
  };

  const apply = useMutation({
    mutationFn: async () => {
      if (!profile || !file) throw new Error("Not ready");
      // Keep the file with the list, for the record.
      const path = `${profile.tenant_id}/pricelist-${supplier.id}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]+/g, "_").slice(-80)}`;
      const up = await supabase.storage.from("job-files").upload(path, file, { contentType: file.type || undefined });
      const { data, error: e } = await supabase.rpc("supplier_price_list_apply", {
        p_supplier_id: supplier.id,
        p_rows: rows,
        p_full_list: fullList,
        p_storage_path: up.error ? null : path,
        p_file_name: file.name,
      });
      if (e) throw e;
      if (step !== "preview" || !table.length) return data;
      // Remember the columns for next time.
      await supabase.from("inventory_suppliers").update({ price_list_columns: columns }).eq("id", supplier.id);
      return data;
    },
    onSuccess: (data) => {
      setResult(data as Record<string, number>);
      setStep("done");
      void queryClient.invalidateQueries({ queryKey: SUPPLIERS_KEY });
    },
    onError: (e) => setError(getErrorMessage(e, "Couldn't apply the price list")),
  });

  const headers = table[headerRow]?.map((h) => h.trim()).filter(Boolean) ?? [];
  const select = (key: "code" | "description" | "unit" | "cost", label: string, optional = false) => (
    <div>
      <label className="mb-1 block uppercase tracking-wide" style={muted} htmlFor={`col-${key}`}>
        {label}
      </label>
      <select
        id={`col-${key}`}
        value={(columns[key] as string | undefined) ?? ""}
        onChange={(e) => setColumns({ ...columns, [key]: e.target.value || null })}
        className={inputClass}
        style={inputStyle}
      >
        <option value="">{optional ? "(none)" : "Choose a column"}</option>
        {headers.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <ThemedModal open onClose={onClose} title={`Price list: ${supplier.name}`}>
      <div className="space-y-4" data-testid="price-list-import">
        {step === "pick" ? (
          <>
            <p style={body}>Upload the supplier's latest price list. CSV and Excel (.xlsx) are best; a PDF is read by Claude, which suits shorter lists.</p>
            <input
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,.xlsm,.xls,.pdf"
              onChange={(e) => e.target.files?.[0] && void pick(e.target.files[0])}
              aria-label="Price list file"
              style={body}
              disabled={reading}
            />
            {reading ? <p style={muted}>{file?.name.toLowerCase().endsWith(".pdf") ? "Claude is reading the PDF (up to a couple of minutes for a long list)..." : "Reading..."}</p> : null}
          </>
        ) : null}

        {step === "columns" ? (
          <>
            <p style={body}>Which columns are which? Use the price you pay (nett or trade), not RRP.</p>
            <div>
              <label className="mb-1 block uppercase tracking-wide" style={muted} htmlFor="col-header">
                Headings are on row
              </label>
              <select id="col-header" value={headerRow} onChange={(e) => setHeaderRow(Number(e.target.value))} className={inputClass} style={inputStyle}>
                {table.slice(0, 15).map((r, i) => (
                  <option key={i} value={i}>
                    {i + 1}: {r.filter(Boolean).slice(0, 5).join(" | ").slice(0, 80)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {select("code", "Product code")}
              {select("cost", "Your price")}
              {select("description", "Description", true)}
              {select("unit", "Unit", true)}
            </div>
            <label className="flex items-center gap-2" style={body}>
              <input type="checkbox" checked={!!columns.includes_gst} onChange={(e) => setColumns({ ...columns, includes_gst: e.target.checked })} style={{ accentColor: "var(--jms-accent)" }} />
              These prices include GST
            </label>
            <div className="overflow-x-auto rounded" style={{ border: "1px solid var(--jms-border)" }}>
              <table className="w-full" style={muted}>
                <tbody>
                  {table.slice(headerRow, headerRow + 5).map((r, i) => (
                    <tr key={i} style={{ borderTop: i ? "1px solid var(--jms-border)" : undefined, color: i ? "var(--jms-text)" : "var(--jms-accent)" }}>
                      {r.slice(0, 8).map((c, j) => (
                        <td key={j} className="whitespace-nowrap px-2 py-1">
                          {c.slice(0, 30)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-3">
              <ThemedButton onClick={readColumns} disabled={!columns.code || !columns.cost}>
                Next
              </ThemedButton>
              <ThemedButton variant="secondary" onClick={() => setStep("pick")}>
                Back
              </ThemedButton>
            </div>
          </>
        ) : null}

        {step === "preview" ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="price-list-summary">
              <Stat label="New" value={diff.added.length} />
              <Stat label="Price changed" value={diff.changed.length} colour={diff.changed.length ? "var(--jms-warning)" : undefined} />
              <Stat label="Same" value={diff.unchanged} />
              <Stat label="Not on this list" value={diff.missing.length} />
            </div>
            {notes.map((n, i) => (
              <p key={i} style={warning}>
                ⚠ {n}
              </p>
            ))}
            {skipped.length ? (
              <p style={muted}>
                Skipped {skipped.length} row{skipped.length === 1 ? "" : "s"} without a code or price
                {skipped.length <= 6 ? `: ${skipped.map((s) => `row ${s.row} (${s.reason})`).join(", ")}` : ""}.
              </p>
            ) : null}
            {diff.changed.length ? (
              <div>
                <p className="mb-1 uppercase tracking-wide" style={muted}>
                  Biggest changes
                </p>
                <div className="max-h-56 overflow-y-auto rounded" style={{ border: "1px solid var(--jms-border)" }}>
                  {diff.changed.slice(0, 60).map((c) => (
                    <div key={c.row.code} className="flex gap-3 px-2 py-1" style={{ ...body, borderTop: "1px solid var(--jms-border)" }}>
                      <span className="w-24 shrink-0 truncate" style={muted}>
                        {c.row.code}
                      </span>
                      <span className="flex-1 truncate">{c.row.description}</span>
                      <span className="w-40 shrink-0 text-right">
                        {money(c.previous)} → {money(c.row.cost_cents)}
                      </span>
                      <span className="w-16 shrink-0 text-right font-semibold" style={{ color: c.changePercent > 0 ? "var(--jms-danger)" : "var(--jms-accent)" }}>
                        {c.changePercent > 0 ? "+" : ""}
                        {c.changePercent}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            <label className="flex items-start gap-2" style={body}>
              <input type="checkbox" checked={fullList} onChange={(e) => setFullList(e.target.checked)} className="mt-1" style={{ accentColor: "var(--jms-accent)" }} />
              <span>
                This is their whole range
                <span className="block" style={muted}>
                  {diff.missing.length} product{diff.missing.length === 1 ? "" : "s"} not on this list will be marked discontinued. Untick for a partial list (one
                  category, specials).
                </span>
              </span>
            </label>
            <p style={muted}>Price book items linked to changed products get the new cost. Your markup stays the same, so their prices move with it.</p>
            {error ? <p style={danger}>{error}</p> : null}
            <div className="flex gap-3">
              <ThemedButton onClick={() => apply.mutate()} disabled={apply.isPending} data-testid="apply-price-list">
                {apply.isPending ? "Applying..." : `Apply ${rows.length} prices`}
              </ThemedButton>
              <ThemedButton variant="secondary" onClick={() => setStep(table.length ? "columns" : "pick")}>
                Back
              </ThemedButton>
            </div>
          </>
        ) : null}

        {step === "done" && result ? (
          <>
            <p style={body} data-testid="price-list-done">
              Done. {result.new} new, {result.changed} price change{result.changed === 1 ? "" : "s"}, {result.discontinued} discontinued.{" "}
              {result.price_book_updates
                ? `${result.price_book_updates} price book cost${result.price_book_updates === 1 ? "" : "s"} updated.`
                : "No linked price book items changed."}
            </p>
            <ThemedButton onClick={onClose}>Done</ThemedButton>
          </>
        ) : null}
        {error && step !== "preview" ? <p style={danger}>{error}</p> : null}
      </div>
    </ThemedModal>
  );
}

function Stat({ label, value, colour }: { label: string; value: number; colour?: string }) {
  return (
    <div className="rounded px-3 py-2" style={{ border: "1px solid var(--jms-border)" }}>
      <span className="block font-bold" style={{ color: colour ?? "var(--jms-text)", fontSize: "var(--jms-font-title)" }}>
        {value}
      </span>
      <span className="uppercase tracking-wide" style={muted}>
        {label}
      </span>
    </div>
  );
}
