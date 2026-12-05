# Trana AI

Trana AI helps construction teams eliminate silent equipment rental waste, avoid duplicate machine rentals, and stop paying overbilled vendor invoices.

> **The sensor gives the evidence, the agent makes the decision, the button makes it happen.**
> Kaya AI Grand Challenge · Track 02 (Contextual Intelligence)

A cheap tag on every rented machine (ESP32 + MPU6050 vibration + GPS + LoRa + an off-hire button) records when the machine actually works and where it is. Trana AI joins that with the **rental contract**, the **project schedule** and the **vendor invoice** to decide, for each machine, whether to **off-hire, move, keep or dispute**. Every number comes with a citation. Anything under 0.80 confidence goes to a human. The decisions are also exposed to Kaya's **Amber** procurement agent as an **MCP server**.

---

## What's on the dashboard

| Panel | What it does |
|---|---|
| **Rupee counters (hero)** | Daily fleet rental burn, a per-second counter of money leaking on idle machines, verified rupees saved (only executed off-hires and received credit notes), and the recoverable amount shown as a range. |
| **Action required** | Only the exceptions: off-hire today, move instead of renting, dispute an invoice, needs a human. Each shows a ₹ range, a confidence score and a one-click action. |
| **3D machine view** | A three.js model of the live-tagged machine (SL-07 scissor lift or DG-02 generator). The lift raises and lowers only while the tag reports "working"; the tag LED and floor ring show the status. Drag to rotate. |
| **Fleet by zone** | Every machine as a tile, grouped by zone. Green = working, orange = idle and costing money, red = over break-even or overbilled, grey = off-hired, dashed = no tag data. |
| **Evidence drawer** | Click any machine or invoice: the evidence chain (machine → contract → zone → schedule activity → invoice), the recommendation with citations, a 14-day working-hour chart from vibration, cost if kept, and the contract text with the cited clauses highlighted. |
| **Invoice audit (`/invoices`)** | Per invoice line, side by side: hour-meter photo reading (± range, confidence), MPU6050 sensor hours, GPS exit time, and the vendor's bill. One click generates the dispute. Drag a photo onto a row, or use the phone page `/capture`. |
| **Off-hire log (`/invoices`, second tab)** | Notices created by the physical tag button (seq number, gateway ACK) or by agent recommendations, with the usage-log CSV attached. A human approves before anything is sent. |
| **Trana Copilot (home, right column)** | Suggested actions, the two biggest money items, and a chat-style log of MCP calls: Amber's question, Trana AI's structured answer, confidence, sources, latency and the raw JSON. "Run Amber scenario" runs a real MCP client against the endpoint. |

Other pages: `/invoices` (invoice audit and off-hire log), `/capture` (phone hour-meter photo), `/docs` (upload contracts, invoices and schedules for Claude to extract), `/admin` (time shift for the demo, gateway info, DEV-SIM packets, geofence re-centre, recovery).

## Honesty rules (from the challenge rules)

- **No invented vendors or records.** The bundled sample site is synthetic and labelled everywhere: `SAMPLE SITE`, `SIMULATED` badges, `SYNTHETIC SAMPLE DOCUMENT` watermarks. Vendor names are placeholders (`Sample Rental Co. A/B/C`, `.example` emails). Upload real documents on `/docs` to replace them.
- **Live tags are only hardware.** SL-07 and DG-02 get usage **only** from packets posted to `/api/ingest`. With no packets they show "No tag data" and Trana AI refuses to guess. Packets from the dev simulator are tagged `DEV-SIM` and labelled as such.
- **Every answer has sources.** Clause number and verbatim quote, schedule row, packet timestamp, GPS exit event, photo ID, invoice line.
- **Confidence and handoff.** Every decision and MCP response has `confidence` and `needs_review`. Below 0.80 it is never auto-actioned. Unmatched invoice lines ("SL-11") are flagged, not guessed. If Claude's quote can't be found verbatim in the contract, that field's confidence is capped at 0.6.
- **Ranges, not single guesses.** Savings, next-needed date (P10–P90 from schedule float and slip), hour-meter reading (low–high) and the idle-burn forecast are all ranges.
- **Equipment only.** The foreman is `FM-01`, the gateway is `GW-01`. No personal data.

