// supplier-bill-read
// Turns a supplier bill (PDF or photo) into a bill to check in JMS: stores
// the file, has Claude read it (_shared/supplier-read.ts), matches the
// supplier (ABN, the address it was emailed from, then name), the job (from
// the order reference, unless one was given) and the supplier's catalogue
// items, and flags totals that don't add up or a bill entered twice.
//
// Called with:
//   * a signed-in user and { file_base64, file_name, mime_type, job_card_id?, source? }
//     - desktop uploads (admins) and "snap a supplier bill" on a job on the
//       phone (anyone in the company; source "phone");
//   * an admin and { bill_id } - read a bill's file again;
//   * the service role and { bill_id } - a bill emailed in
//     (resend-inbound-webhook has already stored the file).
// Answers with { bill_id, status }.
//
// Deploy with:  supabase functions deploy supplier-bill-read

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { readBill, type ReadBill } from "../_shared/supplier-read.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_PHOTO_BYTES = 4_500_000; // Claude takes photos up to 5MB

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders });

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function mimeFor(fileName: string, given: string | null | undefined): string {
  if (given && given !== "application/octet-stream") return given === "image/jpg" ? "image/jpeg" : given;
  const ext = fileName.toLowerCase().split(".").pop();
  return ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
}
const cents = (dollars: unknown) => Math.round(Number(dollars ?? 0) * 100);
const isoDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const normaliseName = (s: string) =>
  s.toLowerCase().replace(/\b(pty|ltd|limited|the|group|australia|aust|co|inc)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// The job an order reference points at: "J012", "Job #12" -> J012 (same
// rule as matchJobByReference in @jmssaas/shared). Null if none or several.
function matchJob(reference: string | null, jobs: { id: string; number: string | null }[]): string | null {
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const input = await req.json().catch(() => ({}));
  const authHeader = req.headers.get("Authorization") ?? "";

  // Who's asking.
  let tenantId: string;
  let userId: string | null = null;
  let isAdmin = false;
  if (authHeader === `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`) {
    const { data: bill } = await admin.from("supplier_bills").select("tenant_id").eq("id", input.bill_id ?? "").maybeSingle();
    if (!bill) return json({ error: "Bill not found" }, 404);
    tenantId = bill.tenant_id;
    isAdmin = true;
  } else {
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: authHeader } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Unauthorised" }, 401);
    const { data: profile } = await admin.from("profiles").select("tenant_id, role").eq("id", user.id).maybeSingle();
    if (!profile) return json({ error: "Unauthorised" }, 401);
    tenantId = profile.tenant_id;
    userId = user.id;
    isAdmin = profile.role === "admin";
  }

  // 1. The bill and its file: a new upload, or one already stored.
  let billId: string;
  let bytes: Uint8Array;
  let mimeType: string;
  if (typeof input.file_base64 === "string") {
    const source = input.source === "phone" ? "phone" : "upload";
    if (source === "upload" && !isAdmin) return json({ error: "Only an admin can add supplier bills here. Use Snap a bill on the job instead." }, 403);
    const fileName = String(input.file_name || "bill").replace(/[\\/]+/g, "_").slice(0, 120);
    mimeType = mimeFor(fileName, input.mime_type);
    try {
      bytes = base64ToBytes(input.file_base64);
    } catch {
      return json({ error: "The file couldn't be read." }, 400);
    }
    if (!/^(application\/pdf|image\/(jpeg|png|gif|webp))$/.test(mimeType)) return json({ error: "Upload a PDF, or a JPEG or PNG photo." }, 400);
    if (bytes.length > (mimeType === "application/pdf" ? MAX_PDF_BYTES : MAX_PHOTO_BYTES)) {
      return json({ error: mimeType === "application/pdf" ? "That PDF is over 20MB." : "That photo is over 4.5MB. Use a smaller photo or a PDF." }, 400);
    }
    let jobId: string | null = null;
    if (typeof input.job_card_id === "string") {
      const { data: job } = await admin.from("job_cards").select("id").eq("id", input.job_card_id).eq("tenant_id", tenantId).maybeSingle();
      if (!job) return json({ error: "Job not found" }, 404);
      jobId = job.id;
    }
    const { data: bill, error } = await admin
      .from("supplier_bills")
      .insert({ tenant_id: tenantId, status: "reading", source, job_card_id: jobId, created_by: userId, file_name: fileName, mime_type: mimeType })
      .select("id")
      .single();
    if (error) return json({ error: error.message }, 500);
    billId = bill.id;
    const path = `${tenantId}/bill-${billId}/${crypto.randomUUID()}.${mimeType === "application/pdf" ? "pdf" : mimeType.split("/")[1]!.replace("jpeg", "jpg")}`;
    const { error: upErr } = await admin.storage.from("job-files").upload(path, bytes, { contentType: mimeType });
    if (upErr) {
      await admin.from("supplier_bills").delete().eq("id", billId);
      return json({ error: `Couldn't save the file: ${upErr.message}` }, 500);
    }
    await admin.from("supplier_bills").update({ storage_path: path }).eq("id", billId);
  } else {
    if (!isAdmin) return json({ error: "Only an admin can do that" }, 403);
    const { data: bill } = await admin.from("supplier_bills").select("id, storage_path, mime_type, status").eq("id", input.bill_id ?? "").eq("tenant_id", tenantId).maybeSingle();
    if (!bill?.storage_path) return json({ error: "That bill has no file to read" }, 404);
    if (bill.status === "approved") return json({ error: "That bill is already approved" }, 409);
    const { data: blob, error } = await admin.storage.from("job-files").download(bill.storage_path);
    if (error || !blob) return json({ error: "Couldn't open the bill's file" }, 502);
    bytes = new Uint8Array(await blob.arrayBuffer());
    mimeType = bill.mime_type || "application/pdf";
    billId = bill.id;
    await admin.from("supplier_bills").update({ status: "reading", read_error: null }).eq("id", billId);
  }

  // 2. Read it.
  try {
    const { data: tenant } = await admin.from("tenants").select("name").eq("id", tenantId).single();
    const read = await readBill(bytesToBase64(bytes), mimeType, tenant?.name ?? "");
    await saveRead(admin, tenantId, billId, read);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[supplier-bill-read]", billId, message);
    await admin.from("supplier_bills").update({ status: "needs_review", read_error: message.slice(0, 500) }).eq("id", billId);
  }
  await notifyAdmins(admin, tenantId, billId, userId);
  const { data: done } = await admin.from("supplier_bills").select("status, read_error").eq("id", billId).single();
  return json({ bill_id: billId, status: done?.status, read_error: done?.read_error ?? null });
});

