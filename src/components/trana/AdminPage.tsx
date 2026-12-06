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
  const [wsec, setWsec] = useState<Record<string, number>>({ SL07: 0, DG02: 0 });
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const origin = mounted ? window.location.origin : "";
  const op = async (body: Record<string, unknown>, ok = "Done") => {
    setMsg("Working…");
    try { const r = await api<Record<string, unknown>>("/api/admin", body); setMsg(`${ok}${r && "resumed" in r ? `: ${JSON.stringify(r.resumed)}` : ""}`); refresh(); }
    catch (e) { setMsg((e as Error).message); }
  };
  const sl = snap?.machines.find((m) => m.id === "SL-07");
  const devsim = (tag: string, st: number, btn = 0) => {
    const next = (wsec[tag] ?? 0) + (st ? 300 : 0);
    setWsec({ ...wsec, [tag]: next });
    return op({ op: "devsim", tag, st, btn, wsec: next }, `DEV-SIM packet sent for ${tag}`);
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

        <Card title="Gateway" desc="The ESP32 gateway POSTs each tag packet to /api/ingest with Authorization: Bearer <token>. Tokens live in the GATEWAY_TOKENS env var (GW-01:secret).">
          <pre className="overflow-x-auto rounded-lg bg-gray-900 p-3 text-[11px] text-gray-100">{`curl -X POST ${origin}/api/ingest \\
  -H "Authorization: Bearer $GATEWAY_TOKEN" -H "Content-Type: application/json" \\
  -d '{"id":"SL07","st":1,"wsec":15840,"lat":19.0670,"lon":72.8665,"fix":1,"btn":0,"seq":213,"bat":87,"rssi":-71}'`}</pre>
          {sl?.live && <p className="text-xs text-gray-500">SL-07 last seen {new Date(sl.live.last_seen).toLocaleString("en-IN")} via {sl.live.gw}</p>}
        </Card>

        <Card title="DEV-SIM tag packets (no hardware)" desc="For testing before the tags are ready. These packets are tagged DEV-SIM and every screen labels them as simulated — never use them in the recorded demo as if they were hardware.">
          {["SL07", "DG02"].map((t) => (
            <div key={t} className="flex flex-wrap items-center gap-2">
              <span className="w-12 font-mono text-xs">{t}</span>
              <Button size="sm" variant="outline" onClick={() => devsim(t, 1)}>Working</Button>
              <Button size="sm" variant="outline" onClick={() => devsim(t, 0)}>Idle</Button>
              <Button size="sm" variant="outline" onClick={() => devsim(t, 0, 1)}>Press off-hire button</Button>
            </div>
          ))}
        </Card>

        <Card title="Site geofence" desc="Re-centre the site and zone polygons on where your tags actually are (e.g. the GPS fix from your outdoor test).">
          <Button variant="outline" disabled={sl?.live?.lat == null} onClick={() => op({ op: "recenter", lat: sl?.live?.lat, lon: sl?.live?.lon }, "Site re-centred on SL-07's last fix")}>
            Re-centre on SL-07&apos;s last GPS fix
          </Button>
        </Card>

        <Card title="Recovery & data" desc="Agent runs left pending or failed by a restart or API outage are retried automatically by cron; you can also run them now.">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => op({ op: "resume" }, "Resumed runs")}>Resume pending agent runs</Button>
            <Button variant="outline" onClick={() => op({ op: "show_sim", value: !(snap?.site.show_sim ?? true) }, "Default simulated-machine visibility toggled")}>
              {snap?.site.show_sim ? "Hide" : "Show"} simulated machines by default
            </Button>
            <Button variant="destructive" onClick={() => confirm("Rebuild the synthetic sample site around today's date? Live tag data is kept.") && op({ op: "reset", keep_live: true }, "Sample site rebuilt")}>
              Rebuild sample site
            </Button>
          </div>
        </Card>
        <Card title="Other tools" desc="Upload real contracts, invoices or schedules for Claude to read, or use the web version of the phone app.">
          <div className="flex flex-wrap gap-4 text-[13px] font-medium">
            <Link href="/documents" className="underline-offset-2 hover:underline">Documents</Link>
            <Link href="/capture" className="underline-offset-2 hover:underline">Hour-meter photo (web)</Link>
            <Link href="/app" className="underline-offset-2 hover:underline">Companion app (web)</Link>
          </div>
        </Card>
        {snap && <QrStickers snap={snap} />}
        {snap && <UnderTheHood snap={snap} />}
      </main>
    </Shell>
  );
}
