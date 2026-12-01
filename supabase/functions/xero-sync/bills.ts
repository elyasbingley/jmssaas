// Supplier bills to Xero (see SUPPLIERS_AND_BILLS.md): "Send to Xero" on an
// approved bill sends it as a bill (an ACCPAY invoice) against the
// supplier's Xero contact, with the bill's PDF or photo attached, in the
// status set in Settings (draft, awaiting approval or awaiting payment).
// Sending again updates it while Xero still allows changes. Each sweep then
// reads back the status of bills that aren't paid, so JMS shows when Xero
// marks one paid.

import { freshToken, tokenScopes, xeroDate, xeroError, xeroFetch, type Ctx } from "./sync.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;

const API = "https://api.xero.com/api.xro/2.0";
const EDITABLE = new Set(["DRAFT", "SUBMITTED"]);

async function ensureSupplierContact(ctx: Ctx, supplier: Record<string, any>): Promise<{ contactId: string } | { error: string }> {
  if (supplier.xero_contact_id) return { contactId: supplier.xero_contact_id };
  const name = String(supplier.name).trim();
  const search = await xeroFetch(ctx, `Contacts?where=${encodeURIComponent(`Name=="${name.replace(/"/g, '\\"')}"`)}`);
  let contactId: string | undefined = search.ok ? search.body?.Contacts?.[0]?.ContactID : undefined;
  if (!contactId) {
    const abn = String(supplier.abn ?? "").replace(/\D/g, "");
    const created = await xeroFetch(ctx, "Contacts", {
      method: "POST",
      body: JSON.stringify({
        Contacts: [
          {
            Name: name,
            EmailAddress: supplier.email || undefined,
            AccountNumber: undefined,
            TaxNumber: abn.length === 11 ? abn : undefined,
            Phones: supplier.phone ? [{ PhoneType: "DEFAULT", PhoneNumber: supplier.phone }] : undefined,
          },
        ],
      }),
    });
    contactId = created.body?.Contacts?.[0]?.ContactID;
    if (!created.ok || !contactId) return { error: xeroError(created.body, "Couldn't create the supplier in Xero") };
  }
  await ctx.admin.from("inventory_suppliers").update({ xero_contact_id: contactId }).eq("id", supplier.id);
  return { contactId };
}

/** The Xero bill body for a bill and its lines (exported for tests). */
export function xeroBillBody(
  bill: Record<string, any>,
  lines: Record<string, any>[],
  jobNumbers: Map<string, string>,
  contactId: string,
  accountCode: string,
  status: string,
) {
  const isCredit = Number(bill.total_cents) < 0;
  const jobs = [...new Set(lines.map((l) => (l.job_card_id ? jobNumbers.get(l.job_card_id) : null)).filter(Boolean))];
  const lineItems = (lines.length ? lines : [{ description: "Bill", quantity: 1, unit_cost_cents: bill.subtotal_cents, line_total_cents: bill.subtotal_cents, gst_applicable: Number(bill.gst_cents) !== 0 }]).map((l) => {
    const qty = Number(l.quantity) || 1;
    const lineTotal = Math.abs(Number(l.line_total_cents)) / 100;
    const job = l.job_card_id ? jobNumbers.get(l.job_card_id) : null;
    return {
      Description: [l.code, l.description].filter(Boolean).join(" ").slice(0, 4000) + (job ? ` (${job})` : "") || "Item",
      Quantity: qty,
      // Line total / quantity, so Xero's line amount matches the bill to the cent.
      UnitAmount: Math.round((lineTotal / qty) * 10000) / 10000,
      LineAmount: lineTotal,
      AccountCode: l.xero_account_code || accountCode,
      TaxType: l.gst_applicable ? "INPUT" : "EXEMPTEXPENSES",
    };
  });
  return {
    Type: isCredit ? "ACCPAYCREDIT" : "ACCPAY",
    Contact: { ContactID: contactId },
    InvoiceNumber: bill.bill_number || undefined,
    // The bill's own reference, plus any job numbers it doesn't already mention.
    Reference: [bill.reference, ...jobs.filter((j) => !String(bill.reference ?? "").toUpperCase().includes(String(j).toUpperCase()))].filter(Boolean).join(" · ").slice(0, 255) || undefined,
    Date: bill.bill_date || new Date().toISOString().slice(0, 10),
    DueDate: bill.due_date || undefined,
    LineAmountTypes: "Exclusive",
    Status: status,
    LineItems: lineItems,
  };
}