async function saveRead(admin: SupabaseClient, tenantId: string, billId: string, read: ReadBill) {
  const { data: bill } = await admin.from("supplier_bills").select("job_card_id, from_email").eq("id", billId).single();
  const concerns = [...(read.concerns ?? [])].map(String);

  // Supplier: ABN, then the address the bill came from or is printed, then name.
  const { data: suppliers } = await admin.from("inventory_suppliers").select("id, name, abn, email, bill_from_emails").eq("tenant_id", tenantId);
  const abn = (read.supplier_abn ?? "").replace(/\D/g, "");
  const emails = [bill?.from_email, read.supplier_email].filter(Boolean).map((e) => String(e).toLowerCase());
  const list = (suppliers ?? []) as { id: string; name: string; abn: string | null; email: string | null; bill_from_emails: string[] }[];
  const supplier =
    (abn.length === 11 ? list.find((s) => (s.abn ?? "").replace(/\D/g, "") === abn) : undefined) ??
    list.find((s) => emails.some((e) => s.bill_from_emails.map((x) => x.toLowerCase()).includes(e) || (s.email ?? "").toLowerCase() === e)) ??
    (read.supplier_name ? list.find((s) => normaliseName(s.name) && normaliseName(s.name) === normaliseName(read.supplier_name!)) : undefined) ??
    (read.supplier_name
      ? list.find((s) => normaliseName(s.name).length >= 4 && normaliseName(read.supplier_name!).includes(normaliseName(s.name)))
      : undefined);
  if (!supplier && read.supplier_name) concerns.push(`"${read.supplier_name}" isn't one of your suppliers yet. Pick or add it.`);

  // Job: the one it was snapped on, else the order reference.
  let jobId: string | null = bill?.job_card_id ?? null;
  if (!jobId && read.order_reference) {
    const { data: jobs } = await admin.from("job_cards").select("id, number").eq("tenant_id", tenantId).not("number", "is", null);
    jobId = matchJob(read.order_reference, (jobs ?? []) as { id: string; number: string | null }[]);
  }

  // Catalogue items, by code.
  const codes = [...new Set(read.lines.map((l) => (l.code ?? "").trim()).filter(Boolean))];
  const itemByCode = new Map<string, string>();
  if (supplier && codes.length) {
    const { data: items } = await admin.from("supplier_items").select("id, code").eq("supplier_id", supplier.id).in("code", codes);
    for (const it of items ?? []) itemByCode.set(it.code, it.id);
  }

  // Credit notes are stored as negative amounts.
  const sign = read.is_credit_note ? -1 : 1;
  if (read.is_credit_note) concerns.push("This is a credit note: its amounts are entered as negatives.");
  const lines = read.lines.map((l, i) => ({
    tenant_id: tenantId,
    bill_id: billId,
    sort_order: i,
    code: l.code?.trim() || null,
    description: (l.description || "").trim().slice(0, 500),
    quantity: Number.isFinite(l.quantity) && l.quantity ? l.quantity : 1,
    unit_cost_cents: sign * cents(l.unit_cost_ex_gst),
    line_total_cents: sign * cents(l.line_total_ex_gst),
    gst_applicable: !l.gst_free,
    job_card_id: jobId,
    supplier_item_id: (l.code && itemByCode.get(l.code.trim())) || null,
  }));
  const subtotal = sign * cents(read.subtotal_ex_gst);
  const gst = sign * cents(read.gst);
  const total = sign * cents(read.total);

  // Checks (same as billTotalsProblems in @jmssaas/shared).
  const linesTotal = lines.reduce((s, l) => s + l.line_total_cents, 0);
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;
  if (lines.length && Math.abs(linesTotal - subtotal) > 5) concerns.push(`The lines add up to ${money(linesTotal)}, but the subtotal is ${money(subtotal)}.`);
  if (Math.abs(subtotal + gst - total) > 5) concerns.push(`Subtotal ${money(subtotal)} + GST ${money(gst)} isn't the total ${money(total)}.`);
  if (!lines.length) concerns.push("No lines were read from the bill.");
  if (supplier && read.bill_number) {
    const { data: dupes } = await admin
      .from("supplier_bills")
      .select("id, created_at")
      .eq("tenant_id", tenantId)
      .eq("supplier_id", supplier.id)
      .ilike("bill_number", read.bill_number.replace(/[%_]/g, "\\$&"))
      .neq("id", billId)
      .limit(1);
    if (dupes?.length) concerns.push(`This looks like a bill already entered (${read.bill_number}, added ${new Date(dupes[0]!.created_at).toLocaleDateString("en-AU")}).`);
  }

  await admin.from("supplier_bill_lines").delete().eq("bill_id", billId);
  if (lines.length) {
    const { error } = await admin.from("supplier_bill_lines").insert(lines);
    if (error) throw error;
  }
  const { error } = await admin
    .from("supplier_bills")
    .update({
      supplier_id: supplier?.id ?? null,
      supplier_name: read.supplier_name?.slice(0, 200) ?? null,
      bill_number: read.bill_number?.slice(0, 80) ?? null,
      bill_date: isoDate(read.bill_date),
      due_date: isoDate(read.due_date),
      reference: read.order_reference?.slice(0, 200) ?? null,
      subtotal_cents: subtotal,
      gst_cents: gst,
      total_cents: total,
      job_card_id: jobId,
      concerns: [...new Set(concerns)].slice(0, 12),
      status: "needs_review",
      read_error: null,
    })
    .eq("id", billId);
  if (error) throw error;
}

