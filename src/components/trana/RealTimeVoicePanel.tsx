"use client";
import { useMemo } from "react";
import { Mic, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtDateTime } from "@/lib/util";
import type { Snapshot } from "./client";

type LogLike = { id: string; audio_blob_id: string | null };

/** Where a voice log's audio plays from: the foreman's own recording, or (for the 10 seeded sample logs) a demo clip. */
export function voiceAudio(l: LogLike): { src: string; demo: boolean } | null {
  if (l.audio_blob_id) return { src: `/api/blobs/${l.audio_blob_id}`, demo: false };
  if (/^vl-s\d+$/.test(l.id)) return { src: `/audio/demo/${l.id}.m4a`, demo: true };
  return null;
}

/** Audio player for a voice log. Demo clips are labelled so nobody mistakes them for a real foreman. */
export function VoiceClip({ log, className }: { log: LogLike; className?: string }) {
  const a = voiceAudio(log);
  if (!a) return null;
  return (
    <div className={cn("mt-2", className)}>
      <audio controls preload="metadata" src={a.src} className="h-8 w-full" />
      {a.demo && <p className="mt-1 text-[10.5px] text-zinc-400">Demo audio: synthesised voice reading the sample transcript.</p>}
    </div>
  );
}

export interface ExplorerState {
  zoneId: string | null;
  machineHubOpen: boolean;
  machineId: string | null;
  foremanId: string | null;
  scopeMachineOnly: boolean;
}

export const EMPTY_EXPLORER: ExplorerState = {
  zoneId: null,
  machineHubOpen: false,
  machineId: null,
  foremanId: null,
  scopeMachineOnly: false,
};

export const LOG_LABEL: Record<string, string> = {
  status_question: "Status update",
  offhire_confirmation: "Return confirmation",
  issue_report: "Issue report",
  spec_mismatch: "Wrong machine",
  voice_note: "Voice note",
};

export function RealTimeVoicePanel({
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

                  {voiceAudio(l) ? (
                    <VoiceClip log={l} />
                  ) : (
                    <div className="mt-2 flex items-center gap-2 rounded-xl bg-white px-3 py-1.5 text-[11px] text-zinc-500 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]">
                      <Volume2 className="size-3.5 text-[#b45309]" />
                      <span>{l.source === "form_scan" ? "Form read by Gemini" : l.source === "photo" ? "Photo read by Gemini" : "Speech transcript"} ({l.language.toUpperCase()})</span>
                    </div>
                  )}

                  {l.status === "processing" && <p className="mt-2 text-[12.5px] font-medium text-amber-700">Transcribing incoming audio…</p>}
                  {l.status === "failed" && <p className="mt-2 text-[12.5px] text-red-600">Transcription failed: {l.error}</p>}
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
