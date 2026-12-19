import { jobVideoId, jobVideoUrl } from "@jmssaas/shared";
import { CaseStudyWriter } from "./CaseStudyWriter";
import { webPhoto } from "../lib/webPhoto";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { suggest,plumbingService } from "../lib/caseStudyDraft";

type Props = {
  jobId: string;
  suburb: string;
  lines: string[];
  notes: string[];
  photos: { id: string; url: string }[];
};
type Draft = {
  suburb: string; service: string; title: string; description: string; body: string;
  photos: { id: string; alt: string }[];
};
type Approval = { youtube_id: string | null; id: string; draft: Draft | null };
const field = "mt-1 block w-full rounded-md border border-[var(--jms-border)] bg-[var(--jms-bg)] text-[var(--jms-text)] p-2 text-sm font-normal";
const button = "rounded-md bg-[var(--jms-accent)] px-4 py-2 font-semibold text-[var(--jms-bg)] disabled:opacity-50";

export function CaseStudy(props: Props) {
  const cache = useQueryClient();
  const key = ["case-study", props.jobId];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data, isError, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const result = await supabase.from("case_study_approvals").select("id,draft,youtube_id")
        .eq("job_card_id", props.jobId).maybeSingle();
      if (result.error) throw result.error;
      return result.data as Approval | null;
    },
  });
  async function toggle() {
    if (data && !window.confirm("Remove approval and delete this draft? Existing website copies remain.")) return;
    setBusy(true);
    setError("");
    try {
      const table = supabase.from("case_study_approvals");
      const action = data ? table.delete().eq("id", data.id) : table.insert({ job_card_id: props.jobId });
      const result = await action.select("id,draft,youtube_id").single();
      if (result.error) throw result.error;
      cache.setQueryData(key, data ? null : result.data);
    } catch {
      setError("Could not change approval. Check the job stage and retry.");
      await refetch();
    } finally { setBusy(false); }
  }
  const candidate=props.photos.length&&plumbingService([...props.lines,...props.notes]);
  return <section className="mb-6 rounded border border-[var(--jms-border)] bg-[var(--jms-surface)] p-6 text-[var(--jms-text)] accent-[var(--jms-accent)]" style={{ fontSize: "var(--jms-font-body)" }} aria-label="Case study">
    {!!candidate&&!data&&<p className="mb-2 font-semibold">Plumbing case study candidate · {candidate}. Review the photos and permissions before approving a private draft.</p>}
    {isError ? <button onClick={() => refetch()}>Could not check case study approval. Retry</button> :
      <label className="flex items-center gap-3 font-semibold">
        <input className="h-5 w-5" type="checkbox" checked={!!data} disabled={busy || data === undefined} onChange={toggle}/>
        Approved for case study
      </label>}
    <p className="mt-2 text-[var(--jms-text-muted)]">Private until you send a reviewed copy to GitHub. Reopening this job clears the draft.</p>
    {error && <p role="alert">{error}</p>}
    {data && !isError && <Editor key={data.id} {...props} approval={data}/>}
  </section>;
}

