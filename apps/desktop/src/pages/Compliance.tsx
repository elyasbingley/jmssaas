import { useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  COMPLIANCE_CATEGORIES,
  COMPLIANCE_DOC_TYPES,
  compareCompliance,
  complianceDocTypeLabel,
  complianceStatus,
  complianceStatusText,
  complianceToday,
  type ComplianceCategory,
  type ComplianceDocument,
  type ComplianceFile,
  type ComplianceShare,
  type ComplianceStatus,
} from "@jmssaas/shared";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth-context";
import { getErrorMessage } from "../lib/errors";
import { functionErrorMessage } from "../lib/marketing-photo";
import { ThemedButton } from "../components/theme/ThemedButton";
import { ThemedModal } from "../components/theme/ThemedModal";

// More > Compliance (see COMPLIANCE.md): the company's insurances and
// licences, each person's tickets, and vehicle and equipment due dates.
// Alerts go out 60, 30 and 7 days before something expires and once it has
// (process-follow-ups). Documents can be emailed to a builder or client
// (compliance-send). Staff add their own tickets from the phone.

type Tab = "attention" | ComplianceCategory | "sent";
const KEY = ["compliance"];
const muted = { color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" } as const;
const body = { color: "var(--jms-text)", fontSize: "var(--jms-font-body)" } as const;
const inputClass = "w-full rounded border px-2 py-1.5 focus:outline-none";
const inputStyle = { backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" } as const;
const labelClass = "mb-1 block uppercase tracking-wide";
const STATUS_COLOUR: Record<ComplianceStatus, string> = {
  expired: "var(--jms-danger)",
  due_soon: "var(--jms-warning)",
  due: "var(--jms-warning)",
  current: "var(--jms-accent)",
  no_expiry: "var(--jms-text-muted)",
};

interface Person {
  id: string;
  full_name: string;
  role: string;
}

function fmtDate(iso: string | null) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export default function CompliancePage() {
  const [params, setParams] = useSearchParams();
  const tabs: Tab[] = ["attention", "company", "staff", "vehicle", "equipment", "sent"];
  const tab = tabs.includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "attention";
  const setTab = (t: Tab) => setParams(t === "attention" ? {} : { tab: t }, { replace: true });
  const today = complianceToday();
  const [showArchived, setShowArchived] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ mode: "add" | "edit" | "renew"; doc?: ComplianceDocument; category?: ComplianceCategory } | null>(null);
  const [sending, setSending] = useState<string[] | null>(null);

  const docs = useQuery({
    queryKey: [...KEY, "docs"],
    queryFn: async () => {
      const { data, error } = await supabase.from("compliance_documents").select("*");
      if (error) throw error;
      return data as ComplianceDocument[];
    },
  });
  const files = useQuery({
    queryKey: [...KEY, "files"],
    queryFn: async () => {
      const { data, error } = await supabase.from("compliance_files").select("*").order("created_at");
      if (error) throw error;
      return data as ComplianceFile[];
    },
  });
  const people = useQuery({
    queryKey: [...KEY, "people"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("id, full_name, role").order("full_name");
      if (error) throw error;
      return data as Person[];
    },
  });

  const all = docs.data ?? [];
  const active = all.filter((d) => !d.archived_at);
  const visible = showArchived ? all : active;
  const names = new Map((people.data ?? []).map((p) => [p.id, p.full_name]));
  const filesByDoc = useMemo(() => {
    const m = new Map<string, ComplianceFile[]>();
    for (const f of files.data ?? []) m.set(f.document_id, [...(m.get(f.document_id) ?? []), f]);
    return m;
  }, [files.data]);
  const counts = { expired: 0, due: 0 };
  for (const d of active) {
    const s = complianceStatus(d.expiry_date, today).status;
    if (s === "expired") counts.expired++;
    else if (s === "due" || s === "due_soon") counts.due++;
  }
  const attention = active
    .filter((d) => ["expired", "due_soon", "due"].includes(complianceStatus(d.expiry_date, today).status))
    .sort(compareCompliance);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const rowProps = { today, names, filesByDoc, selected, onToggle: toggle, onEdit: setEditing, onSend: (id: string) => setSending([id]) };
  const loadError = docs.error ?? files.error ?? people.error;

  return (
    <div className="mx-auto max-w-6xl p-6" style={{ fontFamily: "var(--jms-font)" }}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h1 className="uppercase tracking-widest" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-title)" }}>
          Compliance
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          {selected.size ? (
            <ThemedButton variant="secondary" onClick={() => setSending([...selected])} data-testid="send-selected">
              ✉ Send {selected.size} selected
            </ThemedButton>
          ) : null}
          <ThemedButton onClick={() => setEditing({ mode: "add", category: tab === "attention" || tab === "sent" ? "company" : tab })} data-testid="add-document">
            + Add document
          </ThemedButton>
        </div>
      </div>
      <p className="mb-4 max-w-3xl" style={muted}>
        Insurances, licences, staff tickets, and vehicle and equipment due dates. Admins (and the person, for their own tickets) are alerted 60, 30 and 7 days before
        something expires, and when it does. Tick documents to email them to a builder or client.
      </p>

      <div className="mb-4 flex flex-wrap gap-3" data-testid="summary">
        <Chip colour="var(--jms-danger)" label="Expired" value={counts.expired} onClick={() => setTab("attention")} />
        <Chip colour="var(--jms-warning)" label="Due in 60 days" value={counts.due} onClick={() => setTab("attention")} />
        <Chip colour="var(--jms-accent)" label="On file" value={active.length} />
      </div>

      {loadError ? <p className="mb-4" style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>{getErrorMessage(loadError, "Couldn't load compliance documents")}</p> : null}

      <div className="mb-4 flex flex-wrap items-end justify-between gap-2" style={{ borderBottom: "1px solid var(--jms-border)" }}>
        <div className="flex flex-wrap gap-1">
          {(
            [
              ["attention", `Needs attention${attention.length ? ` · ${attention.length}` : ""}`],
              ["company", "Company"],
              ["staff", "Staff"],
              ["vehicle", "Vehicles"],
              ["equipment", "Equipment"],
              ["sent", "Sent"],
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className="border-b-2 px-4 py-2 font-semibold uppercase tracking-wide"
              style={
                tab === key
                  ? { borderColor: "var(--jms-accent)", color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }
                  : { borderColor: "transparent", color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }
              }
              data-testid={`tab-${key}`}
            >
              {label}
            </button>
          ))}
        </div>
        {tab !== "attention" && tab !== "sent" ? (
          <label className="mb-2 flex items-center gap-2" style={muted}>
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} style={{ accentColor: "var(--jms-accent)" }} />
            Show renewed and archived
          </label>
        ) : null}
      </div>

      {tab === "attention" ? (
        docs.data && attention.length === 0 ? (
          <p style={body}>Nothing has expired or is due in the next 60 days.</p>
        ) : (
          <DocTable docs={attention} showOwner {...rowProps} />
        )
      ) : null}
      {tab === "company" ? <DocTable docs={visible.filter((d) => d.category === "company").sort(compareCompliance)} {...rowProps} empty="No company documents yet. Add your public liability, workers comp and contractor licence." /> : null}
      {tab === "staff" ? (
        <Grouped
          docs={visible.filter((d) => d.category === "staff")}
          groupOf={(d) => d.profile_id ?? ""}
          groupLabel={(k) => names.get(k) ?? "Former staff"}
          groupOrder={(people.data ?? []).map((p) => p.id)}
          onAdd={(k) => setEditing({ mode: "add", category: "staff", doc: { profile_id: k } as ComplianceDocument })}
          empty="No staff tickets yet. Staff can add their own from the phone (More > Compliance), or add them here."
          rowProps={rowProps}
        />
      ) : null}
      {tab === "vehicle" || tab === "equipment" ? (
        <Grouped
          docs={visible.filter((d) => d.category === tab)}
          groupOf={(d) => d.subject ?? ""}
          groupLabel={(k) => k}
          onAdd={(k) => setEditing({ mode: "add", category: tab, doc: { subject: k } as ComplianceDocument })}
          empty={tab === "vehicle" ? "No vehicles yet. Add each ute's rego, CTP and insurance." : "No equipment yet. Add test and tag, harness and ladder inspections."}
          rowProps={rowProps}
        />
      ) : null}
      {tab === "sent" ? <SentList names={names} /> : null}

      {editing ? (
        <DocForm
          key={`${editing.mode}-${editing.doc?.id ?? "new"}`}
          mode={editing.mode}
          doc={editing.doc}
          category={editing.category ?? editing.doc?.category ?? "company"}
          people={people.data ?? []}
          subjects={[...new Set(all.filter((d) => d.subject).map((d) => d.subject!))].sort()}
          files={editing.doc?.id ? filesByDoc.get(editing.doc.id) ?? [] : []}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {sending ? (
        <SendModal
          docs={sending.map((id) => all.find((d) => d.id === id)).filter((d): d is ComplianceDocument => !!d)}
          filesByDoc={filesByDoc}
          names={names}
          today={today}
          onClose={(sent) => {
            setSending(null);
            if (sent) setSelected(new Set());
          }}
        />
      ) : null}
    </div>
  );
}

function Chip({ colour, label, value, onClick }: { colour: string; label: string; value: number; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="rounded px-4 py-2 text-left"
      style={{ border: `1px solid ${value ? colour : "var(--jms-border)"}`, backgroundColor: "var(--jms-surface)", cursor: onClick ? "pointer" : "default" }}
    >
      <span className="block font-bold" style={{ color: value ? colour : "var(--jms-text-muted)", fontSize: "var(--jms-font-title)" }}>
        {value}
      </span>
      <span className="uppercase tracking-wide" style={muted}>
        {label}
      </span>
    </button>
  );
}

interface RowProps {
  today: string;
  names: Map<string, string>;
  filesByDoc: Map<string, ComplianceFile[]>;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onEdit: (e: { mode: "edit" | "renew"; doc: ComplianceDocument }) => void;
  onSend: (id: string) => void;
}

function Grouped({
  docs,
  groupOf,
  groupLabel,
  groupOrder,
  onAdd,
  empty,
  rowProps,
}: {
  docs: ComplianceDocument[];
  groupOf: (d: ComplianceDocument) => string;
  groupLabel: (k: string) => string;
  groupOrder?: string[];
  onAdd: (k: string) => void;
  empty: string;
  rowProps: RowProps;
}) {
  const groups = new Map<string, ComplianceDocument[]>();
  for (const d of docs) groups.set(groupOf(d), [...(groups.get(groupOf(d)) ?? []), d]);
  // Staff: everyone in the team, even with nothing on file yet.
  for (const k of groupOrder ?? []) if (!groups.has(k)) groups.set(k, []);
  const keys = [...groups.keys()].sort((a, b) =>
    groupOrder ? (groupOrder.indexOf(a) === -1 ? 1e9 : groupOrder.indexOf(a)) - (groupOrder.indexOf(b) === -1 ? 1e9 : groupOrder.indexOf(b)) : a.localeCompare(b)
  );
  if (!keys.length) return <p style={body}>{empty}</p>;
  return (
    <div className="space-y-5">
      {keys.map((k) => (
        <section key={k} data-testid="group">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-bold uppercase tracking-wide" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
              {groupLabel(k)}
            </h2>
            <button type="button" onClick={() => onAdd(k)} className="font-semibold hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
              + Add
            </button>
          </div>
          {groups.get(k)!.length ? <DocTable docs={groups.get(k)!.sort(compareCompliance)} {...rowProps} /> : <p style={muted}>Nothing on file.</p>}
        </section>
      ))}
    </div>
  );
}

function DocTable({ docs, showOwner, empty, ...p }: RowProps & { docs: ComplianceDocument[]; showOwner?: boolean; empty?: string }) {
  if (!docs.length) return <p style={body}>{empty ?? "Nothing here."}</p>;
  return (
    <div className="overflow-hidden rounded" style={{ border: "1px solid var(--jms-border)" }}>
      {docs.map((d, i) => (
        <DocRow key={d.id} doc={d} showOwner={showOwner} first={i === 0} {...p} />
      ))}
    </div>
  );
}

function DocRow({ doc, showOwner, first, today, names, filesByDoc, selected, onToggle, onEdit, onSend }: RowProps & { doc: ComplianceDocument; showOwner?: boolean; first: boolean }) {
  const queryClient = useQueryClient();
  const { status } = complianceStatus(doc.expiry_date, today);
  const docFiles = filesByDoc.get(doc.id) ?? [];
  const [err, setErr] = useState<string | null>(null);
  const owner = doc.category === "staff" ? names.get(doc.profile_id ?? "") ?? "Former staff" : doc.subject;
  const archive = useMutation({
    mutationFn: async (archived: boolean) => {
      const { error } = await supabase.from("compliance_documents").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", doc.id);
      if (error) throw error;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
    onError: (e) => setErr(getErrorMessage(e, "Couldn't change it")),
  });
  const open = async (f: ComplianceFile) => {
    const { data, error } = await supabase.storage.from("job-files").createSignedUrl(f.storage_path, 300);
    if (error || !data) setErr(getErrorMessage(error, "Couldn't open the file"));
    else window.open(data.signedUrl, "_blank", "noopener");
  };

  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5"
      style={{ borderTop: first ? undefined : "1px solid var(--jms-border)", backgroundColor: "var(--jms-surface)", opacity: doc.archived_at ? 0.55 : 1 }}
      data-testid="doc-row"
    >
      <input
        type="checkbox"
        checked={selected.has(doc.id)}
        onChange={() => onToggle(doc.id)}
        aria-label={`Select ${doc.title}`}
        disabled={!!doc.archived_at}
        style={{ accentColor: "var(--jms-accent)" }}
      />
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLOUR[status] }} title={status} />
      <div className="min-w-[220px] flex-1">
        <p className="font-semibold" style={body}>
          {doc.title}
          {showOwner && owner ? <span style={{ color: "var(--jms-text-muted)", fontWeight: 400 }}> · {owner}</span> : null}
        </p>
        <p style={muted}>
          {[complianceDocTypeLabel(doc.category, doc.doc_type), doc.reference_number && `No. ${doc.reference_number}`, doc.issuer, doc.cover_amount && `Cover ${doc.cover_amount}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {err ? <p style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-label)" }}>{err}</p> : null}
      </div>
      <div className="w-44 shrink-0">
        <p className="font-semibold" style={{ color: STATUS_COLOUR[status], fontSize: "var(--jms-font-label)" }}>
          {doc.archived_at ? (doc.replaced_by ? "Renewed" : "Archived") : complianceStatusText(doc.expiry_date, today)}
        </p>
        {doc.expiry_date ? <p style={muted}>{fmtDate(doc.expiry_date)}</p> : null}
      </div>
      <div className="flex w-28 shrink-0 flex-wrap gap-1">
        {docFiles.length ? (
          docFiles.map((f, i) => (
            <button key={f.id} type="button" onClick={() => void open(f)} className="hover:underline" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }}>
              📄 {docFiles.length > 1 ? i + 1 : "View"}
            </button>
          ))
        ) : (
          <span style={{ ...muted, color: "var(--jms-warning)" }}>No file</span>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-3" style={{ fontSize: "var(--jms-font-label)" }}>
        {!doc.archived_at ? (
          <>
            <RowAction onClick={() => onEdit({ mode: "renew", doc })}>Renew</RowAction>
            <RowAction onClick={() => onEdit({ mode: "edit", doc })}>Edit</RowAction>
            <RowAction onClick={() => onSend(doc.id)}>Send</RowAction>
            <RowAction onClick={() => window.confirm(`Archive "${doc.title}"? It stops alerting and moves out of the lists.`) && archive.mutate(true)}>Archive</RowAction>
          </>
        ) : (
          <RowAction onClick={() => archive.mutate(false)}>Restore</RowAction>
        )}
      </div>
    </div>
  );
}

function RowAction({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="font-semibold uppercase tracking-wide hover:underline" style={{ color: "var(--jms-accent)" }}>
      {children}
    </button>
  );
}

// Add, edit or renew. Renewing creates a new document (with the new dates
// and certificate) and archives the old one, so the history stays.
function DocForm({
  mode,
  doc,
  category: initialCategory,
  people,
  subjects,
  files,
  onClose,
}: {
  mode: "add" | "edit" | "renew";
  doc?: ComplianceDocument;
  category: ComplianceCategory;
  people: Person[];
  subjects: string[];
  files: ComplianceFile[];
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const isEdit = mode === "edit";
  const isRenew = mode === "renew";
  const [category, setCategory] = useState<ComplianceCategory>(doc?.category ?? initialCategory);
  const [profileId, setProfileId] = useState(doc?.profile_id ?? "");
  const [subject, setSubject] = useState(doc?.subject ?? "");
  const [docType, setDocType] = useState(doc?.doc_type ?? COMPLIANCE_DOC_TYPES[category][0]!.key);
  const [title, setTitle] = useState(doc?.title ?? "");
  const [reference, setReference] = useState(doc?.reference_number ?? "");
  const [issuer, setIssuer] = useState(doc?.issuer ?? "");
  const [cover, setCover] = useState(doc?.cover_amount ?? "");
  const [issueDate, setIssueDate] = useState(isRenew ? "" : doc?.issue_date ?? "");
  const [expiryDate, setExpiryDate] = useState(isRenew ? "" : doc?.expiry_date ?? "");
  const [notes, setNotes] = useState(doc?.notes ?? "");
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [removeFileIds, setRemoveFileIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const types = COMPLIANCE_DOC_TYPES[category];
  const typeLabel = types.find((t) => t.key === docType)?.label ?? "Other";
  const meta = COMPLIANCE_CATEGORIES.find((c) => c.key === category)!;

  const save = useMutation({
    mutationFn: async () => {
      if (!profile) throw new Error("Not signed in");
      const finalTitle = title.trim() || (docType === "other" ? "" : typeLabel.replace(/ \(.*\)$/, ""));
      if (!finalTitle) throw new Error("Give it a name.");
      if (category === "staff" && !profileId) throw new Error("Pick who this belongs to.");
      if ((category === "vehicle" || category === "equipment") && !subject.trim()) throw new Error(`Say which ${meta.subjectLabel?.toLowerCase()} this is for.`);
      if (isRenew && !expiryDate) throw new Error("Enter the new expiry date (or edit the old one if it doesn't expire).");
      if (issueDate && expiryDate && expiryDate < issueDate) throw new Error("The expiry date is before the issue date.");
      const row = {
        tenant_id: profile.tenant_id,
        category,
        profile_id: category === "staff" ? profileId : null,
        subject: category === "vehicle" || category === "equipment" ? subject.trim() : null,
        doc_type: docType,
        title: finalTitle,
        reference_number: reference.trim() || null,
        issuer: issuer.trim() || null,
        cover_amount: cover.trim() || null,
        issue_date: issueDate || null,
        expiry_date: expiryDate || null,
        notes: notes.trim() || null,
      };
      let id = doc?.id;
      if (isEdit && id) {
        const { error: e } = await supabase.from("compliance_documents").update(row).eq("id", id);
        if (e) throw e;
      } else {
        const { data, error: e } = await supabase.from("compliance_documents").insert({ ...row, created_by: profile.id }).select("id").single();
        if (e) throw e;
        id = data.id as string;
        if (isRenew && doc) {
          const { error: e2 } = await supabase.from("compliance_documents").update({ archived_at: new Date().toISOString(), replaced_by: id }).eq("id", doc.id);
          if (e2) throw e2;
        }
      }
      for (const f of newFiles) {
        const fileId = crypto.randomUUID();
        const ext = (f.name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] ?? "pdf").toLowerCase();
        const fileName = `${fileId}.${ext}`;
        const path = `${profile.tenant_id}/compliance-${id}/${fileName}`;
        const { error: upErr } = await supabase.storage.from("job-files").upload(path, f, { contentType: f.type || undefined });
        if (upErr) throw upErr;
        const { error: rowErr } = await supabase.from("compliance_files").insert({
          id: fileId,
          tenant_id: profile.tenant_id,
          document_id: id,
          storage_path: path,
          file_name: fileName,
          mime_type: f.type || null,
          size_bytes: f.size,
          uploaded_by: profile.id,
        });
        if (rowErr) throw rowErr;
      }
      for (const f of files.filter((x) => removeFileIds.has(x.id))) {
        await supabase.storage.from("job-files").remove([f.storage_path]);
        const { error: e } = await supabase.from("compliance_files").delete().eq("id", f.id);
        if (e) throw e;
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
      onClose();
    },
    onError: (e) => setError(getErrorMessage(e, "Couldn't save it")),
  });
  const remove = useMutation({
    mutationFn: async () => {
      if (!doc) return;
      if (files.length) await supabase.storage.from("job-files").remove(files.map((f) => f.storage_path));
      const { error: e } = await supabase.from("compliance_documents").delete().eq("id", doc.id);
      if (e) throw e;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
      onClose();
    },
    onError: (e) => setError(getErrorMessage(e, "Couldn't delete it")),
  });

  return (
    <ThemedModal open onClose={onClose} title={isRenew ? `Renew: ${doc?.title}` : isEdit ? "Edit document" : "Add document"}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          save.mutate();
        }}
        data-testid="doc-form"
      >
        {isRenew ? <p style={muted}>Enter the new dates and attach the new certificate. The old one is kept under "Show renewed and archived".</p> : null}
        {!isEdit && !isRenew ? (
          <div>
            <span className={labelClass} style={muted}>
              Type of document
            </span>
            <div className="flex flex-wrap gap-1">
              {COMPLIANCE_CATEGORIES.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => {
                    setCategory(c.key);
                    setDocType(COMPLIANCE_DOC_TYPES[c.key][0]!.key);
                  }}
                  className="rounded px-3 py-1 font-semibold"
                  style={{
                    border: "1px solid var(--jms-accent)",
                    backgroundColor: category === c.key ? "var(--jms-accent)" : "transparent",
                    color: category === c.key ? "var(--jms-bg)" : "var(--jms-accent)",
                    fontSize: "var(--jms-font-label)",
                  }}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {category === "staff" ? (
          <Field label="Whose is it">
            <select value={profileId} onChange={(e) => setProfileId(e.target.value)} className={inputClass} style={inputStyle} aria-label="Whose is it" disabled={isRenew}>
              <option value="">Pick a person</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {category === "vehicle" || category === "equipment" ? (
          <Field label={meta.subjectLabel!}>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              list="compliance-subjects"
              className={inputClass}
              style={inputStyle}
              placeholder={category === "vehicle" ? "e.g. Hilux XYZ-12A" : "e.g. Harness 2, Makita drill kit"}
              aria-label={meta.subjectLabel}
              disabled={isRenew}
            />
            <datalist id="compliance-subjects">
              {subjects.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="What it is">
            <select value={docType} onChange={(e) => setDocType(e.target.value)} className={inputClass} style={inputStyle} aria-label="What it is">
              {types.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Name">
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} style={inputStyle} placeholder={docType === "other" ? "e.g. Roof plumbing endorsement" : typeLabel.replace(/ \(.*\)$/, "")} aria-label="Name" />
          </Field>
          <Field label={category === "company" && /insurance|liability|comp|indemnity|works/.test(docType) ? "Policy number" : "Number"}>
            <input value={reference} onChange={(e) => setReference(e.target.value)} className={inputClass} style={inputStyle} aria-label="Number" />
          </Field>
          <Field label={category === "company" && /insurance|liability|comp|indemnity|works/.test(docType) ? "Insurer" : "Issued by"}>
            <input value={issuer} onChange={(e) => setIssuer(e.target.value)} className={inputClass} style={inputStyle} aria-label="Issued by" />
          </Field>
          {category === "company" ? (
            <Field label="Cover amount">
              <input value={cover} onChange={(e) => setCover(e.target.value)} className={inputClass} style={inputStyle} placeholder="e.g. $20M" aria-label="Cover amount" />
            </Field>
          ) : null}
          <Field label="Issued">
            <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className={inputClass} style={inputStyle} aria-label="Issued" />
          </Field>
          <Field label="Expires (leave empty if it doesn't)">
            <input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className={inputClass} style={inputStyle} aria-label="Expires" />
          </Field>
        </div>
        <Field label="Notes">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={inputClass} style={inputStyle} aria-label="Notes" />
        </Field>
        <Field label="Certificate (PDF or photos)">
          {isEdit && files.length ? (
            <ul className="mb-2 space-y-1">
              {files.map((f, i) => (
                <li key={f.id} className="flex items-center gap-2" style={muted}>
                  <span style={{ textDecoration: removeFileIds.has(f.id) ? "line-through" : undefined }}>File {i + 1}</span>
                  <button
                    type="button"
                    className="hover:underline"
                    style={{ color: removeFileIds.has(f.id) ? "var(--jms-accent)" : "var(--jms-danger)" }}
                    onClick={() =>
                      setRemoveFileIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(f.id)) next.delete(f.id);
                        else next.add(f.id);
                        return next;
                      })
                    }
                  >
                    {removeFileIds.has(f.id) ? "Keep" : "Remove"}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <input
            type="file"
            multiple
            accept="application/pdf,image/*"
            onChange={(e) => setNewFiles([...(e.target.files ?? [])])}
            style={{ ...muted, color: "var(--jms-text)" }}
            aria-label="Certificate files"
          />
        </Field>
        {error ? <p style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>{error}</p> : null}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <ThemedButton type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving..." : isRenew ? "Save renewal" : "Save"}
          </ThemedButton>
          <ThemedButton type="button" variant="secondary" onClick={onClose}>
            Cancel
          </ThemedButton>
          {isEdit ? (
            <button
              type="button"
              className="ml-auto hover:underline"
              style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-label)" }}
              onClick={() => window.confirm(`Delete "${doc?.title}" and its files for good? Archive keeps it instead.`) && remove.mutate()}
            >
              Delete
            </button>
          ) : null}
        </div>
      </form>
    </ThemedModal>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className={labelClass} style={muted}>
        {label}
      </span>
      {children}
    </div>
  );
}

function SendModal({
  docs,
  filesByDoc,
  names,
  today,
  onClose,
}: {
  docs: ComplianceDocument[];
  filesByDoc: Map<string, ComplianceFile[]>;
  names: Map<string, string>;
  today: string;
  onClose: (sent: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const noFile = docs.filter((d) => !(filesByDoc.get(d.id) ?? []).length);
  const expired = docs.filter((d) => complianceStatus(d.expiry_date, today).status === "expired");
  const send = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.functions.invoke("compliance-send", {
        body: { document_ids: docs.map((d) => d.id), to_email: email.trim(), to_name: name.trim(), message: message.trim() },
      });
      if (error) throw new Error(await functionErrorMessage(error, "Couldn't send it"));
    },
    onSuccess: () => {
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: [...KEY, "shares"] });
    },
  });

  return (
    <ThemedModal open onClose={() => onClose(done)} title={docs.length === 1 ? `Send: ${docs[0]!.title}` : `Send ${docs.length} documents`}>
      {done ? (
        <div className="space-y-4" data-testid="send-done">
          <p style={body}>
            Sent to {name.trim() || email.trim()}. Replies come back to your email. It's listed under <strong>Sent</strong>.
          </p>
          <ThemedButton onClick={() => onClose(true)}>Done</ThemedButton>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
          data-testid="send-form"
        >
          <ul className="space-y-1" style={body}>
            {docs.map((d) => (
              <li key={d.id}>
                📄 {d.title}
                {d.category === "staff" ? ` (${names.get(d.profile_id ?? "") ?? "staff"})` : d.subject ? ` (${d.subject})` : ""}
                <span style={muted}> · {complianceStatusText(d.expiry_date, today)}</span>
              </li>
            ))}
          </ul>
          {noFile.length ? (
            <p style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>
              {noFile.map((d) => d.title).join(", ")} {noFile.length === 1 ? "has" : "have"} no file yet. Edit {noFile.length === 1 ? "it" : "them"} to attach the certificate first.
            </p>
          ) : null}
          {expired.length ? (
            <p style={{ color: "var(--jms-warning)", fontSize: "var(--jms-font-body)" }}>
              ⚠ {expired.map((d) => d.title).join(", ")} {expired.length === 1 ? "has" : "have"} expired. Renew {expired.length === 1 ? "it" : "them"} first if you can.
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Their name">
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} style={inputStyle} placeholder="e.g. Bob from Acme Builders" aria-label="Their name" />
            </Field>
            <Field label="Their email">
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} style={inputStyle} aria-label="Their email" />
            </Field>
          </div>
          <Field label="Message (optional)">
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              className={inputClass}
              style={inputStyle}
              placeholder="Please find attached our compliance documents."
              aria-label="Message"
            />
          </Field>
          <p style={muted}>The files are attached to the email, which comes from your company name. Replies come back to you.</p>
          {send.error ? <p style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>{getErrorMessage(send.error, "Couldn't send it")}</p> : null}
          <div className="flex gap-3">
            <ThemedButton type="submit" disabled={send.isPending || noFile.length > 0 || !email.trim()}>
              {send.isPending ? "Sending..." : "Send email"}
            </ThemedButton>
            <ThemedButton type="button" variant="secondary" onClick={() => onClose(false)}>
              Cancel
            </ThemedButton>
          </div>
        </form>
      )}
    </ThemedModal>
  );
}

function SentList({ names }: { names: Map<string, string> }) {
  const shares = useQuery({
    queryKey: [...KEY, "shares"],
    queryFn: async () => {
      const { data, error } = await supabase.from("compliance_shares").select("*").order("sent_at", { ascending: false }).limit(200);
      if (error) throw error;
      return data as ComplianceShare[];
    },
  });
  if (shares.error) return <p style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" }}>{getErrorMessage(shares.error, "Couldn't load what was sent")}</p>;
  if (shares.data && !shares.data.length) return <p style={body}>Nothing sent yet. Tick documents, then Send.</p>;
  return (
    <div className="overflow-hidden rounded" style={{ border: "1px solid var(--jms-border)" }}>
      {(shares.data ?? []).map((s, i) => (
        <div key={s.id} className="px-3 py-2.5" style={{ borderTop: i ? "1px solid var(--jms-border)" : undefined, backgroundColor: "var(--jms-surface)" }} data-testid="share-row">
          <p style={body}>
            <strong>{s.recipient_name || s.recipient_email}</strong>
            {s.recipient_name ? <span style={muted}> {s.recipient_email}</span> : null}
            {s.status === "failed" ? <span style={{ color: "var(--jms-danger)", fontSize: "var(--jms-font-label)" }}> · FAILED: {s.error}</span> : null}
          </p>
          <p style={muted}>
            {new Date(s.sent_at).toLocaleString("en-AU", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
            {s.sent_by ? ` · by ${names.get(s.sent_by) ?? "someone"}` : ""} · {s.document_titles.join(", ")}
          </p>
        </div>
      ))}
    </div>
  );
}
