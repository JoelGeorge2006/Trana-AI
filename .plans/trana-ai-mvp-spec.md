# Trana AI — MVP Spec

> Kaya AI Grand Challenge · Track 02 (Contextual Intelligence). Round 1 deadline: **6 Dec 2026, 23:45 IST**.
> Formerly "HireSense" / "OffHire". Tagline: *The sensor gives the evidence, the agent makes the decision, the button makes it happen.*

## 1. Problem & promise
Construction sites keep paying for rented machines (scissor/boom lifts, DG sets, compressors, lighting towers) that aren't being used. Deciding when to off-hire is a small check made from memory. Trana AI joins **what the site shows** (vibration hours, GPS zone/exit, hour-meter photos, foreman button) with **what the systems know** (rental contract, project schedule, vendor invoices) and turns it into an action: **off-hire, move, keep, or dispute**, with evidence.

## 2. Hard constraints (from the challenge rules)
| Rule | How Trana AI meets it |
|---|---|
| Structured output | Every agent answer is JSON (`Decision`, `Audit`, `MachineEvidence` schemas). |
| Callable by another agent | Real MCP server at `/api/mcp` (Streamable HTTP). |
| Sources for every answer | Every number carries `citations[]`: `{kind: contract\|schedule\|packet\|photo\|invoice, doc_id, locator (clause/page/row/timestamp), quote}`. |
| Confidence + human handoff | Each answer has `confidence ∈ [0,1]`. **< 0.80 → `needs_review`**, never auto-acted. |
| Never make things up | Vendors are neutral placeholders (`Sample Rental Co. A/B`) with a **SYNTHETIC SAMPLE** badge until real docs are uploaded. Agent flags unmatched items instead of guessing. Seeded fields are labelled `source: seed`, distinct from `source: claude-…`. |
| Honest ranges | Shown as ranges: projected savings, next-needed date (P10–P90), hour-meter reading (± h), idle-burn forecast. |
| Easy to run | README with one-command local run, `.env.example`, Supabase migration, deploy steps. |
| Name models, cost, latency | Each LLM call logs model, input/output tokens, ₹/$ cost, ms; README summarises. |
| No tracking real people | Equipment only. Foreman = `FM-01`, gateway = `GW-01`. No personal location data. |
| Long-running memory, recovery | All agent runs/steps/tool calls persisted (`agent_runs`); pending runs resumed by a cron route after restart. |
| Linking records | Machine ↔ contract ↔ zone ↔ schedule activity ↔ invoice line, matched across sources; unmatched lines flagged. |

