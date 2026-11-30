// Claude reads supplier documents (see SUPPLIERS_AND_BILLS.md): a bill (PDF
// or photo) into its supplier, numbers, dates, lines and totals, or a PDF
// price list into rows. Used by supplier-bill-read and
// supplier-price-list-read. Structured output, so the reply is always JSON
// in the shape asked for.

import Anthropic from "npm:@anthropic-ai/sdk@0.71.0";

const MODEL = "claude-opus-5-5";
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
// Only for an API key that isn't scoped to a workspace (see GBP_SETUP.md).
const ANTHROPIC_WORKSPACE_ID = Deno.env.get("ANTHROPIC_WORKSPACE_ID") ?? "";

/** Claude takes PDFs and JPEG, PNG, GIF and WebP photos. */
export function documentBlock(base64: string, mimeType: string) {
  if (mimeType === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } };
  if (/^image\/(jpeg|png|gif|webp)$/.test(mimeType)) return { type: "image", source: { type: "base64", media_type: mimeType, data: base64 } };
  throw new Error("Only PDFs and JPEG, PNG or WebP photos can be read.");
}

async function ask<T>(opts: { system: string; content: unknown[]; schema: Record<string, unknown>; maxTokens: number }): Promise<T> {
  if (!ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  const anthropic = new Anthropic({
    apiKey: ANTHROPIC_API_KEY,
    defaultHeaders: ANTHROPIC_WORKSPACE_ID ? { "anthropic-workspace-id": ANTHROPIC_WORKSPACE_ID } : undefined,
  });
  // Streamed, so a long price list doesn't hit a request timeout. The
  // server-side fallback and structured-output fields are newer than this
  // SDK's types, so they're passed through untyped.
  const params = {
    model: MODEL,
    max_tokens: opts.maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { format: { type: "json_schema", schema: opts.schema } },
    system: opts.system,
    messages: [{ role: "user", content: opts.content }],
  };
  // deno-lint-ignore no-explicit-any
  const response = await anthropic.beta.messages.stream(params as any).finalMessage();
  if (response.stop_reason === "refusal") throw new Error("Claude declined to read this document");
  if (response.stop_reason === "max_tokens") throw new Error("The document is too long to read in one go. Split it, or ask the supplier for a CSV or Excel file.");
  // deno-lint-ignore no-explicit-any
  const text = (response.content as any[]).find((c) => c.type === "text")?.text ?? "";
  if (!text) throw new Error(`Claude returned nothing (stop_reason ${response.stop_reason})`);
  return JSON.parse(text) as T;
}

// ---------------------------------------------------------------------------
// Bills
// ---------------------------------------------------------------------------

export interface ReadBill {
  supplier_name: string | null;
  supplier_abn: string | null;
  supplier_email: string | null;
  bill_number: string | null;
  bill_date: string | null;
  due_date: string | null;
  order_reference: string | null;
  is_credit_note: boolean;
  lines: { code: string | null; description: string; quantity: number; unit_cost_ex_gst: number; line_total_ex_gst: number; gst_free: boolean }[];
  subtotal_ex_gst: number;
  gst: number;
  total: number;
  concerns: string[];
}

const nullableString = { type: ["string", "null"] };
const BILL_SCHEMA = {
  type: "object",
  properties: {
    supplier_name: nullableString,
    supplier_abn: nullableString,
    supplier_email: nullableString,
    bill_number: nullableString,
    bill_date: nullableString,
    due_date: nullableString,
    order_reference: nullableString,
    is_credit_note: { type: "boolean" },
    lines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          code: nullableString,
          description: { type: "string" },
          quantity: { type: "number" },
          unit_cost_ex_gst: { type: "number" },
          line_total_ex_gst: { type: "number" },
          gst_free: { type: "boolean" },
        },
        required: ["code", "description", "quantity", "unit_cost_ex_gst", "line_total_ex_gst", "gst_free"],
        additionalProperties: false,
      },
    },
    subtotal_ex_gst: { type: "number" },
    gst: { type: "number" },
    total: { type: "number" },
    concerns: { type: "array", items: { type: "string" } },
  },
  required: ["supplier_name", "supplier_abn", "supplier_email", "bill_number", "bill_date", "due_date", "order_reference", "is_credit_note", "lines", "subtotal_ex_gst", "gst", "total", "concerns"],
  additionalProperties: false,
};

export function readBill(base64: string, mimeType: string, businessName: string): Promise<ReadBill> {
  const system = `You read supplier bills (tax invoices) for ${businessName || "an Australian trade business"}, so they can be checked, costed to jobs and entered in Xero. The business is the customer on the bill, not the supplier.

Rules:
- Copy what is printed. Never guess or invent a number, code or date.
- Amounts are Australian dollars, as plain numbers (12.5, not "$12.50").
- Dates as YYYY-MM-DD. Australian dates are day/month/year.
- supplier_abn: digits only, or null.
- order_reference: the customer's order number, PO, job number or reference (often "Order No", "Your Ref", "Job", "PO"), or null.
- Give each line's unit cost and line total EXCLUDING GST. If the bill shows prices including GST, divide by 1.1. Freight, delivery and other charges are lines too.
- gst_free: true for lines with no GST.
- subtotal_ex_gst, gst and total: as printed on the bill (the total is what's owed).
- is_credit_note: true if it's a credit note or adjustment note (amounts still positive).
- concerns: anything a person should check, in plain words: a total you couldn't read, a page cut off, a blurry photo, a statement rather than a bill, a bill addressed to someone else, or lines that don't add up. Empty if none.`;
  return ask<ReadBill>({
    system,
    content: [documentBlock(base64, mimeType), { type: "text", text: "Read this bill." }],
    schema: BILL_SCHEMA,
    maxTokens: 16000,
  });
}

// ---------------------------------------------------------------------------
// Price lists
// ---------------------------------------------------------------------------

export interface ReadPriceList {
  rows: { code: string; description: string; unit: string | null; price: number }[];
  prices_include_gst: boolean;
  concerns: string[];
}

const PRICE_LIST_SCHEMA = {
  type: "object",
  properties: {
    rows: {
      type: "array",
      items: {
        type: "object",
        properties: { code: { type: "string" }, description: { type: "string" }, unit: nullableString, price: { type: "number" } },
        required: ["code", "description", "unit", "price"],
        additionalProperties: false,
      },
    },
    prices_include_gst: { type: "boolean" },
    concerns: { type: "array", items: { type: "string" } },
  },
  required: ["rows", "prices_include_gst", "concerns"],
  additionalProperties: false,
};

export function readPriceList(base64: string): Promise<ReadPriceList> {
  const system = `You turn a supplier's PDF price list into rows for a trade business's price book.

Rules:
- One row per product that has a product code and a price. Skip headings, notes and products with no price ("POA").
- code: the supplier's product code exactly as printed.
- price: the price the business pays (nett / trade / "your price"), not RRP or list price, as a plain number in dollars.
- prices_include_gst: true only if the list says its prices include GST.
- unit: the unit of sale if shown (each, m, box of 10, length), else null.
- Copy what is printed. Never guess a code or a price.
- concerns: anything to check, e.g. "two price columns, used Trade not RRP", "page 3 is unreadable". Empty if none.`;
  return ask<ReadPriceList>({
    system,
    content: [documentBlock(base64, "application/pdf"), { type: "text", text: "Read this price list." }],
    schema: PRICE_LIST_SCHEMA,
    maxTokens: 32000,
  });
}
