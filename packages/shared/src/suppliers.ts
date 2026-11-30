// Suppliers, price lists and supplier bills (see SUPPLIERS_AND_BILLS.md and
// the suppliers_and_bills migration). Shared by the desktop screens, the
// phone and the tests.

export interface Supplier {
  id: string;
  tenant_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  account_number: string | null;
  abn: string | null;
  website: string | null;
  notes: string | null;
  bill_from_emails: string[];
  xero_account_code: string | null;
  xero_contact_id: string | null;
  price_list_columns: PriceListColumns | null;
  price_list_updated_at: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SupplierItem {
  id: string;
  tenant_id: string;
  supplier_id: string;
  code: string;
  description: string;
  unit: string | null;
  cost_cents: number;
  previous_cost_cents: number | null;
  cost_changed_at: string | null;
  discontinued_at: string | null;
  last_price_list_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplierPriceList {
  id: string;
  tenant_id: string;
  supplier_id: string;
  storage_path: string | null;
  file_name: string | null;
  effective_date: string | null;
  row_count: number;
  new_count: number;
  changed_count: number;
  unchanged_count: number;
  discontinued_count: number;
  price_book_updates: number;
  uploaded_by: string | null;
  uploaded_at: string;
}

export type SupplierBillStatus = "reading" | "needs_review" | "approved";

export interface SupplierBill {
  id: string;
  tenant_id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  bill_number: string | null;
  bill_date: string | null;
  due_date: string | null;
  reference: string | null;
  subtotal_cents: number;
  gst_cents: number;
  total_cents: number;
  status: SupplierBillStatus;
  source: "upload" | "phone" | "email" | "manual";
  job_card_id: string | null;
  notes: string | null;
  storage_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  from_email: string | null;
  read_error: string | null;
  concerns: string[];
  created_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  xero_bill_id: string | null;
  xero_status: string | null;
  xero_pushed_at: string | null;
  xero_error: string | null;
  xero_attachment_error: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplierBillLine {
  id: string;
  tenant_id: string;
  bill_id: string;
  sort_order: number;
  code: string | null;
  description: string;
  quantity: number;
  unit_cost_cents: number;
  line_total_cents: number;
  gst_applicable: boolean;
  job_card_id: string | null;
  supplier_item_id: string | null;
  xero_account_code: string | null;
}

// ---------------------------------------------------------------------------
// Price lists
// ---------------------------------------------------------------------------

/** Which column holds what (header names as they appear in the file). */
export interface PriceListColumns {
  code: string;
  description: string;
  unit?: string | null;
  cost: string;
  /** The prices in the file include GST (they're divided by 1.1). */
  includes_gst?: boolean;
}

export interface PriceListRow {
  code: string;
  description: string;
  unit: string | null;
  cost_cents: number;
}

/** Splits CSV (or tab- or semicolon-separated) text into rows of cells. Handles quotes and line breaks inside quotes. */
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.slice(0, clean.search(/\r?\n/) === -1 ? clean.length : clean.search(/\r?\n/));
  const counts = [",", "\t", ";"].map((d) => [d, firstLine.split(d).length] as const);
  const delimiter = counts.sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** "$1,234.50", "1234.5", "12" -> cents; null when it isn't a price. */
export function parsePriceCents(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
  if (typeof value !== "string") return null;
  const s = value.replace(/[$\s,]/g, "").replace(/(inc|ex)\.?gst$/i, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

const COLUMN_PATTERNS: Record<"code" | "description" | "unit" | "cost", RegExp[]> = {
  code: [/^(item|product|part|stock|cat(alogue)?)\s*(code|no\.?|number|#)$/i, /^(code|sku|item|part\s*no\.?)$/i, /code|sku/i],
  description: [/^(description|desc\.?|product\s*name|item\s*description|name)$/i, /desc|name/i],
  unit: [/^(uom|unit|units|unit\s*of\s*measure|per)$/i, /uom|unit/i],
  // Your (trade/nett) price first, never RRP or list.
  cost: [/^(nett?|net\s*price|nett\s*price|trade(\s*price)?|your\s*price|cost(\s*price)?|buy\s*price)(\s*\(?ex\.?\s*gst\)?)?$/i, /nett?|trade|your\s*price|cost/i, /price|ex\.?\s*gst/i],
};

/**
 * Finds the header row (in the first 10 rows) and guesses which columns are
 * the code, description, unit and cost. Uses the supplier's remembered
 * layout when its headers are all there.
 */
export function guessPriceListColumns(rows: string[][], remembered?: PriceListColumns | null): { headerRow: number; columns: Partial<PriceListColumns> } {
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const headers = rows[r]!.map((h) => h.trim());
    if (remembered && [remembered.code, remembered.description, remembered.cost].every((h) => headers.includes(h))) {
      return { headerRow: r, columns: remembered };
    }
  }
  let best = { headerRow: 0, columns: {} as Partial<PriceListColumns>, score: -1 };
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const headers = rows[r]!.map((h) => h.trim()).filter(Boolean);
    const columns: Partial<PriceListColumns> = {};
    const taken = new Set<string>();
    for (const key of ["code", "cost", "unit", "description"] as const) {
      for (const pattern of COLUMN_PATTERNS[key]) {
        const hit = headers.find((h) => !taken.has(h) && pattern.test(h) && !/rrp|retail|list\s*price|inc\.?\s*gst/i.test(key === "cost" ? h : ""));
        if (hit) {
          columns[key] = hit;
          taken.add(hit);
          break;
        }
      }
    }
    const score = Object.keys(columns).length;
    if (score > best.score) best = { headerRow: r, columns, score };
  }
  return { headerRow: best.headerRow, columns: best.columns };
}

/** Turns the file's rows into price list rows, with the problems found (row numbers are 1-based, as in a spreadsheet). */
export function readPriceListRows(rows: string[][], headerRow: number, columns: PriceListColumns): { rows: PriceListRow[]; skipped: { row: number; reason: string }[] } {
  const headers = rows[headerRow]!.map((h) => h.trim());
  const at = (name: string | null | undefined) => (name ? headers.indexOf(name) : -1);
  const ci = { code: at(columns.code), description: at(columns.description), unit: at(columns.unit), cost: at(columns.cost) };
  if (ci.code < 0 || ci.cost < 0) throw new Error("Choose the columns for the code and the price.");
  const out: PriceListRow[] = [];
  const skipped: { row: number; reason: string }[] = [];
  for (let r = headerRow + 1; r < rows.length; r++) {
    const cells = rows[r]!;
    const code = (cells[ci.code] ?? "").trim();
    const rawCost = cells[ci.cost] ?? "";
    if (!code && !String(rawCost).trim()) continue; // blank or a section heading
    if (!code) {
      skipped.push({ row: r + 1, reason: "no code" });
      continue;
    }
    let cost = parsePriceCents(rawCost);
    if (cost === null) {
      skipped.push({ row: r + 1, reason: `price "${String(rawCost).trim() || "blank"}"` });
      continue;
    }
    if (columns.includes_gst) cost = Math.round(cost / 1.1);
    out.push({
      code: code.slice(0, 80),
      description: ((ci.description >= 0 ? cells[ci.description] : "") ?? "").trim() || code,
      unit: ci.unit >= 0 ? (cells[ci.unit] ?? "").trim() || null : null,
      cost_cents: cost,
    });
  }
  return { rows: out, skipped };
}

export interface PriceListDiff {
  added: PriceListRow[];
  changed: { row: PriceListRow; previous: number; changePercent: number }[];
  unchanged: number;
  missing: Pick<SupplierItem, "code" | "description" | "cost_cents">[];
}

/** What applying the rows would change, biggest price changes first. Duplicate codes: the last row wins, like the database. */
export function diffPriceList(rows: PriceListRow[], existing: Pick<SupplierItem, "code" | "description" | "cost_cents" | "discontinued_at">[]): PriceListDiff {
  const byCode = new Map<string, PriceListRow>();
  for (const r of rows) byCode.set(r.code, r);
  const current = new Map(existing.map((e) => [e.code, e]));
  const diff: PriceListDiff = { added: [], changed: [], unchanged: 0, missing: [] };
  for (const row of byCode.values()) {
    const old = current.get(row.code);
    if (!old) diff.added.push(row);
    else if (old.cost_cents !== row.cost_cents) {
      diff.changed.push({ row, previous: old.cost_cents, changePercent: old.cost_cents ? Math.round(((row.cost_cents - old.cost_cents) / old.cost_cents) * 1000) / 10 : 100 });
    } else diff.unchanged++;
  }
  for (const e of existing) if (!e.discontinued_at && !byCode.has(e.code)) diff.missing.push(e);
  diff.changed.sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent));
  return diff;
}

// ---------------------------------------------------------------------------
// Bills
// ---------------------------------------------------------------------------

/**
 * The job a bill's order reference points at: "J012", "J-12", "Job 12",
 * "job #0012" all match job J012. Returns null if nothing (or more than
 * one job) matches.
 */
export function matchJobByReference(reference: string | null | undefined, jobs: { id: string; number: string | null }[]): string | null {
  if (!reference) return null;
  const wanted = new Set<number>();
  for (const m of reference.matchAll(/\bJ(?:OB)?[\s#:.-]*0*(\d{1,7})\b/gi)) wanted.add(Number(m[1]));
  if (!wanted.size) return null;
  const hits = jobs.filter((j) => {
    const n = j.number?.match(/(\d+)\s*$/)?.[1];
    return n !== undefined && wanted.has(Number(n));
  });
  return hits.length === 1 ? hits[0]!.id : null;
}

/** Problems with a bill's numbers: lines that don't add up to the subtotal, or subtotal + GST that isn't the total (5c leeway). */
export function billTotalsProblems(bill: Pick<SupplierBill, "subtotal_cents" | "gst_cents" | "total_cents">, lines: Pick<SupplierBillLine, "line_total_cents" | "gst_applicable">[]): string[] {
  const problems: string[] = [];
  const linesTotal = lines.reduce((s, l) => s + l.line_total_cents, 0);
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  if (lines.length && Math.abs(linesTotal - bill.subtotal_cents) > 5) problems.push(`The lines add up to ${money(linesTotal)}, but the subtotal is ${money(bill.subtotal_cents)}.`);
  if (Math.abs(bill.subtotal_cents + bill.gst_cents - bill.total_cents) > 5) problems.push(`Subtotal ${money(bill.subtotal_cents)} + GST ${money(bill.gst_cents)} isn't the total ${money(bill.total_cents)}.`);
  const gstable = lines.filter((l) => l.gst_applicable).reduce((s, l) => s + l.line_total_cents, 0);
  if (lines.length && Math.abs(Math.round(gstable / 10) - bill.gst_cents) > Math.max(5, lines.length)) problems.push(`GST of ${money(bill.gst_cents)} isn't 10% of the GST lines (${money(Math.round(gstable / 10))}).`);
  return problems;
}

/** The materials cost per job from bill lines (approved bills only unless asked). */
export function billCostsByJob(lines: Pick<SupplierBillLine, "job_card_id" | "line_total_cents">[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) if (l.job_card_id) out.set(l.job_card_id, (out.get(l.job_card_id) ?? 0) + l.line_total_cents);
  return out;
}
