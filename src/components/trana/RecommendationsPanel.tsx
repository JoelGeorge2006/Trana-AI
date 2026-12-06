"use client";
import { useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { api, type Snapshot } from "./client";

const ACTION_STYLE: Record<string, { label: string; cta: string; cls: string }> = {
  offhire: { label: "Return machine", cta: "Proceed · Return machine", cls: "bg-[#fef2f2] text-red-700" },
  dispute: { label: "Check bill", cta: "Proceed · Challenge bill", cls: "bg-[#fef2f2] text-red-700" },
  hold_payment: { label: "Pause payment", cta: "Proceed · Pause & notify", cls: "bg-[#fff7ed] text-[#c2410c]" },
  replace_spec: { label: "Wrong machine", cta: "Proceed · Request right machine", cls: "bg-[#fff7ed] text-[#c2410c]" },
  move: { label: "Move machine", cta: "Proceed · Approve move", cls: "bg-[#eff6ff] text-blue-700" },
  keep: { label: "Keep on site", cta: "Proceed · Confirm keep", cls: "bg-[#f0fdf4] text-green-700" },
  review: { label: "Check", cta: "Proceed · Mark checked", cls: "bg-zinc-100 text-zinc-700" },
};

export function RecommendationsPanel({
  snap,
  onSelectMachine,
  onChanged,
  limit = 12,
  layout = "list",
  title = "Recommendations",
  className,
}: {
  snap: Snapshot;
  onSelectMachine?: (id: string) => void;
  onChanged?: () => void;
  limit?: number;
  layout?: "list" | "grid";
  title?: string;
  className?: string;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Record<string, string>>({});
  const recs = (snap.recommendations ?? []).slice(0, limit);

  const proceed = async (id: string) => {
    setBusyId(id);
    try {
      const r = await api<{ ok: boolean; message: string }>("/api/recommendations/act", { id });
      setMsgs((m) => ({ ...m, [id]: r.message }));
      onChanged?.();
    } catch (e) {
      setMsgs((m) => ({ ...m, [id]: (e as Error).message }));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className={cn("card lift flex flex-col rounded-[22px] p-5", className)}>
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-semibold tracking-tight">{title}</h2>
          <p className="text-[12px] text-zinc-500">Foreman voice updates compared against signed clauses</p>
        </div>
        <span className="num text-[12px] text-zinc-500">{snap.recommendations?.length ?? 0} total</span>
      </div>
      {recs.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-zinc-500">Say &ldquo;Trana AI&rdquo; in the mobile app to generate clause-checked recommendations.</p>
      ) : (
        <ul className={cn(
          layout === "grid" ? "grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" : "scroll-contain min-h-0 flex-1 divide-y divide-black/[0.06] overflow-y-auto pr-1",
        )}>
          {recs.map((r) => {
            const st = ACTION_STYLE[r.action] ?? ACTION_STYLE.review;
            const open = expanded === r.id;
            const done = r.status === "done";
            const busy = busyId === r.id;
            const mInfo = r.machine_id ? snap.machines.find((x) => x.id === r.machine_id) : undefined;
            return (
              <li
                key={r.id}
                className={cn(
                  layout === "grid"
                    ? "flex flex-col justify-between rounded-2xl bg-zinc-50/90 p-4 shadow-[0_0_0_1px_oklch(0_0_0/0.05)]"
                    : "py-3.5 first:pt-0 last:pb-0",
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold", st.cls)}>{st.label}</span>
                      {r.machine_id && (
                        <button type="button" onClick={() => onSelectMachine?.(r.machine_id!)} className="text-[12.5px] font-semibold text-ink hover:underline">
                          {mInfo ? `${mInfo.label} (${r.machine_id})` : r.machine_id}
                        </button>
                      )}
                      <span className="text-[11.5px] text-zinc-500">· {r.foreman_name}</span>
                    </div>
                    <span className="num shrink-0 text-[11px] text-zinc-400">{Math.round(r.confidence * 100)}% conf</span>
                  </div>

                  <p className="mt-2 text-[13.5px] leading-snug font-semibold text-ink">{r.recommendation}</p>
                  <p className="mt-1 text-[12px] leading-snug text-zinc-600">{r.comparison_summary}</p>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {r.compared_clauses.map((c, i) => (
                      <span key={i} className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-zinc-700 shadow-[0_0_0_1px_oklch(0_0_0/0.06)]">
                        {c.doc_title.replace("Hire Agreement ", "")} · Cl. {c.clause}
                      </span>
                    ))}
                    <button
                      type="button"
                      onClick={() => setExpanded(open ? null : r.id)}
                      className="ml-auto text-[11px] font-medium text-zinc-500 hover:text-ink"
                    >
                      {open ? "Hide details" : "Details"}
                    </button>
                  </div>

                  {open && (
                    <div className="mt-2.5 space-y-1.5 rounded-xl bg-white p-2.5 text-[11.5px] shadow-[0_0_0_1px_oklch(0_0_0/0.05)]">
                      <p className="text-zinc-600"><span className="font-medium text-zinc-800">Foreman said:</span> &ldquo;{r.foreman_input}&rdquo;</p>
                      {r.extracted_points.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {r.extracted_points.map((pt, i) => (
                            <span key={i} className="rounded bg-zinc-100 px-2 py-0.5 text-[10.5px] text-zinc-700">
                              {pt.key}: <span className="font-medium">{pt.value}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      {r.compared_clauses.map((c, i) => (
                        <p key={i} className="text-zinc-500"><span className="font-medium text-zinc-700">Cl. {c.clause}:</span> &ldquo;{c.quote}&rdquo;</p>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-black/[0.06] pt-2.5">
                  {done ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-3 py-1 text-[12px] font-semibold text-green-800">
                      <Check className="size-3.5" /> Action completed
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => proceed(r.id)}
                      className="press rounded-full bg-ink px-3.5 py-1.5 text-[12px] font-medium text-white disabled:opacity-50"
                    >
                      {busy ? "Processing…" : st.cta}
                    </button>
                  )}
                  {msgs[r.id] && <span className="text-[11.5px] text-zinc-600">{msgs[r.id]}</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