export async function pushBill(admin: Admin, tenantId: string, billId: string): Promise<{ ok: true; xeroBillId: string; status: string; attachmentError: string | null } | { error: string }> {
  const { data: bill } = await admin.from("supplier_bills").select("*").eq("id", billId).eq("tenant_id", tenantId).maybeSingle();
  if (!bill) return { error: "Bill not found" };
  if (bill.status !== "approved") return { error: "Approve the bill before sending it to Xero." };
  if (!bill.supplier_id) return { error: "Pick the supplier first." };
  if (bill.xero_bill_id && bill.xero_status && !EDITABLE.has(bill.xero_status)) {
    return { error: `It's already in Xero (${bill.xero_status.toLowerCase()}), so it can't be changed from here.` };
  }

  const { data: connection } = await admin.from("xero_connections").select("*").eq("tenant_id", tenantId).maybeSingle();
  if (!connection) return { error: "Xero isn't connected (Settings > Company Details > Xero)." };
  const { data: claimed } = await admin.rpc("xero_claim_sweep", { p_tenant_id: tenantId, p_seconds: 60 });
  if (claimed !== true) return { error: "Xero is syncing right now - try again in a minute." };
  try {
    const accessToken = await freshToken(admin, connection);
    if (!accessToken) return { error: "Xero needs reconnecting - Settings > Company Details > Xero > Connect" };
    const scopes = tokenScopes(accessToken);
    const ctx: Ctx = { admin, tenantId, xeroTenantId: connection.xero_tenant_id, accessToken, scopes };

    const [{ data: supplier }, { data: lines }, { data: tenant }] = await Promise.all([
      admin.from("inventory_suppliers").select("*").eq("id", bill.supplier_id).single(),
      admin.from("supplier_bill_lines").select("*").eq("bill_id", bill.id).order("sort_order"),
      admin.from("tenants").select("xero_purchases_account_code, xero_bill_status").eq("id", tenantId).single(),
    ]);
    const jobIds = [...new Set((lines ?? []).map((l: any) => l.job_card_id).filter(Boolean))];
    const { data: jobs } = jobIds.length ? await admin.from("job_cards").select("id, number").in("id", jobIds) : { data: [] };
    const jobNumbers = new Map<string, string>((jobs ?? []).filter((j: any) => j.number).map((j: any) => [j.id, j.number]));

    const contact = await ensureSupplierContact(ctx, supplier);
    if ("error" in contact) {
      await admin.from("supplier_bills").update({ xero_error: contact.error }).eq("id", bill.id);
      return contact;
    }
    const accountCode = supplier.xero_account_code || tenant?.xero_purchases_account_code || "300";
    const status = tenant?.xero_bill_status || "DRAFT";
    const body = xeroBillBody(bill, lines ?? [], jobNumbers, contact.contactId, accountCode, status);
    const res = await xeroFetch(ctx, "Invoices", {
      method: "POST",
      body: JSON.stringify({ Invoices: [bill.xero_bill_id ? { ...body, InvoiceID: bill.xero_bill_id } : body] }),
    });
    const saved = res.body?.Invoices?.[0];
    if (!res.ok || !saved?.InvoiceID || (saved.HasErrors && saved.ValidationErrors?.length)) {
      const error = xeroError(res.body, `Xero said no (${res.status})`);
      await admin.from("supplier_bills").update({ xero_error: error }).eq("id", bill.id);
      return { error };
    }

    // The bill's file, attached (needs the accounting.attachments permission).
    // Tried on the first send, and again on "Update in Xero" if it failed
    // before (e.g. once the permission has been granted).
    let attachmentError: string | null = null;
    const tryAttach = !!bill.storage_path && (!bill.xero_bill_id || !!bill.xero_attachment_error);
    if (tryAttach) {
      try {
        const { data: blob } = await admin.storage.from("job-files").download(bill.storage_path);
        if (!blob) throw new Error("couldn't open the file");
        const name = encodeURIComponent((bill.file_name || `bill.${bill.mime_type === "application/pdf" ? "pdf" : "jpg"}`).replace(/[\\/]+/g, "_"));
        const up = await fetch(`${API}/Invoices/${saved.InvoiceID}/Attachments/${name}`, {
          method: "PUT",
          headers: { Authorization: `Bearer ${accessToken}`, "Xero-tenant-id": connection.xero_tenant_id, "Content-Type": bill.mime_type || "application/pdf", Accept: "application/json" },
          body: new Uint8Array(await blob.arrayBuffer()),
        });
        if (!up.ok) {
          const text = await up.text();
          attachmentError =
            up.status === 401 || up.status === 403
              ? "The bill is in Xero, but its PDF isn't attached yet: JMS needs Xero's attachments permission (SUPPLIERS_AND_BILLS.md, Setup step 4). Once that's done, press Update in Xero to attach it."
              : `The bill went to Xero, but its PDF couldn't be attached (${up.status}): ${text.slice(0, 150)}`;
        }
      } catch (e) {
        attachmentError = `The bill went to Xero, but its PDF couldn't be attached: ${e instanceof Error ? e.message : String(e)}`;
      }
    }

    await admin
      .from("supplier_bills")
      .update({
        xero_bill_id: saved.InvoiceID,
        xero_status: saved.Status ?? status,
        xero_pushed_at: new Date().toISOString(),
        xero_error: null,
        xero_attachment_error: tryAttach ? attachmentError : bill.xero_attachment_error,
      })
      .eq("id", bill.id);
    return { ok: true, xeroBillId: saved.InvoiceID, status: saved.Status ?? status, attachmentError };
  } finally {
    await admin.from("xero_connections").update({ sweep_lease_until: null }).eq("tenant_id", tenantId);
  }
}

/** Reads back the status of bills sent to Xero that aren't paid yet (part of each sweep). */
export async function refreshBills(ctx: Ctx): Promise<number> {
  const { data: open } = await ctx.admin
    .from("supplier_bills")
    .select("id, xero_bill_id, xero_status")
    .eq("tenant_id", ctx.tenantId)
    .not("xero_bill_id", "is", null)
    .is("paid_at", null)
    .not("xero_status", "in", "(VOIDED,DELETED)")
    .limit(50);
  if (!open?.length) return 0;
  const res = await xeroFetch(ctx, `Invoices?IDs=${open.map((b: any) => b.xero_bill_id).join(",")}&summaryOnly=true`);
  if (!res.ok) return 0;
  let paid = 0;
  for (const x of res.body?.Invoices ?? []) {
    const row = open.find((b: any) => b.xero_bill_id === x.InvoiceID);
    if (!row) continue;
    const paidOn = x.Status === "PAID" ? xeroDate(x.FullyPaidOnDate) ?? new Date().toISOString().slice(0, 10) : null;
    if (x.Status !== row.xero_status || paidOn) {
      await ctx.admin.from("supplier_bills").update({ xero_status: x.Status, paid_at: paidOn ? `${paidOn}T00:00:00Z` : null }).eq("id", row.id);
      if (paidOn) paid++;
    }
  }
  return paid;
}
