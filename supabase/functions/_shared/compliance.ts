// Compliance expiry alerts (see COMPLIANCE.md and the compliance migration).
// Run from process-follow-ups' scheduled sweep (every 5 minutes):
// compliance_alerts_claim() marks and returns the documents due an alert
// now (60, 30 or 7 days left, or expired; 8am-6pm Sydney only, each stage
// once). Each one goes to the company's admins and, for a staff ticket, to
// its owner: in the app (bell and push, through send-notification) and in
// one email per person listing everything in this run.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

interface DueRow {
  id: string;
  tenant_id: string;
  category: "company" | "staff" | "vehicle" | "equipment";
  profile_id: string | null;
  subject: string | null;
  title: string;
  expiry_date: string;
  stage: number;
  days_left: number;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fmtDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "Public liability" / "Rego - Hilux XYZ-12A" / "First aid (Tess Tech)" */
function docName(row: DueRow, names: Map<string, string>): string {
  if (row.category === "staff" && row.profile_id) return `${row.title} (${names.get(row.profile_id) ?? "staff"})`;
  if (row.subject) return `${row.title} - ${row.subject}`;
  return row.title;
}

function whenText(row: DueRow): string {
  if (row.stage === 0) return `expired ${fmtDate(row.expiry_date)}`;
  if (row.days_left === 0) return `expires today (${fmtDate(row.expiry_date)})`;
  return `expires in ${row.days_left} day${row.days_left === 1 ? "" : "s"} (${fmtDate(row.expiry_date)})`;
}

export async function complianceAlerts(
  admin: SupabaseClient,
  env: { supabaseUrl: string; serviceRoleKey: string; resendApiKey: string; resendFromEmail: string; resendApiBase: string },
): Promise<number> {
  const { data, error } = await admin.rpc("compliance_alerts_claim");
  if (error) {
    console.error("[compliance] alerts claim failed", error);
    return 0;
  }
  const rows = (data ?? []) as DueRow[];
  if (!rows.length) return 0;

  const byTenant = new Map<string, DueRow[]>();
  for (const r of rows) byTenant.set(r.tenant_id, [...(byTenant.get(r.tenant_id) ?? []), r]);

  for (const [tenantId, list] of byTenant) {
    try {
      const [{ data: people }, { data: tenant }] = await Promise.all([
        admin.from("profiles").select("id, full_name, email, role").eq("tenant_id", tenantId),
        admin.from("tenants").select("name").eq("id", tenantId).maybeSingle(),
      ]);
      const profiles = (people ?? []) as { id: string; full_name: string; email: string; role: string }[];
      const names = new Map(profiles.map((p) => [p.id, p.full_name]));
      const admins = profiles.filter((p) => p.role === "admin").map((p) => p.id);

      // Who hears about what: every admin, plus the owner of a staff ticket.
      const perPerson = new Map<string, DueRow[]>();
      for (const row of list) {
        const to = new Set(admins);
        if (row.category === "staff" && row.profile_id) to.add(row.profile_id);
        for (const id of to) perPerson.set(id, [...(perPerson.get(id) ?? []), row]);

        // In the app: one notification per document.
        const name = docName(row, names);
        await fetch(`${env.supabaseUrl}/functions/v1/send-notification`, {
          method: "POST",
          headers: { Authorization: `Bearer ${env.serviceRoleKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            tenant_id: tenantId,
            recipient_profile_ids: [...to],
            type: "compliance_expiry",
            title: row.stage === 0 ? `Expired: ${name}` : `${name} ${whenText(row).replace(/ \(.*\)$/, "")}`,
            body: row.stage === 0 ? `It expired on ${fmtDate(row.expiry_date)}. Renew it and add the new one in Compliance.` : `Due ${fmtDate(row.expiry_date)}. Renew it and add the new one in Compliance.`,
            data: { document_id: row.id, category: row.category },
          }),
        }).catch((e) => console.error("[compliance] notification failed", e));
      }

      // By email: one per person, listing everything from this run.
      if (!env.resendApiKey || !env.resendFromEmail) continue;
      const address = env.resendFromEmail.match(/<([^>]+)>/)?.[1] ?? env.resendFromEmail.trim();
      const company = (tenant?.name ?? "").replace(/[<>"]/g, "").trim();
      const from = company ? `${company} <${address}>` : env.resendFromEmail;
      for (const [profileId, docs] of perPerson) {
        const person = profiles.find((p) => p.id === profileId);
        if (!person?.email) continue;
        const expired = docs.filter((d) => d.stage === 0).length;
        const subject = docs.length === 1
          ? `${docName(docs[0]!, names)} ${whenText(docs[0]!).replace(/ \(.*\)$/, "")}`
          : `${docs.length} compliance documents need attention${expired ? ` (${expired} expired)` : ""}`;
        const lines = docs.map((d) => `- ${docName(d, names)}: ${whenText(d)}`);
        const text = `Hi ${person.full_name.split(" ")[0]},\n\n${lines.join("\n")}\n\nRenew ${docs.length === 1 ? "it" : "them"} and add the new ${docs.length === 1 ? "one" : "ones"} in JMS (More > Compliance, or Compliance on the phone).`;
        const html = `<p>Hi ${escapeHtml(person.full_name.split(" ")[0] ?? "")},</p><ul>${docs
          .map((d) => `<li><strong>${escapeHtml(docName(d, names))}</strong>: <span style="color:${d.stage === 0 ? "#b91c1c" : d.stage === 7 ? "#c2410c" : "#374151"}">${escapeHtml(whenText(d))}</span></li>`)
          .join("")}</ul><p>Renew ${docs.length === 1 ? "it" : "them"} and add the new ${docs.length === 1 ? "one" : "ones"} in JMS (More &gt; Compliance, or Compliance on the phone).</p>`;
        const res = await fetch(`${env.resendApiBase}/emails`, {
          method: "POST",
          headers: { Authorization: `Bearer ${env.resendApiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [person.email], subject, text, html }),
        }).catch((e) => e as Error);
        if (res instanceof Error || !res.ok) console.error("[compliance] email failed", person.email, res instanceof Error ? res.message : res.status);
      }
    } catch (e) {
      console.error("[compliance] alerts failed for tenant", tenantId, e);
    }
  }
  return rows.length;
}