function Editor({ approval, suburb, photos, lines, notes, jobId }: Props & { approval: Approval }) {
  const cache = useQueryClient();
  const detected=plumbingService([...lines,...notes]);
  const [draft, set] = useState<Draft>(approval.draft ?? {
    suburb, title: "", body: "", description: "", service: detected||"Roof leak or repair", photos: [],
    ...(detected&&suburb?suggest(suburb,lines,notes):{}),
  });
  const [video, setVideo] = useState(jobVideoUrl(approval.youtube_id));
  const [savedVideo, setSavedVideo] = useState(approval.youtube_id);
  const videoId = jobVideoId(video);
  const invalidVideo = !!video.trim() && !videoId;
  const [checked, check] = useState(false);
  const [busy, lock] = useState(false);
  const [message, report] = useState("");
  const [url, link] = useState("");
  function edit(patch: Partial<Draft>) {
    set({ ...draft, ...patch });
    check(false);
    report("");
    link("");
  }
  const missing = draft.photos.some(p => !photos.some(f => f.id === p.id && f.url));
  async function prepare() {
      const copies: { id: string; jpeg: string }[] = [];
      for (const photo of draft.photos) {
        const number = copies.length + 1;
        report("Preparing website photo " + number + " of " + draft.photos.length + "…");
        const original = photos.find(f => f.id === photo.id);
        try {
          if (!original?.url) throw new Error("Photo missing");
          copies.push({ id: photo.id, jpeg: await webPhoto(original.url) });
        } catch {
          report("Could not prepare photo " + number + ". Refresh the job or choose another photo.");
          return;
        }
      }
      return copies;
  }
  async function checkSize() {
    lock(true);
    try {
      const copies = await prepare();
      if (copies) report("Website copies ready. " + copies.map((p, i) =>
        "Photo " + (i + 1) + " (" + Math.ceil(p.jpeg.length * 0.75 / 1000) + " KB)"
      ).join(", ") + ". Nothing sent.");
    } finally { lock(false); }
  }
  async function save(send: boolean) {
    lock(true);
    report("");
    try {
      const change = supabase.from("case_study_approvals").update({ draft, youtube_id: videoId }).eq("id", approval.id);
      const result = await (savedVideo ? change.eq("youtube_id", savedVideo) : change.is("youtube_id", null)).select("id").single();
      if (result.error) { report("Could not save. Reopen the job to check for changes on another device."); return; }
      setSavedVideo(videoId);
      cache.setQueryData(["case-study", jobId], { id: approval.id, draft, youtube_id: videoId });
      if (!send) { report("Private draft saved."); return; }
      const copies = await prepare();
      if (!copies) return;
      report("Creating the website preview…");
      const response = await supabase.functions.invoke("case-study-preview", { body: { id: approval.id, draft, copies, youtube_id: videoId } });
      if (response.error || !response.data?.url) {
        report("Draft saved. Check the website connection and existing GitHub previews before retrying.");
        return;
      }
      report("");
      link(response.data.url);
      check(false);
    } catch { report("Could not confirm the save. Check your connection and approval."); }
    finally { lock(false); }
  }
  return <details className="mt-4">
    <summary className="cursor-pointer font-semibold text-[var(--jms-accent)]">Review case study</summary>
    <fieldset disabled={busy} className="mt-4 space-y-4">
      <CaseStudyWriter jobId={jobId} approvalId={approval.id} selected={draft.photos}
        hasText={!!(draft.title || draft.description || draft.body)} apply={edit} />
      <label className="block font-semibold">Job suburb only
        <input className={field} value={draft.suburb} onChange={e => edit({ suburb: e.target.value })}/>
      </label>
      <label className="block font-semibold">Enquiry type
        <select className={field} value={draft.service} onChange={e => edit({ service: e.target.value })}>
          {["Roof leak or repair", "Roof inspection", "Gutters or downpipes", "Leak investigation", "Roof restoration", "Blocked drain", "Hot water problem", "Leaking tap or toilet", "Drip-Free House Call", "General plumbing", "Other / not sure"].map(s => <option key={s}>{s}</option>)}
        </select>
      </label>
      <button className={button} disabled={!draft.suburb.trim() || !(lines.length || notes.length)}
        onClick={() => {
          if (!(draft.title || draft.body || draft.description) || confirm("Replace the current text with suggestions?"))
            edit(suggest(draft.suburb.trim(), lines, notes));
        }}>Suggest text from invoices and notes</button>
      <p>Check the suggested topics against the work completed. Describe what you found, what you did and the result.</p>
      {(["title", "description", "body"] as const).map(k => <label key={k} className="block font-semibold">
        {{ title: "Headline", description: "Short summary", body: "Case study" }[k]}
        <textarea rows={k === "body" ? 9 : 2} maxLength={{title:120,description:250,body:6000}[k]}
          className={field} value={draft[k]} onChange={e => edit({ [k]: e.target.value })}/>
      </label>)}
      <label className="block font-semibold">YouTube Short (optional)
        <input className={field} value={video} placeholder="Paste the link for this job only"
          onChange={e => { setVideo(e.target.value); edit({}); }} />
      </label>
      {invalidVideo ? <p role="alert">Enter a YouTube video link or clear the field.</p> :
        videoId && <a href={jobVideoUrl(videoId)} target="_blank" rel="noreferrer" className="underline">Check this job’s video on YouTube ↗</a>}
      <p>Choose 1–4 JPEG photos. Website copies are compressed automatically. Originals stay in JMS. The first selected photo is the cover. Check for faces, house numbers and other private details.</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {photos.filter(p => p.url).map(p => {
          const index = draft.photos.findIndex(x => x.id === p.id);
          return <button key={p.id} aria-pressed={index >= 0} disabled={index < 0 && draft.photos.length >= 4}
            onClick={() => edit({ photos: index >= 0 ? draft.photos.filter(x => x.id !== p.id) : [...draft.photos, { id: p.id, alt: "" }] })}>
            <img className="aspect-square w-full rounded object-cover" src={p.url} alt="Job photo"/>
            {index < 0 ? "Select" : index === 0 ? "✓ Cover" : "✓ Photo " + (index + 1)}
          </button>;
        })}
      </div>
      {draft.photos.map((p,i) => <label key={p.id} className="block font-semibold">Photo {i+1} description
        <input className={field} maxLength={180} value={p.alt} onChange={e => edit({ photos: draft.photos.map(x => x.id === p.id ? {...x, alt:e.target.value} : x) })}/>
      </label>)}
      {missing && <button onClick={() => edit({photos:[]})}>Some photos are unavailable. Clear selection</button>}
      <div className="flex flex-wrap gap-3">
        <button className={button} disabled={invalidVideo} onClick={() => save(false)}>Save private draft</button>
        <button type="button" className="rounded-md border border-[var(--jms-border)] px-4 py-2 font-semibold disabled:opacity-50"
          disabled={missing || !draft.photos.length} onClick={checkSize}>Check compressed sizes</button>
      </div>
      <label className="block"><input type="checkbox" checked={checked} onChange={e => check(e.target.checked)}/> I approve sending this draft to GitHub and have permission to share these photos and any linked video from this job, and have checked the text for accuracy and private details.</label>
      <button className={button} disabled={invalidVideo || !checked || missing || !draft.photos.length || draft.photos.some(p => !p.alt.trim()) ||
        ![draft.suburb,draft.title,draft.description,draft.body].every(t => t.trim())}
        onClick={() => save(true)}>Send to GitHub for website review</button>
      <p role="status">{message}{url && <a href={url} className="text-[var(--jms-accent)] underline" target="_blank" rel="noreferrer">Review website pull request</a>}</p>
    </fieldset>
  </details>;
}