## 3. Stack & hosting
- **Next.js 15 (App Router, TypeScript) + Tailwind + shadcn/ui** on **Vercel** (free, permanent HTTPS, no dependency on the user's Mac).
- **Supabase** (Postgres + Realtime + Storage), free tier.
- **Local fallback:** if Supabase env vars are absent, an in-memory store with the same interface runs the app locally (dev only; not persistent).
- **LLM:** Anthropic API, tiered. `claude-sonnet-5-5` for contract/schedule/invoice extraction and decision rationale; `claude-haiku-5-5` for hour-meter photo reads and Amber summaries. Results cached by document hash. **Real calls always.** On failure, show the last persisted result with a **stale** badge and timestamp; new uploads go to `needs_review`. Never fabricated.
- Graph: `react-force-graph-2d`.
- Email: draft by agent, **human approves**. Send via Resend if `RESEND_API_KEY` is set; otherwise mark "approved, ready to send" and offer `.eml` download.
- Theme: **light, matching the logo** (white, black, saffron `#F7C11E` as brand/savings accent). Status colours are reserved: green working, amber idle and costing, red past break-even or overbilled, grey off-hired.

## 4. Data sources & honesty
- **Live tags** (SL-07 scissor lift, DG-02 generator) come **only** from real ESP32 packets via `/api/ingest`. Badge: `LIVE TAG`.
- **Simulated sample site**: about 20 extra machines from a seeded dataset, badged `SIMULATED SITE`, with a toggle to hide them. Burn/savings totals are split into **live** and **simulated**.
- **Contracts / schedule / invoices**: sample documents (watermarked SYNTHETIC SAMPLE) ship in `/samples`. Users can upload real ones (PDF/CSV/XLSX/TXT). Claude extracts fields with citations.

## 5. Hardware interface (matches the hardware plan)
`POST /api/ingest` · header `Authorization: Bearer <gateway token>` (from the `GATEWAY_TOKENS` env var, constant-time compare) · body is one packet or an array:
```json
{"id":"SL07","st":1,"wsec":15840,"lat":19.0760,"lon":72.8777,"fix":1,"btn":0,"seq":213,"bat":87,"rssi":-71,"gw":"GW-01"}
```
- Dedupe on `(tag_id, seq)`. `btn:1` creates exactly one off-hire draft per seq. Response `{ack:true, seq}`, which the gateway relays to the tag over LoRa.
- The backend derives zone (point-in-polygon) and a `left_site` event when the GPS fix exits the site polygon. That event is off-hire proof.
- `fix:0` → position ignored, last valid fix kept. Replay mode: `POST /api/ingest` with recorded tracks (labelled "replayed GPS").

## 6. Decision engine (deterministic math, LLM writes the explanation)
Per machine, at site-now (`real now + site.time_offset`):
- `idle_since` = last time `st=1`. `idle_days`, `idle_burn = idle_days × day_rate`.
- `next_cycle_start` from contract billing cycle; `notice_deadline = next_cycle_start − notice_period`.
- `next_needed` = earliest schedule activity in any zone requiring this equipment type, as a P10–P90 range (activity start ± its float/slip allowance).
- **Re-hire cost** = mobilisation + demobilisation + minimum-hire penalty (contract clauses).
- **Status:** working (green) if `st=1` within the last 10 min; idle (amber) otherwise; **red** if `idle_burn > re-hire cost` OR an overbilled invoice line; grey if off-hired.
- **Off-hire:** idle ≥ 2 days, the gap until next needed costs more than re-hire, and the notice deadline is within 3 days. Savings range covers schedule slip.
- **Move:** a schedule activity needs type T in zone Z, nothing in Z is available, and a same-type machine is idle elsewhere → "Don't rent, move X".
- **Keep:** needed within the break-even window.
- **Dispute:** invoice days billed after `left_site`/off-hire, or billed hours > max(sensor hours, photo reading) + tolerance.
- Hour cap: sensor hours vs contract cap → extra-hour charges checked.

## 7. UI (single dashboard, `/`)
Priority if time runs short: **Graph + Drawer + Triage** first.
1. **Telemetry bar:** daily fleet burn (₹/day), live idle leak counter (ticks every second), verified savings (₹, verified only after approval or dispute acceptance). Live/sim split. Time-shift banner when the offset ≠ 0.
2. **Triage strip:** cards for `off-hire today`, `move`, `dispute`, `needs review`, sorted by ₹ at stake × urgency. Each card shows the ₹ range, confidence and an action button.
3. **Fleet by zone + 3D machine view** (revised 5 Dec): the force graph was replaced. Machines appear as status tiles grouped by zone, and a three.js model of the live-tagged machine shows its state. Record links are shown as an evidence chain in the drawer.
4. **Evidence drawer:** evidence chain (machine → contract → zone → schedule activity → invoice), recommendation with citations, daily working-hour chart (sensor), highlighted contract clauses, cost if kept, decision JSON.
5. **Audit panel:** per invoice line, side by side: photo reading (± range, conf.), sensor hours, GPS exit timestamp, invoice billed. One-click **Generate dispute** (Claude drafts, human approves).
6. **Off-hire & email log:** entries from button presses and agent recommendations. Shows trigger (`button seq 214 · GW-01 ACK ✓`), attached usage CSV, draft → approved → sent.
7. **Amber MCP console:** live log of MCP calls (tool, args, JSON response, confidence, citations, latency). "Run Amber scenario" runs a real MCP client against `/api/mcp`.
- Extra routes: `/capture` (mobile hour-meter photo with camera), `/docs` (upload contracts/schedule/invoices), `/admin` (PIN: time-offset, gateway tokens, sim toggle).
- **Auth:** public read-only. Approve, send, dispute, time-shift and upload require `ADMIN_PIN`.
- **Realtime:** Supabase Realtime subscriptions, with a 3 s polling fallback.

## 8. MCP tools (`/api/mcp`)
All return `{data, confidence, citations[], needs_review, generated_at, model?}`.
- `get_actions({site_id?, types?})`: off-hire, move, keep, dispute queue with ₹ ranges.
- `get_machine({machine_id})`: status, hours, zone, clauses, schedule links, invoices.
- `audit_invoice({invoice_id})`: line-level discrepancies + dispute draft.
- `find_idle_equipment({type, zone?})`: answers "don't raise a PO, move X".
Every call is logged to `mcp_calls` and shown in the console.

## 9. Data model (Supabase)
`sites, zones, vendors, machines, contracts, contract_fields, schedule_activities, packets, usage_daily, events (left_site, button, state_change), invoices, invoice_lines, meter_photos, decisions, emails, agent_runs, llm_calls, mcp_calls, gateways`.

## 10. Memory & recovery
`agent_runs(status: pending|running|done|failed, steps[], attempt)`. The `/api/cron/agent` Vercel cron re-runs pending/failed runs (max 3 attempts) and recomputes decisions. Everything is persisted, so a restart loses nothing.

## 11. Out of scope for the MVP
Multi-site, multi-tenant auth, real vendor integrations, Obsidian export (style inspiration only), WhatsApp.

## 12. Open items for the user
- Anthropic API key from console.anthropic.com (Claude Pro does **not** include API credits; about $5 prepaid is enough).
- Supabase project, Vercel account, optional Resend key. User will create these when prompted.
- Real (redacted) rental agreement / invoice, if obtainable, to replace the samples.


## 13. Visual design (revised 5 Dec)
Primary reference: Railmind command-hub layout (3D hero object with glass stat chips, right copilot column, bottom cards). Secondary: Salesforce invoices (dark pill nav with bright active pill, dark list/detail panel, bright primary button). Light glass surfaces, Plus Jakarta Sans, logo saffron for primary actions only, orange for idle. Motion follows Emil Kowalski's rules: state-indication only, ease-out tokens, reduced-motion fallbacks. Copy follows clear technical English.