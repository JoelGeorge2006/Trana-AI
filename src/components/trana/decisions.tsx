"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { api, type Decision } from "./client";

export const evidenceTarget = (d: Decision) => (d.type === "dispute" || (d.type === "review" && d.invoice_id) ? d.invoice_id : d.machine_id) ?? "";

const LABEL: Partial<Record<Decision["type"], string>> = { offhire: "Return machine", dispute: "Challenge bill", move: "Approve move" };

/**
 * One click finishes the job: the notice or dispute is created with its evidence
 * attached and approved by the signed-in desk (PM-01). Same endpoint as the phone app.
 */
export function DecisionActions({ d, onDone, size = "sm" }: { d: Decision; onDone: () => void; size?: "sm" | "md" }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const label = LABEL[d.type];
  if (d.status !== "open" && d.status !== "drafted") return <span className="text-[12px] text-zinc-500">{d.status === "done" ? "Done" : d.status.replace("_", " ")}</span>;
  if (!label || d.needs_review) return <span className="text-[12px] text-zinc-500">Needs a person to check</span>;
  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ en: string }>("/api/companion/act", { op: d.type, machine_id: d.machine_id, invoice_id: d.invoice_id, key: d.key, role: "pm" });
      setMsg(r.en);
      onDone();
    } catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button onClick={run} disabled={busy} className={cn("press rounded-full bg-ink font-medium text-white disabled:opacity-50", size === "md" ? "px-4 py-2 text-[13px]" : "px-3 py-1 text-[12px]")}>
        {busy ? "Working…" : label}
      </button>
      {msg && <span className="text-[11px] text-zinc-500">{msg}</span>}
    </span>
  );
}
