import type { ReactNode } from "react";

// Small shared bits for Price Book > Suppliers and Bills.

export const muted = { color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" } as const;
export const body = { color: "var(--jms-text)", fontSize: "var(--jms-font-body)" } as const;
export const danger = { color: "var(--jms-danger)", fontSize: "var(--jms-font-body)" } as const;
export const warning = { color: "var(--jms-warning)", fontSize: "var(--jms-font-body)" } as const;
export const inputClass = "w-full rounded border px-2 py-1.5 focus:outline-none";
export const inputStyle = { backgroundColor: "var(--jms-bg)", borderColor: "var(--jms-border)", color: "var(--jms-text)", fontSize: "var(--jms-font-body)" } as const;
export const panel = { border: "1px solid var(--jms-border)", backgroundColor: "var(--jms-surface)" } as const;

export function money(cents: number | null | undefined): string {
  const c = Number(cents ?? 0);
  return `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <span className="mb-1 block uppercase tracking-wide" style={muted}>
        {label}
      </span>
      {children}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="mb-4 flex flex-wrap gap-1" style={{ borderBottom: "1px solid var(--jms-border)" }}>
      {tabs.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className="border-b-2 px-4 py-2 font-semibold uppercase tracking-wide"
          style={
            value === key
              ? { borderColor: "var(--jms-accent)", color: "var(--jms-accent)", fontSize: "var(--jms-font-label)" }
              : { borderColor: "transparent", color: "var(--jms-text-muted)", fontSize: "var(--jms-font-label)" }
          }
          data-testid={`tab-${key}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <h1 className="uppercase tracking-widest" style={{ color: "var(--jms-accent)", fontSize: "var(--jms-font-title)" }}>
      {children}
    </h1>
  );
}

/** Reads a File as base64 (no data: prefix), for the functions that take files. */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("Couldn't read the file"));
    reader.readAsDataURL(file);
  });
}
