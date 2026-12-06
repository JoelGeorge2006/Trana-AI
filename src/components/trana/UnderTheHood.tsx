"use client";
import { cn } from "@/lib/utils";
import { fmtDateTime } from "@/lib/util";
import type { Snapshot } from "./client";
import { CardHead } from "./bits";

export function UnderTheHood({ snap }: { snap: Snapshot }) {
  return (
    <>
      <section className="card rounded-[22px] p-5 text-[12px]">
        <CardHead title="AI models, cost and speed" sub="Gemini reads documents, foreman reports and photos, and writes drafts. The rupee figures come from fixed rules, not from a model." />
        {!snap.llm_configured && <p className="mb-2 rounded-xl bg-orange-50 px-3 py-2 text-orange-800">ANTHROPIC_API_KEY is not set. Documents, photos and email drafts go to a person instead of a guess.</p>}
        <p className="mb-2 text-zinc-500">Data store: {snap.store_kind === "memory" ? "local memory (data resets when the server restarts; set the Supabase variables to keep it)" : "Supabase"}.</p>
        <table className="w-full">
          <thead className="text-left text-[10.5px] text-zinc-500"><tr><th className="py-1 font-medium">Model</th><th className="font-medium">Calls</th><th className="font-medium">Cost</th><th className="font-medium">Average time</th></tr></thead>
          <tbody>
            {Object.entries(snap.llm.by_model).map(([m, b]) => (
              <tr key={m} className="num border-t border-black/5"><td className="py-1.5 font-mono text-[11px]">{m}</td><td>{b.n}</td><td>${b.usd.toFixed(4)}</td><td>{(b.avg_ms / 1000).toFixed(1)} s</td></tr>
            ))}
            {Object.keys(snap.llm.by_model).length === 0 && <tr><td colSpan={4} className="py-1.5 text-zinc-400">No model calls yet.</td></tr>}
          </tbody>
        </table>
      </section>
      <section className="card rounded-[22px] p-5 text-[12px]">
        <CardHead title="Agent jobs" sub="Jobs are saved. If the server restarts or the API fails, Trana AI tries them again." />
        <div className="scroll-contain max-h-48 space-y-1 overflow-y-auto">
          {snap.agent_runs.length === 0 && <p className="text-zinc-400">No jobs yet.</p>}
          {snap.agent_runs.map((r) => (
            <div key={r.id} className="flex items-center gap-2">
              <span className={cn("w-14 shrink-0 font-medium", r.status === "done" ? "text-green-700" : r.status === "failed" ? "text-red-600" : "text-orange-700")}>{r.status}</span>
              <span className="w-28 shrink-0 font-mono text-[11px]">{r.kind}</span>
              <span className="truncate text-zinc-500" title={r.steps.map((s) => s.msg).join(" → ")}>{r.steps[r.steps.length - 1]?.msg}</span>
              <span className="ml-auto shrink-0 text-zinc-400">{fmtDateTime(r.updated_at)}</span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
