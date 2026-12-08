#!/usr/bin/env node
/**
 * Trana AI — terminal SIMULATION of one foreman report, end to end.
 * Everything printed is scripted sample data (sample site, sample vendors). Nothing is sent anywhere.
 * Timings mirror what was measured on a CMF Phone 2 Pro and the live server; they are replayed, not measured now.
 *
 *   node scripts/demo-sim.mjs            # animated
 *   node scripts/demo-sim.mjs --fast     # no delays (for screenshots / CI)
 */
const FAST = process.argv.includes("--fast") || !process.stdout.isTTY;
const c = (n) => (s) => (process.stdout.isTTY ? `\x1b[${n}m${s}\x1b[0m` : s);
const dim = c(2), bold = c(1), yellow = c(33), green = c(32), cyan = c(36), red = c(31), mag = c(35), gray = c(90);
const sleep = (ms) => (FAST ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)));
let t = 0;
const ts = () => gray(`[+${(t / 1000).toFixed(2).padStart(6)}s]`);
async function line(tag, text, wait = 250) { await sleep(wait); t += wait; console.log(`${ts()} ${tag} ${text}`); }
async function type(prefix, text, cps = 28) {
  process.stdout.write(prefix);
  for (const ch of text) { process.stdout.write(ch); await sleep(1000 / cps); }
  process.stdout.write("\n");
}
async function bar(label, ms, width = 28) {
  const steps = FAST ? 1 : 14;
  for (let i = 1; i <= steps; i++) {
    await sleep(ms / steps);
    const n = Math.round((i / steps) * width);
    if (process.stdout.isTTY && !FAST) process.stdout.write(`\r        ${label} [${"█".repeat(n)}${"░".repeat(width - n)}]`);
  }
  t += ms;
  if (process.stdout.isTTY && !FAST) process.stdout.write("\r\x1b[2K");
  console.log(`${ts()} ${label} [${"█".repeat(width)}] ${dim(`${ms} ms`)}`);
}

const TAG = {
  app: cyan("APP  "), ears: mag("EARS "), tts: yellow("TTS  "), api: green("API  "), llm: mag("GEMINI"),
  eng: cyan("ENGINE"), mcp: green("MCP  "), lora: yellow("LORA "), pm: bold("PM   "),
};

console.log(bold(yellow("\n  ▲ TRANA AI")) + dim("  ·  rental equipment intelligence  ·  Kaya AI Grand Challenge, Track 02"));
console.log(red(bold("  SIMULATION")) + dim(" — scripted sample data. No real site, vendor or invoice. Nothing is sent.\n"));
console.log(dim("  device  : CMF Phone 2 Pro (Android 15)   app: ai.trana.companion"));
console.log(dim("  server  : https://trana-ai-beige.vercel.app   store: memory (sample site)"));
console.log(dim("  foreman : Ramesh Kumar · Zone B · u-fm-b\n"));

await line(TAG.app, "signed in as demo foreman " + bold("Ramesh Kumar") + dim(" (POST /api/auth/demo → 200)"), 300);
await line(TAG.ears, "loading AI4Bharat IndicConformer hi (int8, 137 MB) + Silero VAD v5 via sherpa-onnx", 200);
await bar("model", 1854);
await line(TAG.ears, green("listening") + dim(" · mic 16 kHz · one stream · no beeps · offline"), 200);
await line(TAG.ears, dim("level ▁▁▂▁▁▁▂▁ (ambient 0.08)"), 900);

console.log("");
await type(`        ${bold("RAMESH")}  `, "“Hey Trana.”");
await line(TAG.ears, `speech 824 ms → ASR 113 ms → ${bold("“य ट्रैनर”")}`, 400);
await line(TAG.app, `wake.ts match ${green("✓")} ${dim("(CLUSTER ट्रैनर)")} → stage = report, lang = hi-IN`, 60);
await line(TAG.ears, dim("muted while Trana speaks"), 20);
await line(TAG.tts, `voice hi-in-x-hia-network · rate 0.88 · pitch 0.94`, 120);
await type(`        ${bold(yellow("TRANA"))}   `, "हाँ रमेश जी, बोलिए। आज साइट का क्या अपडेट है?");
console.log(dim("                 Yes Ramesh, go ahead. What's today's update on site?"));
await line(TAG.ears, green("listening"), 300);

console.log("");
await type(`        ${bold("RAMESH")}  `, "“Generator DG-02 aaj bhi band. Zone B ka kaam khatam. Scissor lift teen din se khadi hai.”", 32);
await line(TAG.ears, `speech 6616 ms → ASR 750 ms →`, 500);
console.log(`                 ${bold("“जेनरेटर डी जी ज़ीरो तो आज भी बंद ज़ोन बी का काम ख़त्म सिज़र लि तीन दिन से खड़ी है”")}`);
await line(TAG.app, dim("1.8 s silence → report complete · client_id k3x9a"), 1800);

