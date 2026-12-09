/**
 * Measures the real AI pipeline: time, tokens and cost per call, against the live Gemini API.
 * Uses the in-memory store and the sample site, so nothing is written to any database.
 *
 *   GEMINI_API_KEY=... npx tsx scripts/measure-ai.ts            # writes docs/ai-cost-latency.json
 *   GEMINI_API_KEY=... npx tsx scripts/measure-ai.ts --append   # adds this run to the existing file
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { LlmCall } from "../src/lib/types";
import { analyzeForemanWithClauses, draftEmail, extractContract, transcribeAudio } from "../src/lib/llm";
import { buildSeed } from "../src/lib/seed";
import { getStore } from "../src/lib/store";

async function main() {
const seed = buildSeed(Date.now());
const machines = seed.machines!.map((m) => ({ id: m.id, label: m.label, type: m.type, zone_id: m.zone_id }));
const fleetIds = machines.map((m) => m.id);
const clauses = seed.clauses!.map((c) => ({ doc_title: c.doc_title, number: c.number, heading: c.heading, text: c.text, page: c.page, topic: c.topic, machine_id: c.machine_id }));

// Realistic foreman reports: Hindi, Hinglish, English, multi-machine, zone-level.
const REPORTS = [
  "SL-07 ka kaam Level 2 pe kal khatam ho gaya, abhi khadi hai.",
  "Haan, SL-07 ko off-hire kar do, is hafte aur zaroorat nahi hai.",
  "DG-02 aaj bhi band raha. Zone B ka kaam khatam. SL-07 teen din se idle.",
  "एसी-वन चार दिन से बंद पड़ा है, ब्लॉकवर्क चेज़िंग कम्प्लीट है।",
  "SL-04 teen din se Zone A mein khadi hai, agar Zone C mein chahiye toh bhej sakte hain.",
  "BL-02 ke turntable ke neeche hydraulic oil leak ho raha hai, maine tag out kar diya.",
  "DG-02 meter reading is around 3021 hours, running for the podium slab.",
  "LT-01 yard mein khada hai, night pour aage badh gaya hai.",
  "The 12 m lift that came for Zone C is actually a 10 m one, wrong spec delivered.",
  "BL-03 facade bracket ka kaam ho gaya, isko wapas bhejna hai.",
];

const store = getStore();
const runs: { task: string; ok: boolean; error?: string }[] = [];
async function step(task: string, fn: () => Promise<unknown>) {
  try { await fn(); runs.push({ task, ok: true }); process.stdout.write("."); }
  catch (e) { runs.push({ task, ok: false, error: (e as Error).message }); process.stdout.write("x"); }
}

for (const text of REPORTS) await step("foreman_report", () => analyzeForemanWithClauses({ text, lang: "hi-IN", machines, clauses }));
for (const id of ["vl-s2", "vl-s3", "vl-s9"]) {
  const b64 = readFileSync(`public/audio/demo/${id}.m4a`).toString("base64");
  await step("transcribe_audio", () => transcribeAudio(b64, "audio/mp4", fleetIds));
}
for (const c of seed.contracts!.slice(0, 3)) await step("extract_contract", () => extractContract({ text: c.doc_text }, c.title));
await step("draft_email", () => draftEmail("offhire", { machine: "SL-07 (Scissor lift, 10 m class)", vendor: "Sample Rental Co. A", contract: "HA-SL07", notice_clause: 'clause 6.1: "2 days\' written notice"' }));
console.log();

const OUT = "docs/ai-cost-latency.json";
const prev = process.argv.includes("--append") && existsSync(OUT) ? (JSON.parse(readFileSync(OUT, "utf8")) as { calls?: LlmCall[]; tasks?: typeof runs; runs?: number }) : null;
const calls = [...(prev?.calls ?? []), ...(await store.all("llm_calls"))];
runs.unshift(...(prev?.tasks ?? []));
const q = (v: number[], p: number) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))]; };
const groups = new Map<string, typeof calls>();
for (const c of calls) { const k = `${c.purpose.split(" ")[0]}|${c.model}`; groups.set(k, [...(groups.get(k) ?? []), c]); }
const rows = [...groups].map(([k, v]) => {
  const ok = v.filter((c) => c.ok);
  const [purpose, model] = k.split("|");
  return {
    purpose, model, calls: v.length, ok: ok.length,
    p50_ms: ok.length ? q(ok.map((c) => c.ms), 0.5) : null, p90_ms: ok.length ? q(ok.map((c) => c.ms), 0.9) : null,
    avg_usd: ok.length ? ok.reduce((s, c) => s + c.cost_usd, 0) / ok.length : null,
    avg_in_tokens: ok.length ? Math.round(ok.reduce((s, c) => s + c.input_tokens, 0) / ok.length) : null,
    avg_out_tokens: ok.length ? Math.round(ok.reduce((s, c) => s + c.output_tokens, 0) / ok.length) : null,
  };
});
const out = {
    measured_at: new Date().toISOString(), runs: (prev?.runs ?? 0) + 1,
    note: "Live Gemini API calls from scripts/measure-ai.ts on the sample site. Costs use the paid Standard-tier prices in src/lib/llm.ts.",
    rows, total_usd: calls.reduce((s, c) => s + c.cost_usd, 0), tasks: runs, calls,
  };
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.table(rows);
console.log("failed:", runs.filter((r) => !r.ok));
}

main().catch((e) => { console.error(e); process.exit(1); });
