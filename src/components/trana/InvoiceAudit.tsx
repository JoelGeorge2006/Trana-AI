"use client";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { fmtDate, fmtDateTime, inr } from "@/lib/util";
import type { InvoiceAudit as Audit, Snapshot } from "./client";
import { api } from "./client";
import { CitationChip } from "./bits";
import { DecisionActions } from "./decisions";
import { fileToDataUrl } from "./imaging";

export function PhotoUpload({ machineId, onChanged }: { machineId: string; onChanged: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <label className="cursor-pointer text-[12px] font-medium text-zinc-600 underline-offset-2 hover:text-ink hover:underline">
      Upload hour-meter photo
      <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        setMsg("Uploading…");
        try { await api("/api/photos", { machine_id: machineId, data_url: await fileToDataUrl(f) }); setMsg("Claude is reading the meter…"); onChanged(); }
        catch (err) { setMsg((err as Error).message); }
      }} />
      {msg && <span className="ml-2 font-normal text-zinc-500 no-underline">{msg}</span>}
    </label>
  );
}

/** Line-by-line invoice audit: vendor bill vs sensor hours, hour-meter photo and GPS exit. */
export function InvoiceAudit({ snap, a, onOpen, onChanged }: { snap: Snapshot; a: Audit; onOpen: (id: string) => void; onChanged: () => void }) {
  const d = snap.decisions.find((x) => x.key === `dispute:${a.invoice_id}`);
  const vendor = snap.vendors.find((v) => v.id === a.vendor_id);
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] text-zinc-500">{vendor?.name}{a.is_sample && " · sample document"}</p>
        <p className="num text-[13px]">To dispute <span className="font-semibold">{inr(a.disputed_total)}</span></p>
      </div>
      {a.lines.map((l) => {
        const bad = l.findings.some((f) => f.amount > 0);
        return (
          <div key={l.line_no} className={cn("rounded-2xl bg-white p-3 shadow-[var(--shadow-border)]", bad && "ring-1 ring-red-200")}>
            <div className="flex items-baseline justify-between">
              <p className="text-[13px]">Line {l.line_no} · {l.machine_id ? <button onClick={() => onOpen(l.machine_id!)} className="font-mono font-semibold hover:underline">{l.machine_id}</button> : <span className="font-mono">“{l.raw_ref}”</span>}</p>
              <p className="num text-[13px] font-semibold">{inr(l.billed.amount)}</p>
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] sm:grid-cols-4">
              <div><dt className="text-zinc-500">Vendor billed</dt><dd className="num">{fmtDate(l.billed.from)}–{fmtDate(l.billed.to)}, {l.billed.days} d{l.billed.hours != null && `, ${l.billed.hours} h`}</dd></div>
              <div><dt className="text-zinc-500">Sensor hours</dt><dd className="num">{l.sensor_hours != null ? `${l.sensor_hours} h${l.hour_cap != null ? ` (cap ${l.hour_cap})` : ""}` : "—"}</dd></div>
              <div><dt className="text-zinc-500">Hour-meter photo</dt><dd className="num">{l.photo ? `${l.photo.reading ?? "?"} h · conf ${l.photo.confidence}` : "none"}</dd></div>
              <div><dt className="text-zinc-500">GPS exit</dt><dd className="num">{l.gps_exit ? fmtDateTime(l.gps_exit) : "still on site"}</dd></div>
            </dl>
            {l.findings.map((f, i) => (
              <div key={i} className="mt-2">
                <p className={cn("text-[12.5px] leading-snug", f.kind === "unmatched" ? "text-zinc-700" : "text-red-700")}>{f.text}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {f.amount > 0 && <span className="num text-[12px] font-semibold">{inr(f.amount)}</span>}
                  <span className="num text-[11px] text-zinc-400">conf {f.confidence.toFixed(2)}</span>
                  {f.citations.slice(1, 4).map((c, j) => <CitationChip key={j} c={c} />)}
                </div>
              </div>
            ))}
            {!l.findings.length && <p className="mt-2 text-[12px] text-green-700">Matches the evidence.</p>}
          </div>
        );
      })}
      {d && <DecisionActions d={d} onDone={onChanged} size="md" />}
    </div>
  );
}
