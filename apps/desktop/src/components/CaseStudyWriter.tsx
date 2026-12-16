import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { BlogPost } from "@jmssaas/shared";
import { supabase } from "../lib/supabase";
import { adaptDraft } from "../lib/adaptCaseStudy";

type Props = {
  jobId: string;
  approvalId: string;
  selected: { id: string; alt: string }[];
  hasText: boolean;
  apply: (patch: ReturnType<typeof adaptDraft>) => void;
};

const action = "rounded border border-[var(--jms-border)] px-3 py-2 font-semibold text-[var(--jms-accent)] disabled:opacity-50";

export function CaseStudyWriter({ jobId, approvalId, selected, hasText, apply }: Props) {
  const cache = useQueryClient();
  const [working, setWorking] = useState(false);
  const [message, report] = useState("");
  const [post, show] = useState<BlogPost | null>(null);
  const [ready, setReady] = useState(false);

  async function load(generate: boolean) {
    setWorking(true);
    report("");
    setReady(false);
    try {
      const approval = await supabase.from("case_study_approvals").select("id")
        .eq("job_card_id", jobId).eq("id", approvalId).single();
      if (!approval.data || approval.error) {
        report("Check the job approval and your connection, then reopen the job.");
        return;
      }
      const lookup = () => supabase.from("blog_posts").select("*").eq("job_card_id", jobId).maybeSingle();
      let result = await lookup();
      if (result.error) throw result.error;
      if (!result.data && !generate) {
        const photos = await supabase.from("job_files").select("id")
          .eq("job_card_id", jobId).eq("marketing_ok", true).not("marketing_path", "is", null).limit(4);
        if (photos.error) throw photos.error;
        if (!photos.data?.length) {
          report("In Diary → Files, mark at least one suitable photo OK for marketing. This makes a public copy. Then check again.");
          return;
        }
        setReady(true);
        report("Claude will receive the job title, description, suburb, job notes, invoice or quote descriptions and up to four recent photos marked OK for marketing. These can differ from your selection below. Check those records for personal details before continuing. API charges may apply.");
        return;
      }
      if (!result.data) {
        const response = await supabase.functions.invoke("blog-draft", { body: { job_card_id: jobId } });
        const entry = response.data?.results?.[0];
        if (response.error || entry?.error || (entry?.drafted && entry.job_card_id !== jobId)) {
          report("Could not confirm this draft. Check More → Blog Posts and the Claude setup before retrying.");
          return;
        }
        void cache.invalidateQueries({ queryKey: ["blog"] });
        result = await lookup();
        if (result.error || !result.data) {
          report("No new draft was found for this job. Check its marketing photos and Blog Posts settings.");
          return;
        }
      }
      const row = result.data as BlogPost;
      if (row.job_card_id !== jobId || row.status !== "draft") {
        report("This job already has a Blog Posts record. Check More → Blog Posts → History before creating another article.");
        return;
      }
      show(row);
    } catch {
      report("Could not load the AI writer. Check More → Blog Posts → Settings. Manual editing is still available.");
    } finally {
      setWorking(false);
    }
  }

  return <section aria-label="AI draft" className="rounded border border-[var(--jms-border)] p-4 space-y-3">
    <p className="font-semibold">Draft with Claude</p>
    <p>Find a draft for this job or create one in Blog Posts. You can review it before copying the text here. Nothing is published by this step.</p>
    {!post && <button type="button" className={action} disabled={working} onClick={() => load(false)}>
      {working ? "Working…" : "Check this job for an AI draft"}
    </button>}
    <p role="status">{message}</p>
    {ready && <button type="button" className={action} disabled={working} onClick={() => load(true)}>Send job details to Claude and draft</button>}
    {post && <>
      <p className="font-semibold">{post.title}</p>
      <p>{post.description}</p>
      <div className="max-h-80 overflow-auto whitespace-pre-wrap break-words">{post.body}</div>
      {post.concerns?.map((note, i) => <p key={i} style={{ color: "var(--jms-warning)" }}>Check before publishing — {note}</p>)}
      <p>Verify the work and outcome. Your photo selection and existing captions stay in place. The original remains in Blog Posts. Publish through one workflow only.</p>
      <button type="button" className={action} onClick={() => {
        if (hasText && !window.confirm("Replace the editor text with this draft? Your saved version stays unchanged until you save.")) return;
        apply(adaptDraft(post, selected));
        show(null);
        report("Copied into the editor. Check the suburb, text and captions before saving.");
      }}>Use this draft</button>
      <button type="button" className="ml-3" onClick={() => show(null)}>Dismiss</button>
    </>}
  </section>;
}