// "Supplier bill to check" to the admins (not the admin who uploaded it
// themselves on the desktop).
async function notifyAdmins(admin: SupabaseClient, tenantId: string, billId: string, uploadedBy: string | null) {
  try {
    const { data: bill } = await admin.from("supplier_bills").select("source, supplier_name, total_cents").eq("id", billId).single();
    if (bill?.source === "upload") return;
    const { data: admins } = await admin.from("profiles").select("id").eq("tenant_id", tenantId).eq("role", "admin");
    const recipients = (admins ?? []).map((p: { id: string }) => p.id).filter((id: string) => id !== uploadedBy);
    if (!recipients.length) return;
    const what = [bill?.supplier_name, bill?.total_cents ? `$${(bill.total_cents / 100).toFixed(2)}` : null].filter(Boolean).join(", ");
    await fetch(`${SUPABASE_URL}/functions/v1/send-notification`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        tenant_id: tenantId,
        recipient_profile_ids: recipients,
        type: "supplier_bill",
        title: bill?.source === "email" ? "Supplier bill emailed in" : "Supplier bill from the phone",
        body: what ? `${what}. Check it and assign it to jobs.` : "Check it and assign it to jobs.",
        data: { bill_id: billId },
      }),
    });
  } catch (e) {
    console.error("[supplier-bill-read] notification failed", e);
  }
}
