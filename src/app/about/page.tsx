import Link from "next/link";
import { REPO_URL, RULES, SUBMISSION } from "@/lib/submission";

export const metadata = { title: "About · Trana AI", description: "Trana AI submission notes for the Kaya AI Grand Challenge, Track 02." };

const HOW = [
  "A tag on each rented machine measures vibration (MPU6050) and position (GPS). It sends data over LoRa to a site gateway.",
  "The gateway posts each packet to /api/ingest. Trana AI stores working hours, zone and site exits.",
  "Claude reads each rental contract. It extracts rates, hire periods, notice and hour caps, with clause numbers.",
  "Fixed rules compare idle time, the next hire period and the schedule. The result is off-hire, move, keep or dispute.",
  "Invoices are checked line by line against sensor hours, hour-meter photos and GPS exit times.",
  "The foreman confirms by voice in the Android app, or the site office clicks once on the dashboard.",
  "Amber, Kaya AI's procurement agent, asks Trana AI through MCP before it buys or pays.",
];

export default function About() {
  return (
    <div className="px-2 py-2 sm:px-4 sm:py-4 lg:px-6 lg:py-6">
      <main className="app-frame mx-auto w-full max-w-[920px] rounded-[28px] p-6 sm:rounded-[34px] sm:p-10">
        <Link href="/" className="text-[13px] text-zinc-500 hover:text-ink">← Back to the dashboard</Link>
        <h1 className="mt-4 text-[32px] leading-tight font-semibold tracking-tight">Trana AI</h1>
        <p className="mt-2 text-[15px] text-zinc-600">Rental equipment intelligence for construction sites. Submission notes for the Kaya AI Grand Challenge.</p>

        <h2 className="mt-10 text-[17px] font-semibold">Submission</h2>
        <ul className="mt-3 divide-y divide-black/[0.06] rounded-2xl bg-white shadow-[var(--shadow-card)]">
          {SUBMISSION.map((s) => (
            <li key={s.label} className="grid grid-cols-[120px_1fr] gap-4 px-5 py-3 text-[14px]">
              <span className="text-zinc-500">{s.label}</span>
              {s.href ? <a href={s.href} target="_blank" rel="noreferrer" className="underline underline-offset-4">{s.value}</a> : <span className={s.pending ? "text-zinc-500 italic" : ""}>{s.value}</span>}
            </li>
          ))}
        </ul>

        <h2 className="mt-10 text-[17px] font-semibold">How it works</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-[14px] leading-relaxed text-zinc-800">
          {HOW.map((h) => <li key={h}>{h}</li>)}
        </ol>

        <h2 className="mt-10 text-[17px] font-semibold">How Trana AI meets the rules</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {RULES.map((r) => (
            <div key={r.rule} className="rounded-2xl bg-white p-4 shadow-[var(--shadow-card)]">
              <p className="text-[14px] font-semibold">{r.rule}</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[13px] leading-snug text-zinc-700">
                {r.how.map((h) => <li key={h}>{h}</li>)}
              </ul>
            </div>
          ))}
        </div>

        <h2 className="mt-10 text-[17px] font-semibold">Run it</h2>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[14px] text-zinc-800">
          <li>Clone the <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline underline-offset-4">repository</a>.</li>
          <li>Run <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-[13px]">npm install</code>.</li>
          <li>Run <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-[13px]">npm run dev</code> and open localhost:3000. The admin PIN is 0000 in development.</li>
          <li>Optional: set ANTHROPIC_API_KEY for document reading, photo reading and translation.</li>
        </ol>
        <p className="mt-10 text-[12px] text-zinc-500">Powered by Kaya AI · Amber MCP Agent. Sample vendors, contracts and invoices are test data and are marked “sample”.</p>
      </main>
    </div>
  );
}
