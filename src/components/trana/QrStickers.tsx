"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { Snapshot } from "./client";
import { CardHead } from "./bits";

/** One sticker per machine. Scanning opens the companion app on that machine's card. */
export function QrStickers({ snap }: { snap: Snapshot }) {
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    const o = window.location.origin;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrigin(o);
    Promise.all(snap.machines.map(async (m) => [m.id, await QRCode.toString(`${o}/app?m=${m.id}`, { type: "svg", margin: 1, width: 120 })] as const))
      .then((pairs) => setCodes(Object.fromEntries(pairs)));
  }, [snap.machines]);
  return (
    <section className="card rounded-[22px] p-5">
      <CardHead title="QR stickers for the machines" sub={`Stick one on each machine. The foreman scans it in the Trana app before taking the photo, so the photo is filed under the right machine. Print them after you deploy, so they point to ${origin || "the live address"}.`}
        right={<button onClick={() => window.print()} className="press inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1.5 text-[12px] font-medium text-white">Print</button>} />
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6 print:grid-cols-4">
        {snap.machines.map((m) => (
          <div key={m.id} className="flex flex-col items-center rounded-xl bg-white p-2 shadow-[var(--shadow-border)] print:break-inside-avoid">
            <div className="size-24" dangerouslySetInnerHTML={{ __html: codes[m.id] ?? "" }} />
            <span className="mt-1 font-mono text-[12px] font-semibold">{m.id}</span>
            <span className="text-[9px] text-zinc-500">Trana AI · scan to ask</span>
          </div>
        ))}
      </div>
    </section>
  );
}
