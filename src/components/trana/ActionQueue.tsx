"use client";
import { cn } from "@/lib/utils";
import { inrRangeCompact } from "@/lib/util";
import type { Snapshot } from "./client";
import { DecisionActions, evidenceTarget } from "./decisions";

const TYPE: Record<string, string> = { offhire: "Return machine", move: "Move machine", dispute: "Check bill", review: "Needs check" };

export function ActionQueue({ snap, onOpen, onChanged }: { snap: Snapshot; onOpen: (id: string) => void; onChanged: () => void }) {
  const show = snap.site.show_sim;
  const items = snap.decisions.filter((d) => (d.status === "open" || d.status === "drafted") && d.type !== "keep" && (show || d.source === "live_tag"));
  return (
    <section className="card lift rounded-[22px] p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold tracking-tight">Action queue</h2>
        <span className="num text-[12px] text-zinc-500">{items.length} open</span>
      </div>
      {items.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-zinc-500">Nothing needs a decision.</p>
      ) : (
        <ul className="divide-y divide-black/[0.06]">
          {items.map((d) => (
            <li key={d.key} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-baseline justify-between gap-3">
                <button onClick={() => onOpen(evidenceTarget(d))} className="min-w-0 text-left">
                  <span className={cn("text-[11px] font-medium", d.needs_review ? "text-zinc-500" : d.type === "dispute" ? "text-red-600" : "text-[#c2410c]")}>
                    {d.type === "offhire" && d.urgency_days <= 1 ? "Return today" : TYPE[d.type]}
                    {d.source === "simulated" && <span className="text-zinc-400"> · sample</span>}
                  </span>
                  <span className="block text-[13.5px] leading-snug font-semibold hover:underline">{d.title}</span>
                </button>
                {d.savings && d.savings.high > 0 && d.type !== "review" && <span className="num shrink-0 text-[13px] font-semibold">{inrRangeCompact(d.savings.low, d.savings.high)}</span>}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <DecisionActions d={d} onDone={onChanged} />
                <span className="num text-[11px] text-zinc-400" title="Confidence from 0 to 1. Below 0.80 a person must check.">conf {d.confidence.toFixed(2)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
