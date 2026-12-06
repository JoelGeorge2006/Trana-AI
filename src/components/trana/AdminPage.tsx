"use client";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, useSnapshot } from "./client";
import Link from "next/link";
import { Shell } from "./Header";
import { UnderTheHood } from "./UnderTheHood";
import { QrStickers } from "./QrStickers";

function Card({ title, children, desc }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-2 rounded-[22px] p-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {desc && <p className="text-xs text-gray-500">{desc}</p>}
      {children}
    </section>
  );
}

export function AdminPage() {
  const { snap, refresh } = useSnapshot();
  const [days, setDays] = useState("6");
  const [msg, setMsg] = useState<string | null>(null);
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const origin = mounted ? window.location.origin : "";
  const op = async (body: Record<string, unknown>, ok = "Done") => {
    setMsg("Working…");
    try { const r = await api<Record<string, unknown>>("/api/admin", body); setMsg(`${ok}${r && "resumed" in r ? `: ${JSON.stringify(r.resumed)}` : ""}`); refresh(); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <Shell snap={snap}>
      <main className="mx-auto w-full max-w-3xl space-y-4 py-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-[28px] font-semibold tracking-tight">Admin</h1>
          <span className="rounded-full bg-green-100 px-3 py-1 text-[11.5px] font-medium text-green-800">Full admin access active</span>
        </div>
        {msg && <p className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs text-gray-700">{msg}</p>}

        <Card title="Time shift (demo: “let's skip ahead six days”)" desc="Moves the site clock forward so the agent re-evaluates idle time, notice deadlines and hire periods. A banner shows on every page while shifted.">
          <div className="flex gap-2">
            <Input className="w-28" value={days} onChange={(e) => setDays(e.target.value)} inputMode="decimal" />
            <Button onClick={() => op({ op: "time_offset", days: Number(days) }, `Site clock shifted ${days} days`)}>Apply</Button>
            <Button variant="outline" onClick={() => op({ op: "time_offset", days: 0 }, "Back to real time")}>Reset to real time</Button>
          </div>
          <p className="text-xs text-gray-500">Current offset: {snap ? (snap.time_offset_ms / 86_400_000).toFixed(1) : "…"} days</p>
        </Card>

        <Card title="LoRa base station" desc="Foremen with no internet send short reports from the phone to a LoRa sender over Bluetooth. The LoRa receiver at the site office is plugged into this laptop by USB. The bridge script reads each line and posts it here.">
          <pre className="overflow-x-auto rounded-lg bg-gray-900 p-3 text-[11px] text-gray-100">{`TRANA_SERVER=${origin} GATEWAY_TOKEN=<secret> \\
  node scripts/lora-bridge.mjs /dev/cu.usbserial-0001

# One LoRa line (max 200 bytes):
TR1|<client_id>|<foreman_id>|<lang>|<machine or ->|<N|S|M|D|O|H>|<text>`}</pre>
          {(() => {
            const lora = (snap?.voice_logs ?? []).filter((l) => l.channel === "lora").slice(0, 5);
            return lora.length
              ? <ul className="space-y-1 text-xs text-gray-600">{lora.map((l) => <li key={l.id}>{new Date(l.created_at).toLocaleString("en-IN")} · {l.foreman_name} · {l.machine_id ?? "no machine"} · {l.transcript}</li>)}</ul>
              : <p className="text-xs text-gray-500">No LoRa reports yet.</p>;
          })()}
        </Card>

        <Card title="Recovery & data" desc="Agent runs left pending or failed by a restart or API outage are retried automatically by cron; you can also run them now.">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => op({ op: "resume" }, "Resumed runs")}>Resume pending agent runs</Button>
            <Button variant="outline" onClick={() => op({ op: "show_sim", value: !(snap?.site.show_sim ?? true) }, "Default simulated-machine visibility toggled")}>
              {snap?.site.show_sim ? "Hide" : "Show"} simulated machines by default
            </Button>
            <Button variant="destructive" onClick={() => confirm("Rebuild the synthetic sample site around today's date?") && op({ op: "reset", keep_live: true }, "Sample site rebuilt")}>
              Rebuild sample site
            </Button>
          </div>
        </Card>
        <Card title="Other tools" desc="Upload real contracts, invoices or schedules for Gemini to read, or open the web version of the foreman app.">
          <div className="flex flex-wrap gap-4 text-[13px] font-medium">
            <Link href="/documents" className="underline-offset-2 hover:underline">Documents</Link>
            <Link href="/app" className="underline-offset-2 hover:underline">Foreman app (web)</Link>
          </div>
        </Card>
        {snap && <QrStickers snap={snap} />}
        {snap && <UnderTheHood snap={snap} />}
      </main>
    </Shell>
  );
}
