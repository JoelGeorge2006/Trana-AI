"use client";
import { useState } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmtDateTime } from "@/lib/util";
import { api, usePin, useSnapshot } from "./client";
import { Shell } from "./Header";
import { Confidence } from "./bits";
import { fileToDataUrl, syntheticMeter } from "./imaging";

export function CapturePage() {
  const { snap, refresh } = useSnapshot();
  const pin = usePin();
  const [machine, setMachine] = useState("");
  const [preview, setPreview] = useState<{ url: string; synthetic: boolean } | null>(null);
  const [synth, setSynth] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const machines = snap?.machines.filter((m) => m.status !== "offhired") ?? [];
  const recent = snap?.photos.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6) ?? [];

  const send = async () => {
    if (!machine || !preview) return;
    setMsg("Uploading…");
    try {
      await api("/api/photos", { machine_id: machine, data_url: preview.url, synthetic: preview.synthetic });
      setMsg("Uploaded. Claude Haiku is reading the meter — result appears below and in the audit panel.");
      setPreview(null);
      refresh();
    } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <Shell snap={snap}>
      <main className="mx-auto w-full max-w-lg space-y-4 py-2">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight">Hour-meter photo</h1>
          <p className="text-sm text-gray-500">Foreman: pick the machine, photograph its hour meter. Trana AI reads it and compares it with the sensor log and the vendor&apos;s invoice.</p>
        </div>
        {!pin && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">Unlock with the site PIN (top right) to upload.</p>}
        <select className="h-10 w-full rounded-full bg-white px-4 shadow-[var(--shadow-border)] text-sm" value={machine} onChange={(e) => setMachine(e.target.value)}>
          <option value="">Select machine…</option>
          {machines.map((m) => <option key={m.id} value={m.id}>{m.id} · {m.label} · {m.zone_name}{m.source === "simulated" ? " (simulated)" : ""}</option>)}
        </select>
        <label className="flex h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-[24px] border-2 border-dashed border-zinc-300 bg-white/60 text-sm text-gray-600 hover:border-gray-400">
          <Camera className="size-7" />
          Take photo / choose image
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPreview({ url: await fileToDataUrl(f), synthetic: false }); }} />
        </label>
        <details className="card rounded-2xl px-3 py-2 text-xs">
          <summary className="cursor-pointer text-gray-600">No machine to hand? Generate a synthetic test meter image</summary>
          <p className="mt-2 text-gray-500">Renders a fake meter showing the number you type. It is flagged <b>synthetic</b> everywhere — use it only to test the vision pipeline.</p>
          <div className="mt-2 flex gap-2">
            <Input placeholder="e.g. 4412.6" value={synth} onChange={(e) => setSynth(e.target.value)} inputMode="decimal" />
            <Button variant="outline" onClick={() => { const n = Number(synth); if (Number.isFinite(n) && n >= 0) setPreview({ url: syntheticMeter(n), synthetic: true }); }}>Render</Button>
          </div>
        </details>
        {preview && (
          <div className="space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview.url} alt="Hour meter preview" className="w-full rounded-xl border" />
            <Button className="w-full" disabled={!machine || !pin} onClick={send}>Send for reading{preview.synthetic ? " (synthetic)" : ""}</Button>
          </div>
        )}
        {msg && <p className="text-sm text-gray-600">{msg}</p>}
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Recent readings</h2>
          {recent.length === 0 && <p className="text-xs text-gray-400">None yet.</p>}
          {recent.map((p) => (
            <div key={p.id} className="flex items-center gap-3 card rounded-2xl p-2 text-xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/photos/${p.id}`} alt="" className="h-12 w-16 rounded object-cover" />
              <div className="flex-1">
                <div className="font-medium">{p.machine_id} · {p.status === "pending" ? "reading…" : p.status === "failed" ? "failed" : `${p.reading ?? "?"} h`}{p.synthetic && <span className="ml-1 text-violet-600">synthetic</span>}</div>
                <div className="text-gray-500">{fmtDateTime(p.created_at)} {p.model && `· ${p.model}`}</div>
                {p.notes && <div className="text-gray-500">{p.notes}</div>}
              </div>
              {p.confidence != null && <Confidence value={p.confidence} />}
            </div>
          ))}
        </section>
      </main>
    </Shell>
  );
}
