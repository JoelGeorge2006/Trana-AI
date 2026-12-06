"use client";
import { useEffect } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { fmtDate, fmtDateTime, inr, inrRange } from "@/lib/util";
import type { Contract } from "@/lib/types";
import type { MachineView, Snapshot } from "./client";
import { CitationChip, STATUS_META } from "./bits";
import { DecisionActions } from "./decisions";
import { InvoiceAudit, PhotoUpload } from "./InvoiceAudit";
import type { EvidenceSection } from "./FleetStage";

function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 space-y-2.5">
      <h3 className="text-[13px] font-semibold text-zinc-900">{title}</h3>
      {children}
    </section>
  );
}

function ForemanReports({ snap, m }: { snap: Snapshot; m: MachineView }) {
  const logs = snap.voice_logs.filter((l) => l.machine_id === m.id).slice(0, 4);
  return (
    <Section id="ev-vibration" title="Foreman voice reports">
      {logs.length === 0 ? (
        <p className="rounded-2xl bg-white px-3.5 py-3 text-[12.5px] text-zinc-500 shadow-[var(--shadow-border)]">
          No voice logs recorded for {m.id} yet.{m.idle_since ? ` Idle since ${fmtDateTime(m.idle_since)}.` : ""}
        </p>
      ) : (
        <ul className="space-y-2">
          {logs.map((l) => (
            <li key={l.id} className="rounded-2xl bg-white px-3.5 py-2.5 shadow-[var(--shadow-border)]">
              <div className="flex items-baseline justify-between text-[11px] text-zinc-500">
                <span className="font-medium text-ink">{l.foreman_name}</span>
                <span>{fmtDateTime(l.created_at)}</span>
              </div>
              <p className="mt-1 text-[12.5px] leading-snug text-zinc-800">{l.translation_en || l.transcript}</p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Clauses({ c }: { c: Contract }) {
  const terms = c.fields.filter((f) => f.value != null);
  return (
    <Section id="ev-contract" title={`Key terms · ${c.id}`}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {terms.map((f) => (
          <div key={f.key} className="rounded-xl bg-white px-3 py-2 shadow-[var(--shadow-border)]">
            <div className="text-[10.5px] text-zinc-500 capitalize">{f.key.replace(/_/g, " ")} · cl. {f.clause}</div>
            <div className="num text-[13px] font-semibold text-ink">{f.unit === "INR" ? inr(f.value!) : `${f.value} ${f.unit}`}</div>
            {(f.confidence < 0.8 || f.verified_quote === false) && <div className="text-[10px] text-red-600">Needs check</div>}
          </div>
        ))}
      </div>
    </Section>
  );
}

function PhotoAudit({ snap, m, onChanged }: { snap: Snapshot; m: MachineView; onChanged: () => void }) {
  const photo = snap.photos.filter((p) => p.machine_id === m.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const line = snap.audits.flatMap((a) => a.lines.map((l) => ({ a, l }))).find((x) => x.l.machine_id === m.id);
  const voiceCount = snap.voice_logs.filter((l) => l.machine_id === m.id).length;
  return (
    <Section id="ev-photo" title="Hour-meter photo audit">
      <div className="flex gap-3 rounded-2xl bg-white p-3 shadow-[var(--shadow-border)]">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/photos/${photo.id}`} alt={`Hour meter of ${m.id}`} className="h-20 w-28 shrink-0 rounded-lg object-cover outline outline-1 -outline-offset-1 outline-black/10" />
        ) : (
          <div className="grid h-20 w-28 shrink-0 place-items-center rounded-lg bg-zinc-100 text-[11px] text-zinc-500">No photo</div>
        )}
        <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
          <div><dt className="text-zinc-500">Photo reading</dt><dd className="num font-semibold">{photo?.reading != null ? `${photo.reading} h` : photo ? photo.status : "—"}</dd></div>
          <div><dt className="text-zinc-500">Foreman logs</dt><dd className="num">{voiceCount}</dd></div>
          <div><dt className="text-zinc-500">Invoice billed</dt><dd className="num">{line ? `${line.l.billed.hours != null ? `${line.l.billed.hours} h` : `${line.l.billed.days} d`} · ${line.a.number}` : "no invoice"}</dd></div>
          <div><dt className="text-zinc-500">GPS exit</dt><dd className="num">{line?.l.gps_exit ? fmtDateTime(line.l.gps_exit) : "on site"}</dd></div>
        </dl>
      </div>
      {line && line.l.findings.filter((f) => f.kind !== "unmatched").map((f, i) => <p key={i} className="text-[12.5px] leading-snug text-red-700">{f.text}</p>)}
      <PhotoUpload machineId={m.id} onChanged={onChanged} />
    </Section>
  );
}

function Chain({ snap, m, onSelect }: { snap: Snapshot; m: MachineView; onSelect: (id: string) => void }) {
  const act = snap.schedule.find((a) => a.id === m.next_need?.activity_id) ?? snap.schedule.find((a) => a.assigned.includes(m.id));
  const inv = snap.invoices.filter((i) => i.lines.some((l) => l.machine_id === m.id));
  const steps: [string, string, string | null][] = [
    ["Machine", m.id, null],
    ["Contract", m.contract_id, null],
    ["Zone", m.zone_name.split(" · ")[0], null],
    ...(act ? [["Schedule", `${act.id} · ${fmtDate(act.start)}`, null] as [string, string, string | null]] : []),
    ...inv.map((i) => ["Invoice", i.number, i.id] as [string, string, string | null]),
  ];
  return (
    <div className="rise flex flex-wrap items-center gap-1.5 text-[12px]">
      {steps.map(([k, v, link], i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-zinc-300">→</span>}
          {link ? (
            <button onClick={() => onSelect(link)} className="press rounded-full bg-white px-2.5 py-1 shadow-[var(--shadow-border)] hover:shadow-[var(--shadow-border-hover)]"><span className="text-zinc-500">{k}</span> <span className="font-semibold">{v}</span></button>
          ) : (
            <span className="rounded-full bg-white px-2.5 py-1 shadow-[var(--shadow-border)]"><span className="text-zinc-500">{k}</span> <span className="font-semibold">{v}</span></span>
          )}
        </span>
      ))}
    </div>
  );
}

function CostIfKept({ m }: { m: MachineView }) {
  const items: [string, string][] = [
    ["Idle rent so far", inr(m.idle_burn)],
    ["Re-hire charge", inr(m.rehire_cost)],
    ["Next hire period", fmtDate(m.next_cycle_start)],
    ["Notice deadline", fmtDateTime(m.notice_deadline)],
    ["Kept until next need", m.burn_forecast ? inrRange(m.burn_forecast.low, m.burn_forecast.high) : "—"],
    ["Needed next", m.next_need ? `${fmtDate(m.next_need.p10)}–${fmtDate(m.next_need.p90)}` : "not scheduled"],
  ];
  return (
    <Section title="Cost if kept">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map(([k, v]) => (
          <div key={k} className="rounded-xl bg-white px-3 py-2 shadow-[var(--shadow-border)]">
            <div className="text-[10.5px] text-zinc-500">{k}</div>
            <div className="num text-[13px] font-semibold">{v}</div>
          </div>
        ))}
      </div>
    </Section>
  );
}

export function Inspector({ snap, id, section, onSelect, onClose, onChanged }: { snap: Snapshot; id: string | null; section: EvidenceSection | null; onSelect: (id: string) => void; onClose: () => void; onChanged: () => void }) {
  const m = id ? snap.machines.find((x) => x.id === id) : undefined;
  const audit = id ? snap.audits.find((x) => x.invoice_id === id) : undefined;
  const c = m ? snap.contracts.find((x) => x.id === m.contract_id) : undefined;
  const d = m?.decision;

  useEffect(() => {
    if (!id || !section) return;
    const t = setTimeout(() => document.getElementById(`ev-${section}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 320);
    return () => clearTimeout(t);
  }, [id, section]);

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto border-none bg-[#f3f2ef] p-0 data-[side=right]:sm:max-w-xl sm:m-3 sm:h-[calc(100%-24px)] sm:rounded-[26px]">
        <SheetHeader className="sticky top-0 z-10 bg-[#f3f2ef]/90 px-5 py-4 backdrop-blur">
          <SheetTitle className="text-[18px] tracking-tight">{m ? `${m.id} · ${m.label}` : audit ? `Invoice ${audit.number}` : id}</SheetTitle>
          <SheetDescription className="text-[12.5px]">
            {m ? <>{STATUS_META[m.status].label} · {m.zone_name.split(" · ")[0]} · {m.vendor_name}</> : "Vendor invoice"}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-7 px-5 pt-1 pb-10">
          {m && <Chain snap={snap} m={m} onSelect={onSelect} />}
          {m && d && (
            <Section title="Recommendation">
              <div className="rounded-2xl bg-white p-4 shadow-[var(--shadow-border)]">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[15px] font-semibold tracking-tight">{d.title}</p>
                  <span className="num text-[11px] text-zinc-400">conf {d.confidence.toFixed(2)}</span>
                </div>
                {d.savings && d.type !== "keep" && <p className="num mt-0.5 text-[20px] font-semibold">{inrRange(d.savings.low, d.savings.high)}</p>}
                <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-700">{d.summary}</p>
                <div className="mt-3 flex flex-wrap gap-1">{d.citations.map((ct, i) => <CitationChip key={i} c={ct} />)}</div>
                {d.type !== "keep" && <div className="mt-3"><DecisionActions d={d} onDone={onChanged} size="md" /></div>}
              </div>
            </Section>
          )}
          {m && <ForemanReports snap={snap} m={m} />}
          {m && m.status !== "working" && m.status !== "offhired" && <CostIfKept m={m} />}
          {m && c && <Clauses c={c} />}
          {m && <PhotoAudit snap={snap} m={m} onChanged={onChanged} />}
          {audit && <InvoiceAudit snap={snap} a={audit} onOpen={onSelect} onChanged={onChanged} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}