## Architecture

```
[Machine tag ×N]                         [Site gateway]            [Vercel: Next.js]                         [Supabase]
ESP32+MPU6050+GPS+LoRa+button ──LoRa──►  ESP32+LoRa ──HTTPS──►  POST /api/ingest (bearer token) ───────►  Postgres (+Realtime)
                                                                    │  dedupe (tag,seq) · zone (point-in-polygon)
Phone /capture ── hour-meter photo ──────────────────────────────► │  left-site event · daily hours · button → draft
                                                                    ▼
                         Decision engine (deterministic, src/lib/engine.ts)
                         contract terms × sensor log × schedule × invoices → off-hire / move / keep / dispute
                                                                    │
             Claude (src/lib/llm.ts): Sonnet 5.5 reads contracts/invoices/schedules, drafts emails
                                      Haiku 5.5 reads hour-meter photos
                                                                    │
      Dashboard (React, Supabase Realtime) · /api/mcp (MCP server for Amber) · durable agent_runs (+ cron resume)
```

**Why the maths is not an LLM:** the rupee figures come from arithmetic over cited evidence. A model never produces a number. Claude does the document understanding (turning PDFs and photos into structured, cited fields) and the drafting. The decision is reproducible and auditable.

### Decision rules (`src/lib/engine.ts`)
- **Status:** working if the tag reported `st=1` within 3 min (sample machines: simulated log). Otherwise idle since the last working packet. **Red** when idle rent > re-hire cost (mobilisation + demobilisation, clause 7.1), or when an invoice line is overbilled.
- **Off-hire:** idle ≥ 2 days, and not needed within the break-even window. Savings = rent for hire periods starting after the notice period ends (clause 6.1, and part periods are charged in full per clause 4.2), up to the next scheduled need, minus re-hire cost. Evaluated at the schedule's P10 and P90 to give a range.
- **Move instead of renting:** an unfilled schedule activity needs type T in zone Z, and a same-type machine is idle in another zone.
- **Keep:** needed again inside the break-even window.
- **Dispute:** days billed after the GPS exit or off-hire; hours over the contract cap beyond what the sensor logged; or an invoice meter reading above a later hour-meter photo.

## Run locally

```bash
npm install
npm run dev          # http://localhost:3000 — in-memory store with the sample site, PIN 0000
```
Optional: `cp .env.example .env.local` and add `ANTHROPIC_API_KEY` to turn on document, photo and email AI. Without it, those items go to human review and the UI says so.

Test the hardware path without hardware (packets are labelled DEV-SIM):
```bash
node scripts/fake-gateway.mjs http://localhost:3000 dev-gateway-token   # keys: w working · i idle · b button
```

## Deploy (free, always-on, no laptop needed)

1. **Supabase** (free): create a project → SQL Editor → run `supabase/schema.sql`. Copy the URL, the anon key and the service-role key.
2. **Anthropic**: create an API key at console.anthropic.com. API usage is billed separately from a Claude Pro plan; a few dollars of credit covers this MVP.
3. **Vercel** (free Hobby): import this repo and set the env vars from `.env.example` (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `ANTHROPIC_API_KEY`, `ADMIN_PIN`, `GATEWAY_TOKENS`, optionally `RESEND_API_KEY`/`EMAIL_FROM`/`DEMO_INBOX`, `CRON_SECRET`). Deploy.
4. The first request seeds the sample site into Supabase. Point the gateway firmware at `https://<your-app>.vercel.app/api/ingest`.

The `/api/cron` job (daily on Hobby) resumes agent runs left pending or failed. You can also run it from `/admin`.

## Hardware contract

