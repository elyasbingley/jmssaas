// compliance-send
// Emails compliance documents (e.g. a certificate of currency and the
// contractor licence) to a builder, strata manager or client, with the
// files attached, and records it in compliance_shares. Called from
// Compliance on the desktop by an admin.
//
// Body: { document_ids: uuid[], to_email, to_name?, client_id?, message? }
// The reply-to is the admin who sent it, so answers come back to them.
//
// Deploy with:  supabase functions deploy compliance-send
// Uses RESEND_API_KEY and RESEND_FROM_EMAIL, already set for other emails.

import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM_EMAIL = Deno.env.get("RESEND_FROM_EMAIL") ?? "";
const RESEND_API_BASE = Deno.env.get("RESEND_API_BASE") ?? "https://api.resend.com";

// Resend takes up to 40MB per email after base64 (about a third bigger).
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders });

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
// A tidy attachment name: "Public liability insurance.pdf", "White Card (2).jpg"
function attachmentName(title: string, original: string, n: number, of: number): string {
  const ext = original.match(/\.([A-Za-z0-9]{1,5})$/)?.[1]?.toLowerCase() ?? "pdf";
  const base = title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Document";
  return of > 1 ? `${base} (${n}).${ext}` : `${base}.${ext}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Unauthorised" }, 401);
  const { data: me } = await admin.from("profiles").select("tenant_id, role, full_name, email").eq("id", user.id).maybeSingle();
  if (!me || me.role !== "admin") return json({ error: "Only an admin can send compliance documents" }, 403);

  const input = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(input.document_ids) ? input.document_ids.filter((v: unknown) => typeof v === "string").slice(0, 20) : [];
  const toEmail = typeof input.to_email === "string" ? input.to_email.trim() : "";
  const toName = typeof input.to_name === "string" ? input.to_name.trim().slice(0, 120) : "";
  const message = typeof input.message === "string" ? input.message.trim().slice(0, 2000) : "";
  const clientId = typeof input.client_id === "string" ? input.client_id : null;
  if (!ids.length) return json({ error: "Pick at least one document to send." }, 400);
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(toEmail)) return json({ error: "That email address doesn't look right." }, 400);
  if (!RESEND_API_KEY || !RESEND_FROM_EMAIL) return json({ error: "Email isn't set up (RESEND_API_KEY / RESEND_FROM_EMAIL)." }, 500);

  // The admin's own company's documents only.
  const { data: docs, error: docErr } = await admin
    .from("compliance_documents")
    .select("id, title, reference_number, issuer, cover_amount, expiry_date, archived_at")
    .eq("tenant_id", me.tenant_id)
    .in("id", ids);
  if (docErr) return json({ error: docErr.message }, 500);
  if (!docs || docs.length !== new Set(ids).size) return json({ error: "Some of those documents weren't found." }, 404);
  const ordered = ids.map((id) => docs.find((d) => d.id === id)!).filter(Boolean);

  const { data: files } = await admin
    .from("compliance_files")
    .select("document_id, storage_path, file_name, mime_type, created_at")
    .in("document_id", ids)
    .order("created_at");
  const missing = ordered.filter((d) => !(files ?? []).some((f) => f.document_id === d.id));
  if (missing.length) return json({ error: `${missing.map((d) => d.title).join(", ")} ${missing.length === 1 ? "has" : "have"} no file attached yet.` }, 400);

  const attachments: { filename: string; content: string }[] = [];
  let total = 0;
  for (const d of ordered) {
    const own = (files ?? []).filter((f) => f.document_id === d.id);
    for (let i = 0; i < own.length; i++) {
      const { data: blob, error } = await admin.storage.from("job-files").download(own[i]!.storage_path);
      if (error || !blob) return json({ error: `Couldn't read the file for ${d.title}.` }, 502);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      total += bytes.length;
      if (total > MAX_TOTAL_BYTES) return json({ error: "The files are too big for one email (25MB). Send fewer at once." }, 400);
      attachments.push({ filename: attachmentName(d.title, own[i]!.file_name, i + 1, own.length), content: toBase64(bytes) });
    }
  }

  const { data: tenant } = await admin.from("tenants").select("name").eq("id", me.tenant_id).maybeSingle();
  const company = (tenant?.name ?? "").trim();
  const address = RESEND_FROM_EMAIL.match(/<([^>]+)>/)?.[1] ?? RESEND_FROM_EMAIL.trim();
  const from = company ? `${company.replace(/[<>"]/g, "")} <${address}>` : RESEND_FROM_EMAIL;
  const first = (toName.split(" ")[0] || "there").replace(/[<>]/g, "");

  const detail = (d: (typeof ordered)[number]) =>
    [d.reference_number && `No. ${d.reference_number}`, d.issuer, d.cover_amount && `cover ${d.cover_amount}`, d.expiry_date && `valid to ${fmtDate(d.expiry_date)}`]
      .filter(Boolean)
      .join(", ");
  const subject = ordered.length === 1 ? `${company ? `${company}: ` : ""}${ordered[0]!.title}` : `${company ? `${company}: ` : ""}compliance documents`;
  const text = [
    `Hi ${first},`,
    "",
    message || `Please find attached ${ordered.length === 1 ? "our document" : "our compliance documents"}:`,
    "",
    ...ordered.map((d) => `- ${d.title}${detail(d) ? ` (${detail(d)})` : ""}`),
    "",
    "Regards,",
    me.full_name,
    company,
  ].join("\n");
  const html = `<p>Hi ${escapeHtml(first)},</p><p>${escapeHtml(message || `Please find attached ${ordered.length === 1 ? "our document" : "our compliance documents"}:`).replace(/\n/g, "<br>")}</p><ul>${ordered
    .map((d) => `<li><strong>${escapeHtml(d.title)}</strong>${detail(d) ? ` <span style="color:#4b5563">(${escapeHtml(detail(d))})</span>` : ""}</li>`)
    .join("")}</ul><p>Regards,<br>${escapeHtml(me.full_name)}${company ? `<br>${escapeHtml(company)}` : ""}</p>`;

  const res = await fetch(`${RESEND_API_BASE}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [toEmail], reply_to: me.email || undefined, subject, text, html, attachments }),
  }).catch((e) => e as Error);
  const failed = res instanceof Error ? res.message : !res.ok ? `Resend ${res.status}: ${(await res.text()).slice(0, 200)}` : null;

  const { data: share } = await admin
    .from("compliance_shares")
    .insert({
      tenant_id: me.tenant_id,
      document_ids: ordered.map((d) => d.id),
      document_titles: ordered.map((d) => d.title),
      recipient_name: toName || null,
      recipient_email: toEmail,
      client_id: clientId,
      message: message || null,
      status: failed ? "failed" : "sent",
      error: failed,
      sent_by: user.id,
    })
    .select("id")
    .single();

  if (failed) return json({ error: `The email didn't go: ${failed}` }, 502);
  const expired = ordered.filter((d) => d.expiry_date && d.expiry_date < new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date()));
  return json({ ok: true, share_id: share?.id ?? null, attachments: attachments.length, expired: expired.map((d) => d.title) });
});
