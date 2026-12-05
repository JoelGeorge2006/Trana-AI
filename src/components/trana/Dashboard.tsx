"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { inrCompact, inrRangeCompact } from "@/lib/util";
import { useNow, useSnapshot, type Snapshot } from "./client";
import { Shell } from "./Header";
import { FleetGrid } from "./FleetGrid";
import { ActionQueue } from "./ActionQueue";
import { AmberConsole } from "./AmberConsole";
import { VoiceCopilot } from "./VoiceCopilot";
import { WorkingHours } from "./WorkingHours";
import { SiteFooter } from "./SiteFooter";
import { cn } from "@/lib/utils";
import { Inspector } from "./Inspector";
import { STATUS_META } from "./bits";
import type { EvidenceSection } from "./FleetStage";

const FleetStage = dynamic(() => import("./FleetStage").then((m) => m.FleetStage), { ssr: false, loading: () => <div className="h-full" /> });
const ContextGraph = dynamic(() => import("./ContextGraph").then((m) => m.ContextGraph), { ssr: false, loading: () => <div className="h-full" /> });

function Counters({ snap }: { snap: Snapshot }) {
  const now = useNow(1000);
  const t = snap.totals;
  const sim = snap.site.show_sim;
  const sum = (x: { live: number; sim: number }) => x.live + (sim ? x.sim : 0);
  const leakPerSec = sum(t.leak_per_sec);
  const leaking = sum(t.idle_burn) + leakPerSec * Math.max(0, (now - snap.real_now) / 1000);
  const open = snap.decisions.filter((d) => (d.status === "open" || d.status === "drafted") && d.savings && d.type !== "review" && !d.needs_review && (sim || d.source === "live_tag"));
  const items: [string, string, string][] = [
    ["Rent per day", inrCompact(sum(t.daily_burn)), "all machines on hire"],
    ["Lost on idle machines", inrCompact(leaking), `${inrCompact(leakPerSec * 3600)} per hour now`],
    ["Saved, verified", inrCompact(sum(t.verified_savings)), "off-hires done, credits received"],
    ["Can still save", open.length ? inrRangeCompact(open.reduce((s, d) => s + Math.max(0, d.savings!.low), 0), open.reduce((s, d) => s + d.savings!.high, 0)) : "₹0", `${open.length} open actions`],
  ];
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {items.map(([k, v, sub], i) => (
        <div key={k} className={cn("rise rounded-2xl px-4 py-3", i === 1 && leakPerSec > 0 ? "glass-warm" : "glass")} style={{ animationDelay: `${120 + i * 50}ms` }}>
          <p className="text-[11.5px] text-zinc-500">{k}</p>
          <p key={v} className="num flash mt-0.5 rounded-md text-[22px] leading-tight font-semibold tracking-tight whitespace-nowrap">{v}</p>
          <p className="mt-0.5 truncate text-[11px] text-zinc-500">{sub}</p>
        </div>
      ))}
    </div>
  );
}

export function Dashboard() {
  const { snap, error, refresh } = useSnapshot();
  const [selected, setSelected] = useState<string | null>(null);
  const [section, setSection] = useState<EvidenceSection | null>(null);
  const [stageId, setStageId] = useState<string | null>(null);
  const [view, setView] = useState<"3d" | "graph">("3d");
  const [graphSel, setGraphSel] = useState<string | null>(null);

  if (!snap)
    return (
      <Shell>
        <div className="grid min-h-[60vh] place-items-center text-sm text-zinc-500">{error ? `Trana AI could not load the site data. Reason: ${error}` : "Loading the site…"}</div>
      </Shell>
    );

  const live = snap.machines.filter((m) => m.source === "live_tag");
  const m = snap.machines.find((x) => x.id === (stageId ?? live[0]?.id)) ?? snap.machines[0];
  const photo = snap.photos.filter((p) => p.machine_id === m.id && p.reading != null).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const open = (id: string, s: EvidenceSection | null = null) => { setSection(s); setSelected(id); };

  return (
    <Shell snap={snap}>
      {error && <p className="mb-3 text-[12px] text-red-600">The last update failed ({error}). Showing older data.</p>}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-4">
          <section className="stage rise rounded-[26px] p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <h1 className="text-[26px] leading-tight font-semibold tracking-tight">Live fleet</h1>
                <p className="mt-1 text-[13px] text-zinc-500">
                  <span className="font-mono font-semibold text-ink">{m.id}</span> · {m.label} · {m.zone_name.split(" · ")[0]} · <span style={{ color: STATUS_META[m.status].color === "transparent" ? undefined : STATUS_META[m.status].color }}>{STATUS_META[m.status].label}</span>
                  {m.source === "live_tag" ? (m.live?.dev_sim ? " · test tag" : " · live tag") : " · sample"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <div className="mr-2 flex rounded-full bg-white/70 p-0.5 shadow-[var(--shadow-border)]">
                  {(["3d", "graph"] as const).map((v) => (
                    <button key={v} onClick={() => setView(v)} className={cn("press rounded-full px-3 py-1 text-[12px]", view === v ? "bg-ink font-medium text-white" : "text-zinc-600 hover:text-ink")}>{v === "3d" ? "3D model" : "Relationship graph"}</button>
                  ))}
                </div>
                {live.map((x) => (
                  <button key={x.id} onClick={() => setStageId(x.id)} className={x.id === m.id ? "rounded-full bg-ink px-3 py-1 text-[12px] font-medium text-white" : "rounded-full px-3 py-1 text-[12px] text-zinc-600 hover:text-ink"}>{x.id}</button>
                ))}
                <button onClick={() => open(m.id)} className="ml-2 rounded-full bg-white px-3 py-1 text-[12px] font-medium shadow-[var(--shadow-border)] hover:shadow-[var(--shadow-border-hover)]">Open evidence</button>
              </div>
            </div>
            {view === "3d" ? (
              <FleetStage m={m} photoReading={photo ? `${photo.reading} h` : "no photo"} onHotspot={(s) => open(m.id, s)} className="pop my-2 h-[340px] sm:h-[400px]" />
            ) : (
              <ContextGraph snap={snap} selected={graphSel} onSelect={(id) => { setGraphSel(id); if (snap.machines.some((x) => x.id === id)) { setStageId(id); open(id); } else if (snap.invoices.some((x) => x.id === id)) open(id); }} className="pop my-2 h-[340px] overflow-hidden rounded-2xl sm:h-[400px]" />
            )}
            <Counters snap={snap} />
          </section>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <WorkingHours m={m} />
            <FleetGrid snap={snap} selected={m.id} onSelect={setStageId} />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ActionQueue snap={snap} onOpen={(id) => open(id)} onChanged={refresh} />
            <AmberConsole snap={snap} onChanged={refresh} />
          </div>
        </div>
        <div className="xl:sticky xl:top-6 xl:h-[calc(100vh-48px)] xl:self-start">
          <VoiceCopilot snap={snap} onOpen={(id) => open(id)} onRefresh={refresh} />
        </div>
      </div>
      <SiteFooter />
      <Inspector snap={snap} id={selected} section={section} onSelect={(id) => open(id ?? "", null)} onClose={() => setSelected(null)} onChanged={refresh} />
    </Shell>
  );
}