`POST /api/ingest`, header `Authorization: Bearer <token>`. The body is one packet or an array (the gateway buffers packets while Wi-Fi is down):
```json
{"id":"SL07","st":1,"wsec":15840,"lat":19.0670,"lon":72.8665,"fix":1,"btn":0,"seq":213,"bat":87,"rssi":-71}
```
- `wsec` = cumulative working seconds **today** (reset at IST midnight). The backend keeps the max per day.
- Deduplicated on `(id, seq)`. A resent button packet produces exactly one email draft. The response `{"ack":true,"seq":213}` is what the gateway relays back to the tag over LoRa, which turns its LED solid.
- `fix:0` → position ignored, last fix kept. Leaving the site polygon logs a `left_site` event, which is the off-hire proof. `/admin` can re-centre the geofence on a real GPS fix.

## MCP server (for Amber or any MCP client)

Endpoint: `https://<your-app>/api/mcp` (Streamable HTTP, stateless, JSON responses, protocol `2025-06-18`).

| Tool | Use |
|---|---|
| `get_actions` | Off-hire / move / dispute / review queue with ₹ ranges |
| `get_machine` | Evidence for one machine (status, hours, clauses, schedule, decision) |
| `audit_invoice` | Line-by-line discrepancies + dispute draft (not sent) |
| `find_idle_equipment` | "Don't raise that PO, move SL-04" check |

Every result is `{ data, confidence, needs_review, citations[], generated_at, site_time }`.
Claude Desktop config: `{"mcpServers":{"trana":{"command":"npx","args":["mcp-remote","https://<your-app>/api/mcp"]}}}`

## Models, cost and response time

| Job | Model | Rough cost per run* |
|---|---|---|
| Contract / invoice / schedule extraction | `claude-sonnet-5-5` (medium effort, structured JSON output, server-side refusal fallback) | ≈ $0.01–0.03 per document |
| Off-hire / dispute email draft | `claude-sonnet-5-5` (low effort) | ≈ $0.005–0.01 |
| Hour-meter photo reading | `claude-haiku-5-5` (vision) | < $0.001 |
| Decision engine, MCP tools, audits | none (deterministic) | $0, typically < 100 ms |

\*Estimates from list prices (Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50 per M tokens) and typical prompt sizes. No API key was available while this was built, so latency has not been measured yet. Every call's real tokens, cost and latency are logged in the `llm_calls` table and shown under **Under the hood** on the dashboard. Copy the measured numbers here before submitting.

## Demo flow (matches the 4-minute script)
1. `/admin` → Rebuild sample site (re-anchors dates to today). Live tags show "No tag data" until the hardware talks.
2. Motor on → SL-07 turns green. Motor off → amber, and the leak counter starts ticking.
3. `/admin` → time shift +6 days → "Off-hire SL-07 today" appears in triage with clause + schedule citations.
4. Press the physical button → the email log shows the draft with seq, gateway ACK and the usage CSV. Approve, and the node turns grey.
5. Audit panel → INV-881 "billed 5 days after GPS exit, ₹9,500" → Generate dispute. INV-902 → 28 h over cap.
6. Amber MCP console → Run Amber scenario.
7. Say on stage that location is replayed indoors and that the sample site is simulated.

## Project layout
```
src/lib/engine.ts     decision engine, audits, graph + notes
src/lib/llm.ts        Claude calls (extraction, vision, drafting) + cost logging
src/lib/actions.ts    ingest, drafts, approvals, durable agent runs
src/lib/mcp.ts        MCP server (JSON-RPC over HTTP)
src/lib/seed.ts       synthetic sample site (clearly labelled)
src/lib/store.ts      Supabase store + in-memory fallback
src/app/api/*         HTTP routes
src/components/trana  dashboard UI (Machine3D.tsx = three.js view)
supabase/schema.sql   database + RLS + realtime
.plans/               product spec from the interview
```

## 3D model credit

