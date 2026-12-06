"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowRight } from "lucide-react";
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

function Entry({ c, card }: { c: McpCall; card?: boolean }) {
  const [open, setOpen] = useState(false);
  const r = c.response as Env;
  const time = new Date(c.created_at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
  return (
    <li className={cn(card ? "flex flex-col justify-between rounded-2xl bg-zinc-50 p-3.5 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]" : "py-2.5 first:pt-0")}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px]">
          <span className="truncate font-semibold text-ink">{c.tool}</span>
          <span className="text-zinc-400">{time} · {c.ms} ms</span>
        </div>
        <p className="mt-0.5 text-[11px] text-zinc-500">{c.caller}</p>
        {c.note && <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-zinc-600">{c.note}</p>}
        <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-snug font-medium text-zinc-900">{answer(c)}</p>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-black/[0.05] pt-2">
        <span className={cn("num text-[11px]", r?.needs_review ? "text-red-600" : "text-zinc-500")}>
          {Math.round((r?.confidence ?? 0) * 100)}% conf · {r?.citations?.length ?? 0} clauses
        </span>
        <button onClick={() => setOpen(!open)} className="text-[11px] font-medium text-zinc-500 underline-offset-2 hover:text-ink hover:underline">
          {open ? "Hide JSON" : "Inspect"}
        </button>
      </div>
      {open && <pre className="scroll-contain mt-2 max-h-48 overflow-auto rounded-lg bg-white p-2 text-[10px] text-zinc-700 shadow-[0_0_0_1px_oklch(0_0_0/0.05)]">{JSON.stringify(r, null, 2)}</pre>}
    </li>
  );
}

export function AmberConsole({
  snap,
  onChanged,
  layout = "vertical",
}: {
  snap: Snapshot;
  onChanged: () => void;
  layout?: "vertical" | "horizontal";
}) {
  const [busy, setBusy] = useState(false);
  const [kayaBusy, setKayaBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [kayaMsg, setKayaMsg] = useState<string | null>(null);
  const [kayaMode, setKayaMode] = useState<"placeholder" | "live">("placeholder");
  const [recIdx, setRecIdx] = useState(0);

  const recs = snap.recommendations ?? [];
  const activeRec = recs[Math.min(recIdx, Math.max(0, recs.length - 1))];
  const activeVoice = activeRec?.voice_log_id ? snap.voice_logs.find((v) => v.id === activeRec.voice_log_id) : undefined;
  const calls = [...snap.mcp_calls].reverse().slice(0, layout === "horizontal" ? 6 : 8);
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const url = mounted ? `${window.location.origin}/api/mcp` : "/api/mcp";

  useEffect(() => {
    fetch("/api/kaya").then((r) => r.json()).then((j) => { if (j.mode) setKayaMode(j.mode); }).catch(() => {});
  }, []);

  const run = async () => {
    setBusy(true); setErr(null);
    try { const r = await fetch("/api/amber", { method: "POST" }); if (!r.ok) setErr((await r.json()).error ?? `HTTP ${r.status}`); onChanged(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const syncKaya = async () => {
    setKayaBusy(true); setKayaMsg(null);
    try {
      const r = await fetch("/api/kaya", { method: "POST" });
      const j = await r.json();
      setKayaMsg(j.message ?? (j.ok ? `Synced to ${j.endpoint}` : "Sync failed"));
      onChanged();
    } catch (e) { setKayaMsg((e as Error).message); }
    finally { setKayaBusy(false); }
  };

  const horizontal = layout === "horizontal";

  return (
    <section className="card lift rounded-[22px] p-5">
      {/* Header + Controls aligned horizontally */}
      <div className={cn("flex flex-wrap items-center justify-between gap-3", horizontal && "border-b border-black/[0.06] pb-4")}>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-semibold tracking-tight">Kaya MCP Server Console</h2>
            <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-medium", kayaMode === "live" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800")}>
              {kayaMode === "live" ? "Kaya API connected" : "Kaya key placeholder"}
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-zinc-500">
            Voice &amp; form inputs + signed clauses analyzed together · <span className="font-mono text-[11px] text-zinc-600">{url}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={run} disabled={busy} className="press rounded-full bg-ink px-4 py-2 text-[12.5px] font-medium text-white disabled:opacity-50">
            {busy ? "Amber querying…" : "Run Amber MCP check"}
          </button>
          <button onClick={syncKaya} disabled={kayaBusy} className="press rounded-full bg-white px-4 py-2 text-[12.5px] font-medium text-ink shadow-[var(--shadow-border)] hover:bg-zinc-50 disabled:opacity-50">
            {kayaBusy ? "Syncing…" : "Push to Kaya API"}
          </button>
        </div>
      </div>

      {kayaMsg && <p className="mt-3 rounded-xl bg-zinc-50 px-3 py-2 text-[12px] text-zinc-700 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]">{kayaMsg}</p>}
      {err && <p className="mt-3 text-[12px] text-red-600">{err}</p>}

      {/* 4-Step Pipeline: horizontal 4-column flow when horizontal */}
      <div className="mt-4 rounded-2xl bg-zinc-50/90 p-3.5 shadow-[0_0_0_1px_oklch(0_0_0/0.05)]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">AI Analysis Pipeline</span>
          {recs.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {recs.slice(0, 5).map((r, i) => (
                <button
                  key={r.id}
                  onClick={() => setRecIdx(i)}
                  className={cn(
                    "press rounded-full px-3 py-1 text-[11.5px] font-medium",
                    activeRec?.id === r.id ? "bg-ink text-white" : "bg-white text-zinc-600 shadow-[var(--shadow-border)] hover:text-ink",
                  )}
                >
                  {r.machine_id ?? "Site"} · {r.foreman_name.split(" ")[0]}
                </button>
              ))}
            </div>
          )}
        </div>

        {activeRec ? (
          <div className={cn("grid grid-cols-1 gap-3", horizontal && "md:grid-cols-2 xl:grid-cols-4")}>
            <div className="flex flex-col justify-between rounded-xl bg-white p-3.5 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]">
              <div>
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-zinc-500">
                  <span>1. Voice &amp; form input</span>
                  {horizontal && <ArrowRight className="hidden size-3.5 text-zinc-300 xl:block" />}
                </div>
                <p className="mt-1 text-[12px] font-medium text-ink">{activeRec.foreman_name}</p>
                <p className="mt-1 text-[12.5px] leading-snug text-zinc-800">&ldquo;{activeRec.foreman_input}&rdquo;</p>
              </div>
              {activeVoice?.translation_en && activeVoice.translation_en !== activeRec.foreman_input && (
                <p className="mt-2 border-t border-black/[0.05] pt-2 text-[11.5px] text-zinc-500">English: {activeVoice.translation_en}</p>
              )}
            </div>

            <div className="flex flex-col rounded-xl bg-white p-3.5 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]">
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-zinc-500">
                <span>2. Extracted data points</span>
                {horizontal && <ArrowRight className="hidden size-3.5 text-zinc-300 xl:block" />}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {activeRec.extracted_points.map((pt, idx) => (
                  <span key={idx} className="rounded-xl bg-zinc-100 px-2.5 py-1 text-[11.5px] leading-snug text-zinc-800">
                    <span className="font-medium text-zinc-500">{pt.key}:</span> {pt.value}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-col rounded-xl bg-white p-3.5 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]">
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-zinc-500">
                <span>3. Signed clauses matched ({activeRec.compared_clauses.length})</span>
                {horizontal && <ArrowRight className="hidden size-3.5 text-zinc-300 xl:block" />}
              </div>
              <ul className="mt-2 space-y-1.5">
                {activeRec.compared_clauses.map((c, idx) => (
                  <li key={idx} className="text-[11.5px] leading-snug text-zinc-700">
                    <span className="font-semibold text-[#b45309]">{c.doc_title} · Cl. {c.clause}:</span> {c.quote}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col justify-between rounded-xl bg-[#fffbeb] p-3.5 shadow-[0_0_0_1px_oklch(0.85_0.12_85/0.4)]">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#b45309]">4. AI model recommendation</span>
                  <span className="num text-[11px] font-medium text-zinc-600">{Math.round(activeRec.confidence * 100)}% conf</span>
                </div>
                <p className="mt-1.5 text-[13px] leading-snug font-semibold text-ink">{activeRec.recommendation}</p>
              </div>
              <p className="mt-2 text-[11px] text-zinc-500">Compared by {activeRec.model}</p>
            </div>
          </div>
        ) : (
          <p className="py-4 text-center text-[12.5px] text-zinc-500">No foreman updates analyzed yet.</p>
        )}
      </div>

      {/* MCP Tool Calls log: clean horizontal 3-col grid when horizontal */}
      <div className="mt-4">
        <p className="mb-2 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">MCP tool calls ({calls.length})</p>
        {calls.length === 0 ? (
          <p className="py-4 text-center text-[12px] text-zinc-500">No calls yet.</p>
        ) : horizontal ? (
          <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {calls.map((c) => <Entry key={c.id} c={c} card />)}
          </ul>
        ) : (
          <ul className="scroll-contain max-h-[260px] divide-y divide-black/[0.06] overflow-y-auto">
            {calls.map((c) => <Entry key={c.id} c={c} />)}
          </ul>
        )}
      </div>
    </section>
  );
}
