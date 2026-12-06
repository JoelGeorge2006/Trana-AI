"use client";
import { cn } from "@/lib/utils";
import type { Status } from "@/lib/types";
import type { Snapshot } from "./client";
import { STATUS_META } from "./bits";

const LEGEND: Status[] = ["working", "idle", "red", "offhired", "no_signal"];

/** Fleet by zone. Selecting a machine shows it in the 3D view. */
export function FleetGrid({ snap, selected, onSelect, className }: { snap: Snapshot; selected?: string; onSelect: (id: string) => void; className?: string }) {
  const ms = snap.machines.filter((m) => snap.site.show_sim || m.source === "live_tag");
  return (
    <section className={cn("card lift flex flex-col justify-between rounded-[22px] p-5", className)}>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold tracking-tight">Fleet by zone</h2>
        <span className="num text-[12px] text-zinc-500">{ms.length} machines</span>
      </div>
      <div className="space-y-2">
        {snap.zones.map((z) => {
          const row = ms.filter((m) => m.zone_id === z.id);
          if (!row.length) return null;
          return (
            <div key={z.id} className="flex items-center gap-3">
              <span className="w-14 shrink-0 text-[12px] text-zinc-500">{z.name.split(" · ")[0]}</span>
              <div className="flex flex-wrap gap-1.5">
                {row.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => onSelect(m.id)}
                    title={`${m.label} · ${STATUS_META[m.status].label}`}
                    className={cn(
                      "press h-7 rounded-lg px-2 font-mono text-[11px] font-semibold",
                      m.status === "no_signal" ? "border border-dashed border-zinc-400 bg-white text-zinc-600" : "text-white",
                      selected === m.id && "ring-2 ring-ink ring-offset-2 ring-offset-white",
                    )}
                    style={m.status === "no_signal" ? undefined : { background: STATUS_META[m.status].color }}
                  >
                    {m.id}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-500">
        {LEGEND.map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2 rounded-[2px]", s === "no_signal" && "border border-dashed border-zinc-400")} style={{ background: s === "no_signal" ? undefined : STATUS_META[s].color }} />
            {STATUS_META[s].short}
          </span>
        ))}
      </div>
    </section>
  );
}