The scissor lift in the hero can use **"Scissor Lift" by one80solar** (https://sketchfab.com/3d-models/scissor-lift-44b32d34ea2945ddb4d98e7143aca15a), licensed CC BY 4.0. To enable it, place the glTF export in `public/models/scissor-lift/` and set `LIFT_MODEL` in `src/components/trana/Machine3D.tsx`. Without it, a built-in model is used. The model's own raise/lower animation plays only while the tag reports "working".

## Companion app (foreman / PM phone)

The companion is a **native Android app** (`ai.trana.companion`), built with Capacitor from the same React screens as the web version. On the phone it uses native Android speech recognition, native text-to-speech, the Google ML Kit QR scanner and native notifications. It talks to the Trana server over native HTTP. (The same screens also run in a browser at `/app` as a fallback.)

**Build and install** (needs JDK 21 and the Android SDK 36; see `capacitor.config.ts`, `mobile/` and `android/`):

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
npm run mobile:build      # Vite bundle → cap sync → android/app/build/outputs/apk/debug/app-debug.apk
npm run mobile:install    # adb reverse :3000, install, launch (phone on USB debugging)
```

The app reaches the server at `http://localhost:3000` through `adb reverse` during development. For site use, set the server address in the app's **Settings → Trana server** (for example your Vercel URL), or build with `VITE_TRANA_SERVER=https://… npm run mobile:build`. The debug APK is for testing; a Play Store or MDM release needs a signed release build.

How the code is split: `src/components/companion/platform.ts` (web) and `mobile/src/platform.native.ts` (Android) export the same API; `mobile/vite.config.ts` swaps one for the other. Everything else is shared.

- **Always listening while open.** No wake word and no hold-to-talk. Ask in Hindi, Hinglish or English: “SL-07 ka kya status hai?”, “Is hafte sabse zyada paisa kahan ja raha hai?”.
- **Live transcript and translation.** What you say appears as you speak, with an English (or Hindi) translation underneath (Claude Haiku, `ANTHROPIC_API_KEY` needed for translation).
- **Pick a machine three ways:** scan the QR sticker on the tag (stickers are on `/admin`), say its name, or tap a flagged machine in your zone.
- **Act by voice:** after a recommendation, say “haan, kar do” or tap **Confirm**. The site PIN must be saved in Settings. The off-hire email is sent with the usage log attached; the approval is recorded as FM-01 / PM-01.
- **Alerts:** turn on in Settings. A notification such as “SL-07 has been idle 6 days. Off-hire?” opens the voice screen for that machine.
- **Roles:** Foreman (zone-scoped machine card) and Project manager (site totals and ranked list).
- **Limits:** speech recognition needs internet (Android's recogniser may also play its start tone each time listening restarts). Offline, the last data stays on the phone and the tap cards still open; the tags keep logging over LoRa. Text-to-speech uses the phone's Indian-English voice. Alerts fire while the app is open or in the background; closed-app push needs Web Push keys (not set up yet).

How it understands you: fixed rules first (machine IDs in Latin or Devanagari, “haan / nahi”, money questions), then Claude Haiku as a fallback. Every number in a reply comes from the same engine as the dashboard.

## Code map (Graphify)

`graphify-out/` holds a knowledge graph of this codebase built with [Graphify](https://github.com/Graphify-Labs/graphify) (local tree-sitter parsing, no LLM). Open `graphify-out/graph.html`, read `GRAPH_REPORT.md`, or query it:

```bash
uv tool install graphifyy
graphify update .                       # rebuild after code changes (no API cost)
graphify explain "compute"              # a node and its connections
graphify path "Companion" "compute"     # how two parts connect
```

## 3D models

The fleet view uses two studio-lit `.glb` models in `public/models/`, compressed with gltf-transform (meshopt + WebP):

- `generator.glb`: "Generator LP" by YoeriBervoets, CC BY 4.0. Included.
- `scissor-lift.glb`: "scissor lift" by NoXiou5, Sketchfab Standard licence. **Not included**, because that licence does not allow the file to be redistributed in a public repository. Download it from Sketchfab, then run `npx @gltf-transform/cli optimize in.glb public/models/scissor-lift.glb --compress meshopt --texture-compress webp`. Without it, the 3D view shows a short notice for scissor lifts and the rest of the app works.