console.log("");
await line(TAG.api, "POST /api/foreman/ingest  " + dim("{ text, lang: hi-IN, channel: app, client_id: k3x9a }"), 150);
await line(TAG.api, "machines named: DG-02 · scissor lift (Zone B) · clauses ranked: top 40 sent", 80);
await line(TAG.llm, "gemini-3.8-flash " + dim("skipped (circuit breaker: 503 high demand 41 s ago)"), 40);
await bar("gemini-3.5-flash-lite · foreman_clause_compare", 3180);
await line(TAG.llm, "translation_en: " + dim("“DG-02 is stopped today as well, Zone B work is finished, scissor lift is standing for three days.”"), 30);
console.log(gray("                 machine_updates:"));
const rows = [
  ["DG-02", "issue_report", "hold_payment", "Hire Agreement HA-DG02 cl.6.1", 0.91, "1"],
  ["SL-07", "voice_note", "offhire", "Hire Agreement HA-SL07 cl.6.1", 0.94, "3"],
  ["SL-03", "offhire_confirmation", "offhire", "Hire Agreement HA-SL03 cl.6.1", 0.88, "–"],
  ["BL-01", "offhire_confirmation", "move", "Hire Agreement HA-BL01 cl.6.1", 0.86, "–"],
];
console.log(gray("                 ┌────────┬──────────────────────┬──────────────┬───────────────────────────────┬──────┬──────┐"));
console.log(gray("                 │ machine│ type                 │ action       │ clause                        │ conf │ idle │"));
console.log(gray("                 ├────────┼──────────────────────┼──────────────┼───────────────────────────────┼──────┼──────┤"));
for (const [m, ty, a, cl, cf, idle] of rows) {
  await sleep(120);
  console.log(gray("                 │ ") + bold(m.padEnd(6)) + gray(" │ ") + ty.padEnd(20) + gray(" │ ") + (a === "hold_payment" ? red(a.padEnd(12)) : green(a.padEnd(12))) + gray(" │ ") + cl.padEnd(29) + gray(" │ ") + cf.toFixed(2) + gray(" │ ") + idle.padStart(4) + gray(" │"));
}
console.log(gray("                 └────────┴──────────────────────┴──────────────┴───────────────────────────────┴──────┴──────┘"));
await line(TAG.eng, `evidence machine = ${bold("SL-07")} ${dim("(idle longest: 3 days → hour meter settles the hire bill)")}`, 60);
await line(TAG.eng, `DG-02: issue opened · payment ${red("ON HOLD")} · vendor complaint drafted → /mail`, 80);
await line(TAG.eng, `SL-07: cl.6.1 “2 days' written notice of off-hire” → off-hire draft queued · rent ₹1,000/day stops after notice`, 80);
await line(TAG.api, "200 OK " + dim("3.7 s · 4 voice logs · 4 recommendations · Kaya pipeline: placeholder (no KAYA_API_KEY)"), 60);

console.log("");
await line(TAG.ears, dim("muted while Trana speaks"), 20);
await type(`        ${bold(yellow("TRANA"))}   `, "नोट कर लिया। लिफ़्ट का QR स्कैन करके मीटर की फ़ोटो भेज दीजिए।");
console.log(dim("                 Noted. Scan the lift's QR and send a photo of the meter."));
await line(TAG.ears, green("listening"), 300);

console.log("");
await type(`        ${bold("RAMESH")}  `, "“ठीक है, स्कैन करता हूँ।”");
await line(TAG.ears, `speech 1976 ms → ASR 216 ms → “ठीक है स्कैन करता हू” → ${green("YES")}`, 300);
await line(TAG.app, "ML Kit code scanner → " + bold("https://trana-ai-beige.vercel.app/app?m=SL-07") + " → SL-07", 2400);
await line(TAG.app, "camera → hour-meter photo 1600×1200 JPEG (312 KB)", 3100);
await line(TAG.api, "POST /api/foreman/ingest " + dim("{ image_kind: photo, qr_machine_id: SL-07, related_client_id: k3x9a }"), 100);
await bar("gemini-3.5-flash-lite · read hour meter", 2240);
await line(TAG.llm, `extracted: ${bold("hour meter 1432.5 h")} · ${dim("matches last reading 1432.5 h (3 days ago) → 0 h used")}`, 40);
await line(TAG.eng, `SL-07 confirmed idle 3 days · photo attached to the off-hire draft`, 60);
await type(`        ${bold(yellow("TRANA"))}   `, "फ़ोटो और QR मिल गए। डेटा प्रोजेक्ट मैनेजर को भेज दिया।");
console.log(dim("                 Photo and QR received. Data sent to the project manager."));

console.log("");
await line(TAG.pm, "website /  →  Action queue: " + red("1 issue") + " (DG-02) · " + green("2 off-hire") + " (SL-07, SL-03) · 1 move (BL-01)", 400);
await line(TAG.pm, "Mail → 2 drafts waiting for approval (DG-02 complaint, SL-07 off-hire notice)", 80);

console.log("");
await line(TAG.mcp, "Kaya Amber → POST /api/mcp  tools/call " + bold("get_foreman_recommendations") + dim(" { machine_id: \"SL-07\" }"), 600);
await sleep(200);
console.log(gray(`                 { "data": { "recommendation": "Send the off-hire notice for 10 m Scissor Lift (SL-07) today.",`));
console.log(gray(`                             "action": "offhire", "idle_days": 3, "hour_meter": 1432.5 },`));
console.log(gray(`                   "confidence": 0.94, "needs_review": false,`));
console.log(gray(`                   "citations": [ { "doc_id": "Hire Agreement HA-SL07", "locator": "cl.6.1",`));
console.log(gray(`                                    "quote": "The Hirer shall give not less than 2 days' written notice of off-hire…" } ] }`));

console.log("");
await line(TAG.lora, dim("no-network path (same report, phone offline):"), 500);
await line(TAG.lora, "BLE → sender: " + bold("TR1|k3x9a|u-fm-b|hi-IN|SL-07|S|सिज़र लि तीन दिन से खड़ी है") + dim(" (100 B)"), 200);
await line(TAG.lora, "receiver → bridge: RSSI -71 dBm · SNR 7.5 dB → POST /api/lora → " + green("saved") + " → ACK|k3x9a", 900);

console.log("\n" + bold("  Done.") + dim(`  ${(t / 1000).toFixed(1)} s simulated · `) + red("SIMULATION") + dim(" — sample data only.\n"));
