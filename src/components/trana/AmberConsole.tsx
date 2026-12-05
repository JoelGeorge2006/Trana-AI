"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { McpCall } from "@/lib/types";
import type { Snapshot } from "./client";

type Env = { confidence?: number; needs_review?: boolean; citations?: unknown[]; data?: Record<string, unknown> };

function answer(c: McpCall) {
  const d = (c.response as Env)?.data ?? {};
  if (typeof d.recommendation === "string") return d.recommendation;
  if (Array.isArray(d.actions)) return `${d.actions.length} open actions returned, ranked by money at stake.`;
  if (d.disputed_total_inr != null) return Number(d.disputed_total_inr) > 0 ? `Dispute ₹${Number(d.disputed_total_inr).toLocaleString("en-IN")} on ${String(d.invoice)}.` : `${String(d.invoice)} matches the evidence.`;
  if (d.status) return `${String(d.id)} is ${String(d.status).replace("_", " ")}.`;
  if (d.error) return String(d.error);
  return "Answered.";
}

function Entry({ c }: { c: McpCall }) {
  const [open, setOpen] = useState(false);
  const r = c.response as Env;
  const time = new Date(c.created_at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
  return (
    <li className="py-2.5 first:pt-0">
      {c.note && <p className="text-[12px] leading-snug text-zinc-500">{c.note}</p>}
      <button onClick={() => setOpen(!open)} className="mt-1 block w-full text-left font-mono text-[11.5px]">
        <span className="text-zinc-400">{time}</span> <span className="text-zinc-500">{c.caller.startsWith("Amber") ? "amber" : c.caller.slice(0, 16)}</span> → <span className="font-semibold text-ink">{c.tool}</span>
      </button>
      <p className="mt-0.5 text-[12.5px] leading-snug text-zinc-800">{answer(c)}</p>
      <p className="num mt-0.5 text-[11px] text-zinc-400">
        <span className={cn(r?.needs_review && "text-red-600")}>confidence {r?.confidence ?? "—"}{r?.needs_review ? " · needs review" : ""}</span> · {r?.citations?.length ?? 0} sources · {c.ms} ms
      </p>
      {open && <pre className="scroll-contain mt-1.5 max-h-56 overflow-auto rounded-lg bg-zinc-50 p-2 text-[10.5px] text-zinc-700">{JSON.stringify(r, null, 2)}</pre>}
    </li>
  );
}

export function AmberConsole({ snap, onChanged }: { snap: Snapshot; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const calls = [...snap.mcp_calls].reverse().slice(0, 8);
  const url = typeof window !== "undefined" ? `${window.location.origin}/api/mcp` : "/api/mcp";
  const run = async () => {
    setBusy(true); setErr(null);
    try { const r = await fetch("/api/amber", { method: "POST" }); if (!r.ok) setErr((await r.json()).error ?? `HTTP ${r.status}`); onChanged(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="card lift rounded-[22px] p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold tracking-tight">Amber MCP console</h2>
        <span className="text-[11px] text-zinc-500">Kaya AI</span>
      </div>
      <p className="mt-0.5 text-[12px] text-zinc-500">Kaya AI&apos;s Amber procurement agent asks Trana AI before it buys or pays.</p>
      <div className="mt-3 flex items-center gap-2">
        <button onClick={run} disabled={busy} className="press rounded-full bg-ink px-3.5 py-1.5 text-[12.5px] font-medium text-white disabled:opacity-50">{busy ? "Amber is querying…" : "Run Amber scenario"}</button>
        <span className="min-w-0 truncate font-mono text-[10.5px] text-zinc-400" title="MCP endpoint">{url}</span>
      </div>
      {err && <p className="mt-2 text-[12px] text-red-600">{err}</p>}
      <ul className="scroll-contain mt-3 max-h-[420px] divide-y divide-black/[0.06] overflow-y-auto">
        {calls.length === 0 ? <li className="py-6 text-center text-[12.5px] text-zinc-500">No calls yet.</li> : calls.map((c) => <Entry key={c.id} c={c} />)}
      </ul>
    </section>
  );
}
