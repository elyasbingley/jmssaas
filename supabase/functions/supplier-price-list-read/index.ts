// supplier-price-list-read
// Reads a PDF price list into rows with Claude, for Price Book > Suppliers
// to show before anything is saved (CSV and Excel files are read on the
// desktop itself). An admin sends { file_base64 } and gets back
// { rows: [{code, description, unit, cost_cents}], prices_include_gst, concerns }.
// Best for shorter lists; for a long range ask the supplier for CSV/Excel.
//
// Deploy with:  supabase functions deploy supplier-price-list-read

import { createClient } from "npm:@supabase/supabase-js@2";
import { readPriceList } from "../_shared/supplier-read.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "Unauthorised" }, 401);
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return json({ error: "Only an admin can do that" }, 403);

  const input = await req.json().catch(() => ({}));
  if (typeof input.file_base64 !== "string" || !input.file_base64) return json({ error: "No file" }, 400);
  if (input.file_base64.length > 27_000_000) return json({ error: "That PDF is over 20MB. Ask the supplier for a CSV or Excel file." }, 400);
  try {
    const read = await readPriceList(input.file_base64);
    const rows = read.rows
      .map((r) => ({
        code: String(r.code ?? "").trim().slice(0, 80),
        description: String(r.description ?? "").trim() || String(r.code ?? "").trim(),
        unit: r.unit ? String(r.unit).trim() : null,
        cost_cents: Math.round(Number(r.price) * 100 / (read.prices_include_gst ? 1.1 : 1)),
      }))
      .filter((r) => r.code && Number.isFinite(r.cost_cents) && r.cost_cents >= 0);
    return json({ rows, prices_include_gst: read.prices_include_gst, concerns: read.concerns ?? [] });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("[supplier-price-list-read]", message);
    return json({ error: message }, 502);
  }
});
