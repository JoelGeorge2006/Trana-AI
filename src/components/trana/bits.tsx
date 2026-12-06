"use client";
import { cn } from "@/lib/utils";
import type { Citation, Status } from "@/lib/types";

export const STATUS_META: Record<Status, { label: string; short: string; color: string; text: string }> = {
  working: { label: "Working", short: "Working", color: "var(--st-working)", text: "text-green-700" },
  idle: { label: "Unused, costing money", short: "Unused", color: "var(--st-idle)", text: "text-orange-700" },
  red: { label: "Costing too much / overbilled", short: "Over cost", color: "var(--st-red)", text: "text-red-700" },
  offhired: { label: "Returned", short: "Returned", color: "var(--st-off)", text: "text-zinc-500" },
  no_signal: { label: "Awaiting foreman update", short: "No update", color: "transparent", text: "text-zinc-500" },
};

export function StatusDot({ status, className }: { status: Status; className?: string }) {
  return (
    <span
      className={cn("inline-block size-2.5 shrink-0 rounded-full", status === "no_signal" && "border border-dashed border-zinc-400", className)}
      style={{ background: STATUS_META[status].color }}
      aria-hidden
    />
  );
}

export function StatusPill({ status }: { status: Status }) {
  const m = STATUS_META[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-medium", m.text)}>
      <StatusDot status={status} className="size-2" />
      {m.label}
    </span>
  );
}

export function SourceBadge({ source, devSim }: { source: "live_tag" | "simulated"; devSim?: boolean }) {
  if (source === "live_tag")
    return devSim ? (
      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-violet-700">TEST TAG</span>
    ) : (
      <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-semibold tracking-wide text-brand">LIVE TAG</span>
    );
  return <span className="rounded-full bg-zinc-900/5 px-2 py-0.5 text-[10px] font-medium tracking-wide text-zinc-500">SAMPLE</span>;
}

export function Confidence({ value, className, dark }: { value: number; className?: string; dark?: boolean }) {
  const low = value < 0.8;
  return (
    <span
      className={cn("num inline-flex items-center gap-1.5 text-[11px] font-medium", low ? "text-red-600" : dark ? "text-zinc-300" : "text-zinc-600", className)}
      title="Confidence from 0 to 1. Below 0.80, a person must confirm."
    >
      <span className={cn("relative inline-block h-1 w-7 overflow-hidden rounded-full", dark ? "bg-white/15" : "bg-zinc-200")}>
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.round(value * 100)}%`, background: low ? "var(--st-red)" : dark ? "#fff" : "var(--ink)" }} />
      </span>
      {value.toFixed(2)}
    </span>
  );
}

export function CitationChip({ c, onOpen, dark }: { c: Citation; onOpen?: (id: string) => void; dark?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => onOpen?.(c.doc_id)}
      title={c.quote}
      className={cn(
        "press inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-left text-[11px]",
        dark ? "bg-white/10 text-zinc-200 hover:bg-white/15" : "bg-zinc-900/5 text-zinc-700 hover:bg-zinc-900/10",
      )}
    >
      <span className="font-medium">{c.doc_id}</span>
      <span className="truncate opacity-60">{c.locator}</span>
    </button>
  );
}

export function CardHead({ title, right, sub }: { icon?: unknown; title: string; right?: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
        {sub && <p className="mt-0.5 text-xs text-zinc-500">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
