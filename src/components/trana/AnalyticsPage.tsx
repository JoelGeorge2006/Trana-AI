"use client";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { Mic, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { foremanForZone } from "@/lib/foremen";
import { fmtDateTime, inrCompact, inrRangeCompact } from "@/lib/util";
import { useSnapshot, type Snapshot } from "./client";
import { Shell } from "./Header";

const ContextGraph = dynamic(() => import("./ContextGraph").then((m) => m.ContextGraph), {
  ssr: false,
  loading: () => <div className="h-[460px]" />,
});

const LOG_LABEL: Record<string, string> = {
  status_question: "Status update",
  offhire_confirmation: "Return confirmation",
  issue_report: "Issue report",
  spec_mismatch: "Wrong machine",
  voice_note: "Voice note",
};

interface ExplorerState {
  zoneId: string | null;
  machineHubOpen: boolean;
  machineId: string | null;
  foremanId: string | null;
  scopeMachineOnly: boolean;
}

const EMPTY_STATE: ExplorerState = {
  zoneId: null,
  machineHubOpen: false,
  machineId: null,
  foremanId: null,
  scopeMachineOnly: false,
};

function RealTimeVoicePanel({
  snap,
  state,
  onSelectMachine,
  onClear,
}: {
  snap: Snapshot;
  state: ExplorerState;
  onSelectMachine: (machineId: string) => void;
  onClear: () => void;
}) {
  const activeZone = state.zoneId ? snap.zones.find((z) => z.id === state.zoneId) : null;
  const activeMachine = state.machineId ? snap.machines.find((m) => m.id === state.machineId) : null;

  const filtered = useMemo(() => {
    let list = [...snap.voice_logs];
    if (state.foremanId) {
      list = list.filter((l) => l.foreman_id === state.foremanId);
      if (state.scopeMachineOnly && state.machineId) {
        list = list.filter((l) => l.machine_id === state.machineId);
      }
    } else if (state.machineId) {
      list = list.filter((l) => l.machine_id === state.machineId);
    } else if (state.zoneId) {
      list = list.filter((l) => l.zone_id === state.zoneId);
    }
    return list.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [snap.voice_logs, state.foremanId, state.scopeMachineOnly, state.machineId, state.zoneId]);

  const filterTitle = activeMachine
    ? `${activeMachine.label} (${activeMachine.id})`
    : activeZone
      ? activeZone.name
      : "All site nodes";

  const hasFilter = Boolean(state.zoneId || state.machineId || state.foremanId);

  return (
    <section className="card lift rounded-[22px] p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-semibold tracking-tight">Real-time voice recordings &amp; transcripts</h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2.5 py-0.5 text-[11px] font-medium text-green-800">
              <span className="size-2 animate-pulse rounded-full bg-green-500" />
              Live · {filterTitle}
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-zinc-500">
            Click any Zone or Machine node above to inspect its live foreman audio recordings and plain-English transcripts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="num rounded-full bg-zinc-100 px-3 py-1 text-[11.5px] font-medium text-zinc-700">
            {filtered.length} {filtered.length === 1 ? "recording" : "recordings"}
          </span>
          {hasFilter && (
            <button
              type="button"
              onClick={onClear}
              className="press rounded-full bg-white px-3 py-1 text-[11.5px] font-medium text-zinc-600 shadow-[var(--shadow-border)] hover:text-ink"
            >
              Show all nodes
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-zinc-50 py-10 text-center">
          <Mic className="mb-2 size-6 text-zinc-400" />
          <p className="text-[13.5px] font-medium text-ink">No voice recordings for {filterTitle} yet.</p>
          <p className="mt-1 text-[12px] text-zinc-500">Say &ldquo;Trana AI&rdquo; in the mobile app to stream a new recording in real time.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((l) => {
            const mInfo = l.machine_id ? snap.machines.find((x) => x.id === l.machine_id) : null;
            const zInfo = snap.zones.find((z) => z.id === l.zone_id);
            return (
              <li
                key={l.id}
                className={cn(
                  "flex flex-col justify-between rounded-2xl bg-zinc-50/90 p-4 shadow-[0_0_0_1px_oklch(0_0_0/0.05)]",
                  l.machine_id === state.machineId && "ring-2 ring-brand",
                )}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#fff7ed] px-2 py-0.5 font-semibold text-[#c2410c]">
                        {LOG_LABEL[l.type] ?? l.type}
                      </span>
                      {l.machine_id ? (
                        <button
                          type="button"
                          onClick={() => onSelectMachine(l.machine_id!)}
                          className="font-mono font-semibold text-ink hover:underline"
                        >
                          {mInfo ? `${mInfo.label} (${l.machine_id})` : l.machine_id}
                        </button>
                      ) : (
                        <span className="text-zinc-500">{zInfo?.name ?? l.zone_id}</span>
                      )}
                    </div>
                    <span className="text-zinc-400">{fmtDateTime(l.created_at)}</span>
                  </div>

                  <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-ink">
                    {l.foreman_name}
                    {l.source && l.source !== "voice" && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10.5px] font-medium text-zinc-600">{l.source === "form_scan" ? "Scanned form" : l.source === "photo" ? "Photo" : "Typed"}</span>}
                    {l.channel === "lora" && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10.5px] font-medium text-sky-800">Via LoRa (no internet)</span>}
                  </p>

                  {l.photo_blob_id && (
                    <a href={`/api/blobs/${l.photo_blob_id}`} target="_blank" rel="noreferrer" className="mt-2 block">
                      {/* eslint-disable-next-line @next/next/no-img-element -- private blob behind the session cookie */}
                      <img src={`/api/blobs/${l.photo_blob_id}`} alt={l.source === "form_scan" ? "Scanned form" : "Foreman photo"} className="max-h-40 w-full rounded-xl object-cover" />
                    </a>
                  )}

                  {l.audio_blob_id ? (
                    <div className="mt-2">
                      <audio controls preload="metadata" src={`/api/blobs/${l.audio_blob_id}`} className="h-8 w-full" />
                    </div>
                  ) : (
                    <div className="mt-2 flex items-center gap-2 rounded-xl bg-white px-3 py-1.5 text-[11px] text-zinc-500 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]">
                      <Volume2 className="size-3.5 text-[#b45309]" />
                      <span>{l.source === "form_scan" ? "Form read by Gemini" : l.source === "photo" ? "Photo read by Gemini" : "Speech transcript"} ({l.language.toUpperCase()})</span>
                    </div>
                  )}

                  {l.status === "processing" && (
                    <p className="mt-2 text-[12.5px] font-medium text-amber-700">Transcribing incoming audio…</p>
                  )}
                  {l.status === "failed" && (
                    <p className="mt-2 text-[12.5px] text-red-600">Transcription failed: {l.error}</p>
                  )}
                  {l.status === "done" && (
                    <>
                      <p className="mt-2 text-[13px] leading-snug font-medium text-ink">&ldquo;{l.transcript}&rdquo;</p>
                      {l.translation_en && l.translation_en !== l.transcript && (
                        <p className="mt-1 text-[12px] leading-snug text-zinc-600">English: {l.translation_en}</p>
                      )}
                    </>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-black/[0.05] pt-2.5">
                  <div className="flex flex-wrap gap-1">
                    {(l.extracted_points ?? []).slice(0, 3).map((pt, idx) => (
                      <span key={idx} className="rounded-full bg-white px-2 py-0.5 text-[10.5px] text-zinc-600 shadow-[0_0_0_1px_oklch(0_0_0/0.05)]">
                        {pt.key}: {pt.value}
                      </span>
                    ))}
                  </div>
                  <span className="num text-[10.5px] text-zinc-400">{Math.round((l.confidence ?? 0.9) * 100)}% conf</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function AnalyticsPage() {
  const { snap } = useSnapshot();
  const [moneyTab, setMoneyTab] = useState<"saved" | "recoverable">("saved");
  const [graphSel, setGraphSel] = useState<string | null>(null);
  const [exp, setExp] = useState<ExplorerState>(EMPTY_STATE);

  const savedTotal = snap ? snap.totals.verified_savings.live + snap.totals.verified_savings.sim : 0;
  const open = useMemo(
    () => (snap?.decisions ?? []).filter((d) => (d.status === "open" || d.status === "drafted") && d.savings && d.type !== "review" && !d.needs_review && (snap?.site.show_sim || d.source === "live_tag")),
    [snap],
  );
  const canLo = open.reduce((s, d) => s + Math.max(0, d.savings!.low), 0);
  const canHi = open.reduce((s, d) => s + d.savings!.high, 0);

  const ms = useMemo(() => (snap ? snap.machines.filter((m) => snap.site.show_sim || m.source === "live_tag") : []), [snap]);

  const foremenForMachine = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }[]>();
    if (!snap) return map;
    for (const m of ms) {
      const byFm = new Map<string, { id: string; name: string; count: number }>();
      for (const l of snap.voice_logs) {
        if (l.machine_id === m.id) {
          const cur = byFm.get(l.foreman_id) ?? { id: l.foreman_id, name: l.foreman_name, count: 0 };
          cur.count += 1;
          byFm.set(l.foreman_id, cur);
        }
      }
      if (!byFm.size) {
        const zLogs = snap.voice_logs.filter((l) => l.zone_id === m.zone_id);
        if (zLogs.length) {
          byFm.set(zLogs[0].foreman_id, { id: zLogs[0].foreman_id, name: zLogs[0].foreman_name, count: 0 });
        } else {
          const fm = foremanForZone(m.zone_id);
          byFm.set(fm.id, { id: fm.id, name: fm.name, count: 0 });
        }
      }
      map.set(m.id, [...byFm.values()]);
    }
    return map;
  }, [ms, snap]);

  const selectMachineNode = (id: string) => {
    if (!snap) return;
    const m = ms.find((x) => x.id === id);
    if (!m) return;
    setGraphSel(m.id);
    setExp({ zoneId: m.zone_id, machineHubOpen: true, machineId: m.id, foremanId: null, scopeMachineOnly: false });
  };

  const handleGraphClick = (id: string) => {
    if (!snap) return;
    setGraphSel(id);
    const z = snap.zones.find((x) => x.id === id);
    if (z) {
      setExp({ zoneId: z.id, machineHubOpen: false, machineId: null, foremanId: null, scopeMachineOnly: false });
      return;
    }
    const m = ms.find((x) => x.id === id);
    if (m) {
      setExp({ zoneId: m.zone_id, machineHubOpen: true, machineId: m.id, foremanId: null, scopeMachineOnly: false });
      return;
    }
    const fromContract = ms.find((x) => x.contract_id === id);
    if (fromContract) {
      setExp({ zoneId: fromContract.zone_id, machineHubOpen: true, machineId: fromContract.id, foremanId: null, scopeMachineOnly: false });
      return;
    }
    const inv = snap.invoices.find((x) => x.id === id);
    const invMachineId = inv?.lines.find((l) => l.machine_id)?.machine_id;
    const invM = invMachineId ? ms.find((x) => x.id === invMachineId) : undefined;
    if (invM) {
      setExp({ zoneId: invM.zone_id, machineHubOpen: true, machineId: invM.id, foremanId: null, scopeMachineOnly: false });
    }
  };

  const activeZone = snap?.zones.find((z) => z.id === exp.zoneId) ?? null;
  const activeMachine = ms.find((m) => m.id === exp.machineId) ?? null;
  const activeForeman = useMemo(
    () => (exp.foremanId
      ? (foremenForMachine.get(exp.machineId ?? "")?.find((f) => f.id === exp.foremanId) ?? { id: exp.foremanId, name: exp.foremanId, count: 0 })
      : null),
    [exp.foremanId, exp.machineId, foremenForMachine],
  );
  const zoneMachines = exp.zoneId ? ms.filter((m) => m.zone_id === exp.zoneId) : [];

  const foremanLogs = useMemo(() => {
    if (!snap || !exp.foremanId) return [];
    const allByFm = snap.voice_logs.filter((l) => l.foreman_id === exp.foremanId || (activeForeman && l.foreman_name === activeForeman.name));
    if (exp.scopeMachineOnly && exp.machineId) return allByFm.filter((l) => l.machine_id === exp.machineId);
    return [...allByFm].sort((a, b) => Number(b.machine_id === exp.machineId) - Number(a.machine_id === exp.machineId) || b.created_at.localeCompare(a.created_at));
  }, [snap, exp.foremanId, exp.scopeMachineOnly, exp.machineId, activeForeman]);

  return (
    <Shell snap={snap}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight">Analytics</h1>
          <p className="text-[13px] text-zinc-500">Money saved, interactive relationship graph, and real-time voice recordings &amp; transcripts.</p>
        </div>

        {/* Two tabs of money saved (not columns) */}
        {snap && (
          <div className="card flex items-center gap-3 rounded-2xl px-4 py-2.5">
            <div className="flex rounded-full bg-zinc-100 p-0.5">
              <button onClick={() => setMoneyTab("saved")} className={cn("press rounded-full px-3 py-1 text-[12px]", moneyTab === "saved" ? "bg-ink font-medium text-white" : "text-zinc-600")}>Saved so far</button>
              <button onClick={() => setMoneyTab("recoverable")} className={cn("press rounded-full px-3 py-1 text-[12px]", moneyTab === "recoverable" ? "bg-ink font-medium text-white" : "text-zinc-600")}>Can still save</button>
            </div>
            <div className="text-right">
              <p className="num text-[18px] leading-tight font-semibold text-ink">
                {moneyTab === "saved" ? inrCompact(savedTotal) : (open.length ? inrRangeCompact(canLo, canHi) : "₹0")}
              </p>
              <p className="text-[11px] text-zinc-500">
                {moneyTab === "saved" ? "returns done & refunds received" : `${open.length} open actions`}
              </p>
            </div>
          </div>
        )}
      </div>

      {!snap ? (
        <div className="grid min-h-[50vh] place-items-center text-sm text-zinc-500">Loading analytics…</div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
            <section className="stage rounded-[26px] p-5">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-semibold tracking-tight">Relationship graph</h2>
                  <p className="text-[12px] text-zinc-500">Click any zone or machine node to filter live recordings &amp; browse logs</p>
                </div>
                {graphSel && (
                  <button
                    type="button"
                    onClick={() => { setGraphSel(null); setExp(EMPTY_STATE); }}
                    className="rounded-full bg-white px-3 py-1 text-[11.5px] font-medium text-zinc-600 shadow-[var(--shadow-border)] hover:text-ink"
                  >
                    Reset selection
                  </button>
                )}
              </div>
              <ContextGraph snap={snap} selected={graphSel} onSelect={handleGraphClick} className="h-[460px] overflow-hidden rounded-2xl" />
            </section>

            <section className="card flex flex-col rounded-[22px] p-5">
              <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => { setGraphSel(null); setExp(EMPTY_STATE); }}
                  className={cn("rounded-full px-2.5 py-1", !exp.zoneId ? "bg-ink font-medium text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200")}
                >
                  Zones
                </button>
                {activeZone && (
                  <>
                    <span className="text-zinc-400">→</span>
                    <button
                      type="button"
                      onClick={() => { setGraphSel(activeZone.id); setExp({ zoneId: activeZone.id, machineHubOpen: false, machineId: null, foremanId: null, scopeMachineOnly: false }); }}
                      className={cn("rounded-full px-2.5 py-1", exp.zoneId && !exp.machineHubOpen ? "bg-ink font-medium text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200")}
                    >
                      {activeZone.name.split(" · ")[0]}
                    </button>
                  </>
                )}
                {exp.zoneId && (
                  <>
                    <span className="text-zinc-400">→</span>
                    <button
                      type="button"
                      onClick={() => { setGraphSel(exp.zoneId); setExp((s) => ({ ...s, machineHubOpen: true, machineId: null, foremanId: null })); }}
                      className={cn("rounded-full px-2.5 py-1", exp.machineHubOpen && !exp.machineId ? "bg-ink font-medium text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200")}
                    >
                      Machine
                    </button>
                  </>
                )}
                {activeMachine && (
                  <>
                    <span className="text-zinc-400">→</span>
                    <button
                      type="button"
                      onClick={() => { setGraphSel(activeMachine.id); setExp((s) => ({ ...s, foremanId: null })); }}
                      className={cn("rounded-full px-2.5 py-1 font-mono", exp.machineId && !exp.foremanId ? "bg-ink font-medium text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200")}
                    >
                      {activeMachine.id}
                    </button>
                  </>
                )}
                {activeForeman && (
                  <>
                    <span className="text-zinc-400">→</span>
                    <span className="rounded-full bg-brand px-2.5 py-1 font-medium text-ink">{activeForeman.name}</span>
                  </>
                )}
              </div>

              <div className="mb-3 border-b border-black/[0.06] pb-3">
                <h2 className="text-[16px] font-semibold tracking-tight">
                  {activeForeman ? `${activeForeman.name} · Voice logs`
                    : activeMachine ? `${activeMachine.label} (${activeMachine.id})`
                      : exp.machineHubOpen && activeZone ? `${activeZone.name} · Machines`
                        : activeZone ? activeZone.name
                          : "Select a Zone"}
                </h2>
                <p className="mt-0.5 text-[12px] text-zinc-500">
                  {activeForeman ? `All audio transcripts recorded by ${activeForeman.name}`
                    : activeMachine ? "Select the foreman below or view transcripts in the live panel"
                      : exp.machineHubOpen ? "Select a machine number below"
                        : activeZone ? "Click Machine below to view machines in this zone"
                          : "Step 1: Click any Zone in the Relationship graph or below"}
                </p>
              </div>

              {!exp.zoneId && (
                <div className="space-y-2">
                  {snap.zones.map((z) => (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => { setGraphSel(z.id); setExp({ zoneId: z.id, machineHubOpen: false, machineId: null, foremanId: null, scopeMachineOnly: false }); }}
                      className="press flex w-full items-center justify-between rounded-xl bg-zinc-50 px-3.5 py-2.5 text-left text-[13px] shadow-[0_0_0_1px_oklch(0_0_0/0.04)] hover:bg-zinc-100"
                    >
                      <span className="font-medium text-ink">{z.name}</span>
                      <span className="num text-[12px] text-zinc-500">{ms.filter((m) => m.zone_id === z.id).length} machines →</span>
                    </button>
                  ))}
                </div>
              )}

              {exp.zoneId && !exp.machineHubOpen && (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setExp((s) => ({ ...s, machineHubOpen: true }))}
                    className="press flex w-full items-center justify-between rounded-2xl bg-brand/20 px-4 py-3 text-left shadow-[0_0_0_1px_oklch(0.8_0.15_85/0.4)] hover:bg-brand/30"
                  >
                    <span>
                      <span className="block text-[14px] font-semibold text-ink">Machine</span>
                      <span className="block text-[12px] text-zinc-600">{zoneMachines.length} machines in {activeZone?.name.split(" · ")[0]}</span>
                    </span>
                    <span className="text-[13px] font-semibold text-ink">Expand →</span>
                  </button>
                </div>
              )}

              {exp.zoneId && exp.machineHubOpen && !exp.machineId && (
                <div className="scroll-contain max-h-[380px] space-y-1.5 overflow-y-auto pr-1">
                  {zoneMachines.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => selectMachineNode(m.id)}
                      className="press flex w-full items-center justify-between rounded-xl bg-zinc-50 px-3.5 py-2.5 text-left shadow-[0_0_0_1px_oklch(0_0_0/0.04)] hover:bg-zinc-100"
                    >
                      <span>
                        <span className="font-mono text-[13.5px] font-semibold text-ink">{m.id}</span>
                        <span className="ml-2 text-[12.5px] text-zinc-500">{m.label}</span>
                      </span>
                      <span className="text-[11.5px] text-zinc-500">Foreman →</span>
                    </button>
                  ))}
                </div>
              )}

              {exp.machineId && !exp.foremanId && (
                <div className="space-y-2">
                  {(foremenForMachine.get(exp.machineId) ?? []).map((fm) => (
                    <button
                      key={fm.id}
                      type="button"
                      onClick={() => setExp((s) => ({ ...s, foremanId: fm.id }))}
                      className="press flex w-full items-center justify-between rounded-xl bg-zinc-50 px-3.5 py-3 text-left shadow-[0_0_0_1px_oklch(0_0_0/0.04)] hover:bg-zinc-100"
                    >
                      <span>
                        <span className="block text-[13.5px] font-semibold text-ink">{fm.name}</span>
                        <span className="block text-[11.5px] text-zinc-500">{fm.count} voice logs on {exp.machineId}</span>
                      </span>
                      <span className="text-[12px] font-medium text-[#b45309]">View transcripts →</span>
                    </button>
                  ))}
                </div>
              )}

              {exp.foremanId && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="mb-3 flex items-center gap-1.5">
                    <button type="button" onClick={() => setExp((s) => ({ ...s, scopeMachineOnly: false }))} className={cn("rounded-full px-3 py-1 text-[11.5px]", !exp.scopeMachineOnly ? "bg-ink font-medium text-white" : "bg-zinc-100 text-zinc-600")}>All by {activeForeman?.name}</button>
                    {exp.machineId && <button type="button" onClick={() => setExp((s) => ({ ...s, scopeMachineOnly: true }))} className={cn("rounded-full px-3 py-1 text-[11.5px]", exp.scopeMachineOnly ? "bg-ink font-medium text-white" : "bg-zinc-100 text-zinc-600")}>{exp.machineId} only</button>}
                  </div>
                  <ul className="scroll-contain max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
                    {foremanLogs.map((l) => (
                      <li key={l.id} className={cn("rounded-xl bg-zinc-50 p-3 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]", l.machine_id === exp.machineId && "ring-1 ring-brand")}>
                        <div className="flex items-baseline justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-[#b45309]">{LOG_LABEL[l.type] ?? l.type}{l.machine_id ? ` · ${l.machine_id}` : ""}</span>
                          <span className="text-zinc-400">{fmtDateTime(l.created_at)}</span>
                        </div>
                        {l.audio_blob_id && <audio controls preload="none" src={`/api/blobs/${l.audio_blob_id}`} className="mt-2 h-8 w-full" />}
                        {l.status === "processing" && <p className="mt-1.5 text-[12.5px] text-zinc-500">Transcribing audio…</p>}
                        {l.status === "failed" && <p className="mt-1.5 text-[12.5px] text-red-600">Transcription failed: {l.error}</p>}
                        {l.status === "done" && (
                          <>
                            <p className="mt-1.5 text-[13px] leading-snug font-medium text-ink">{l.transcript}</p>
                            {l.translation_en && l.translation_en !== l.transcript && (
                              <p className="mt-1 text-[12px] text-zinc-600">English: {l.translation_en}</p>
                            )}
                          </>
                        )}
                      </li>
                    ))}
                    {!foremanLogs.length && <li className="py-8 text-center text-[13px] text-zinc-500">No audio logs from {activeForeman?.name} yet.</li>}
                  </ul>
                </div>
              )}
            </section>
          </div>

          <RealTimeVoicePanel
            snap={snap}
            state={exp}
            onSelectMachine={selectMachineNode}
            onClear={() => { setGraphSel(null); setExp(EMPTY_STATE); }}
          />
        </div>
      )}
    </Shell>
  );
}
