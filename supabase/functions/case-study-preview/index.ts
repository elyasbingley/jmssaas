import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3.25.76";
import jpeg from "npm:jpeg-js@0.4.4";
import { decodeBase64, encodeBase64 } from "jsr:@std/encoding@1/base64";
import { equal } from "jsr:@std/assert@1/equal";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, url?: string) => Response.json({ url }, { status, headers: cors });
const marker = /^\[\[photo:([1-4])\]\]$/gm;
const text = (max: number, article = false) => z.string().trim().min(1).max(max)
  .refine(s => !/@|https?:|www\.|\$|\[|<|(?:\d[ ()+-]*){8}/i.test(article ? s.replace(marker, "") : s));
const schema = z.object({
  suburb: z.string().trim().regex(/^[A-Za-z][A-Za-z '-]{1,59}$/),
  title: text(120), body: text(6000, true), description: text(250),
  service: z.enum(["Roof leak or repair", "Roof inspection", "Gutters or downpipes", "Leak investigation",
    "Roof restoration", "Blocked drain", "Hot water problem", "Leaking tap or toilet", "Drip-Free House Call", "General plumbing", "Other / not sure"]),
  photos: z.array(z.object({ id: z.string().uuid(), alt: text(180) }).strict()).min(1).max(4),
}).strict().refine(({ body, photos }) =>
  Array.from(body.matchAll(marker)).every(match => Number(match[1]) <= photos.length)
);

const repo = "elyasbingley/bingley-growth-plan";
async function github(path: string, body?: unknown) {
  const response = await fetch("https://api.github.com/repos/" + repo + "/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + Deno.env.get("CASE_STUDY_GITHUB_TOKEN"),
      "User-Agent": "JMS-case-study", "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    console.error("Website request failed", path.split("/").slice(0, 2).join("/"), response.status);
    throw Error("Website review failed");
  }
  return response.json();
}

// Decode and re-encode to discard EXIF, including GPS. Keep work bounded on Edge.
function cleanPhoto(bytes: Uint8Array) {
  const decoded = jpeg.decode(bytes, {
    useTArray: true, maxResolutionInMP: 5, maxMemoryUsageInMB: 96, tolerantDecoding: false,
  });
  return encodeBase64(jpeg.encode({ data: decoded.data, width: decoded.width, height: decoded.height }, 85).data);
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization");
  const tenant = Deno.env.get("CASE_STUDY_TENANT_ID");
  if (req.method !== "POST" || !auth || !tenant || !Deno.env.get("CASE_STUDY_GITHUB_TOKEN")) return reply(403);
  try {
    // The caller's JWT and RLS govern every read. No Supabase service key.
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: auth } } });
    const { data: user } = await db.auth.getUser();
    if (!user.user) return reply(401);
    const input = await req.json();
    const id = z.string().uuid().parse(input.id);
    const read = () => db.from("case_study_approvals").select("job_card_id,draft,youtube_id")
      .eq("tenant_id", tenant).eq("id", id).single();
    const { data: approval } = await read();
    if (!approval || (input.youtube_id ?? null) !== approval.youtube_id || !equal(input.draft, approval.draft)) return reply(409);
    const { suburb, title, description, body, service, photos } = schema.parse(approval.draft);
    const job = approval.job_card_id;
    const { data: files } = await db.from("job_files").select("id,storage_path,size_bytes")
      .eq("tenant_id", tenant).eq("job_card_id", job).in("id", photos.map(p => p.id));
    if (files?.length !== photos.length) return reply(400);
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (slug.length < 5) return reply(400);
    const folder = "client/src/content/job-posts/";
    const path = folder + slug + ".json";
    const branch = "case-study/" + slug;
    const base = await github("commits/main");
    const tree = await github("git/trees/" + base.commit.tree.sha + "?recursive=1");
    if (tree.truncated || tree.tree.some((f: {path:string}) => f.path === path ||
      f.path === folder + "cards/" + slug + ".json" || f.path === "client/public/images/blog/jobs/" + slug)) return reply(409);
    // Keep the original file IDs in the approved draft. The short-lived web
    // copies travel only in this request. Older clients can still send originals.
    const copies = z.array(z.object({
      id: z.string().uuid(), jpeg: z.string().min(4).max(600000),
    }).strict()).min(1).max(4).optional().parse(input.copies);
    if (copies && copies.length !== photos.length) return reply(400);
    const images: string[] = [];
    for (const photo of photos) {
      const file = files.find(f => f.id === photo.id);
      if (!file || !file.storage_path.startsWith(tenant + "/" + job + "/") ||
        !/^[a-z0-9-]+\.jpe?g$/i.test(file.storage_path.split("/").at(-1)) ||
        file.storage_path.split("/").length !== 3) return reply(400);
      if (copies) {
        const copy = copies[images.length];
        if (!copy || copy.id !== photo.id) return reply(400);
        images.push(cleanPhoto(decodeBase64(copy.jpeg)));
        continue;
      }
      if (file.size_bytes > 6000000) return reply(400);
      const { data } = await db.storage.from("job-files").download(file.storage_path);
      if (!data || data.size > 6000000) return reply(400);
      images.push(cleanPhoto(new Uint8Array(await data.arrayBuffer())));
    }
    if (!equal((await read()).data, approval)) return reply(409);
    const published = photos.map(({ alt }, i) => ({ alt, src: "/images/blog/jobs/" + slug + "/" + (i+1) + ".jpg" }));
    const publishDate = new Intl.DateTimeFormat("sv-SE", {timeZone:"Australia/Sydney"}).format(new Date());
    const card = { ...(["Hot water problem","Leaking tap or toilet","Drip-Free House Call","General plumbing","Blocked drain","Leak investigation"].includes(service)?{trade:"plumbing"}:{}), ...(approval.youtube_id ? { youtubeId: approval.youtube_id } : {}), slug, title, description, publishDate, suburb, category: "Case Study", image: published[0]!.src };
    const entries = [
      { path, content: JSON.stringify({ ...card, service, photos: published, body }, null, 2) },
      { path: folder + "cards/" + slug + ".json", content: JSON.stringify(card, null, 2) },
    ] as Array<{path: string; content?: string; sha?: string}>;
    for (const [i, content] of images.entries()) {
      const blob = await github("git/blobs", { content, encoding: "base64" });
      entries.push({ path: "client/public" + published[i]!.src, sha: blob.sha });
    }
    const next = await github("git/trees", { base_tree: base.commit.tree.sha,
      tree: entries.map(e => ({ ...e, type: "blob", mode: "100644" })) });
    const commit = await github("git/commits", { tree: next.sha, parents: [base.sha], message: "Review " + title });
    await github("git/refs", { ref: "refs/heads/" + branch, sha: commit.sha });
    const pr = await github("pulls", { head: branch, base: "main", title, draft: true,
      body: "Check photo permission, orientation, privacy and job details in the website preview before publishing." });
    return reply(200, pr.html_url);
  } catch (err) {
    // Log field names or exception types only. Never log customer content.
    if (err instanceof z.ZodError) console.error("Invalid draft fields", err.issues.map(i => i.path.join(".")));
    else console.error("Review failed", err instanceof Error ? err.name : "unknown");
    return reply(400);
  }
});
