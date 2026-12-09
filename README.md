<p align="center"><img src="public/logo.png" alt="Trana AI" width="96"></p>

<h1 align="center">Trana AI</h1>

<p align="center"><b>Amber knows the contract. Now it can hear the site.</b><br>A foreman's voice note in Hindi in. A cited off-hire, move or dispute decision out, or "needs a person".</p>

<p align="center">
  <a href="https://github.com/JoelGeorge2006/Trana-AI/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/JoelGeorge2006/Trana-AI/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Kaya AI Grand Challenge, Track 02" src="https://img.shields.io/badge/Kaya_AI_Grand_Challenge-Track_02-f7c11e?labelColor=141414">
  <img alt="MCP 2025-06-18" src="https://img.shields.io/badge/MCP-2025--06--18-141414">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white">
  <img alt="Gemini" src="https://img.shields.io/badge/Gemini-3.8_Flash_%7C_3.5_Flash--Lite-8E75B2?logo=googlegemini&logoColor=white">
  <img alt="On-device Hindi ASR" src="https://img.shields.io/badge/On--device_ASR-IndicConformer-e67e22">
  <img alt="LoRa" src="https://img.shields.io/badge/LoRa-offline_link-E7352C">
</p>

<p align="center">
  <a href="https://trana-ai-beige.vercel.app/login">Website</a> •
  <a href="https://trana-ai-beige.vercel.app/app">Foreman app</a> •
  <a href="https://www.youtube.com/watch?v=85c-nLI1NVI">Demo video</a> •
  <a href="public/trana-pitch-deck.pdf">Pitch deck</a> •
  <a href="#connect-it-to-claude-or-any-mcp-client">MCP server</a> •
  <a href="docs/how-the-ai-works.md">How the AI works</a> •
  <a href="docs/architecture.md">Architecture</a>
</p>

<p align="center"><img alt="Trana AI: Amber knows the contract. Now it can hear the site." src="docs/assets/banner.jpg" width="100%"></p>

Trana AI stops Indian construction sites from paying rent on machines nobody is using. A foreman says *"SL-07 ka kaam khatam"* to his phone, in Hindi, even with no signal. Trana AI matches what he said to the signed hire agreement, works out the notice deadline and the rupees at stake, and tells the project manager what to off-hire, move, keep or dispute. Every claim cites the clause it came from. When it is not sure, it says so and hands the call to a person.

It is built as an **MCP agent for [Kaya](https://www.usekaya.ai)'s Amber**: Amber calls Trana AI over the Model Context Protocol and gets structured JSON back. The website and the foreman's phone app produce the evidence those answers are built on. Built for the Kaya AI Grand Challenge (Track 02, Contextual Intelligence, Student division).

## Why it exists

Rental equipment is billed by the period. A scissor lift that finishes its work on day 20 of a 28-day period, with 2 days' notice in the contract, has to be called off now or the site pays for another full month. The foreman knows it is idle. The contract knows the deadline. They never meet.

<p align="center"><img alt="The foreman says SL-07 is idle; nobody checks clause 6.1; a new 28-day period costs ₹28,000. With Trana AI the notice is drafted in time." src="docs/assets/problem.jpg" width="100%"></p>

## What it does

- **Hears the site.** "Hey Trana" wakes the foreman app. Hindi speech is turned into text **on the phone, offline** (AI4Bharat IndicConformer); 8 more Indian languages work through the phone's own recogniser. With no mobile network, the report goes by **LoRa radio** to the site office.
- **Reads the paperwork.** Contracts, invoices, schedules and scanned paper forms become numbered clauses and structured data. Every quote is checked word for word against the source.
- **Decides with rules.** Notice deadlines, hire periods, idle cost and invoice over-billing come from fixed, reproducible rules, never from a model.
- **Acts with a person.** Off-hire notices, invoice disputes and vendor complaints are drafted for one-click approval. Nothing is sent on its own.

<p align="center"><img alt="Live fleet: 3D scissor lift and generator with contract, hour-meter and foreman hotspots, then the relationship graph" src="docs/assets/app-overview.gif" width="100%"></p>

<table>
  <tr>
    <td width="50%"><img alt="Foreman voice notes in Hindi with audio, transcript and English translation, filtered to Zone B" src="docs/assets/app-voice.gif"></td>
    <td width="50%"><img alt="Kaya MCP console: foreman input, extracted data points, matched clauses and the recommendation, for three machines" src="docs/assets/app-amber.gif"></td>
  </tr>
  <tr>
    <td align="center"><sub>Every voice note: audio, Hindi transcript, English, confidence</sub></td>
    <td align="center"><sub>What Amber sees: words → data points → clause → decision</sub></td>
  </tr>
</table>

## How it decides

The AI listens and reads. Rules do the money. A person approves.

<p align="center"><img alt="Hear, understand, cite, decide, approve" src="docs/assets/decides.jpg" width="100%"></p>

1. **Hear**: wake phrase and Hindi speech-to-text on the phone (Silero VAD + IndicConformer, int8, sherpa-onnx). LoRa carries text when there is no signal
2. **Understand**: `gemini-3.5-flash-lite` turns the report into strict JSON: one update per machine, with idle days, damage, meter readings. Machine IDs not on the site are thrown out
3. **Cite**: each update is compared with the signed clauses. A quote that is not found word for word in the contract caps confidence at 0.60
4. **Decide**: `src/lib/engine.ts` computes deadlines, hire periods and ₹ savings. No model touches a rupee figure
5. **Approve**: confidence is the **weakest** piece of evidence (contract, sensor, schedule). Below **0.80** the answer is `needs_review` and a person decides

The full pipeline, the extraction schemas and the confidence formula are in **[docs/how-the-ai-works.md](docs/how-the-ai-works.md)**.

## Models, cost and speed

Measured against the live Gemini API with [`scripts/measure-ai.ts`](scripts/measure-ai.ts) (raw calls: [docs/ai-cost-latency.json](docs/ai-cost-latency.json)).

| Task | Model | Median / p90 | Cost per call |
|---|---|---|---|
| Hindi speech-to-text | AI4Bharat IndicConformer, **on the phone** | offline | $0 |
| Foreman report → clauses → recommendation | `gemini-3.5-flash-lite` | 5.6 s / 10.3 s | $0.0044 |
| Voice clip transcription (server path) | `gemini-3.5-flash-lite` | 4.7 s / 5.7 s | $0.0004 |
| Contract term extraction | `gemini-3.8-flash`, falls back to Flash-Lite | 4.0 s / 10.9 s | $0.0015 |
| Rupee rules, whole site | none (`engine.ts`) | 3 ms | $0 |

<p align="center"><img alt="Receipt for one foreman report: $0.0044, 5.6 s median" src="docs/assets/cost-receipt.jpg" width="380"></p>

One spoken report costs about **$0.0044**: roughly **$5 a month** for a site with 4 foremen sending 10 reports a day. The samples are small (13 successful report calls) because Gemini returned `503 high demand` on many calls on the measurement day; the details, and how to add samples, are in [docs/how-the-ai-works.md](docs/how-the-ai-works.md#f-cost-and-speed-measured). The `explain` tool returns the models, recent latency and cost behind any single decision.

## Connect it to Claude or any MCP client

The hosted server speaks MCP (Streamable HTTP, JSON-RPC 2.0, protocol `2025-06-18`):

```sh
claude mcp add --transport http trana https://trana-ai-beige.vercel.app/api/mcp
```

Then ask: *"We need a scissor lift in Zone C. Should we rent one?"*

| Tool | Amber asks | Trana AI answers with | Writes? |
|---|---|---|---|
| `get_foreman_recommendations` | What have foremen reported, and what does the contract say? | words → data points → matched clauses → recommendation | No |
| `get_actions` | What should I do today? | off-hire / move / dispute / review queue with ₹ savings ranges | No |
| `find_idle_equipment` | Should I raise a PO for a new machine? | "Don't rent. Move SL-04 …", or "renting is justified" | No |
| `audit_invoice` | Can I pay INV-881? | line-by-line findings and a dispute draft (not sent) | No |
| `get_machine` | Tell me everything about SL-07 | status, idle time, notice deadline, cited contract terms | No |
| `search_clauses` | What does the contract say about notice? | document, clause, page, verbatim text | No |
| `explain` | Why should I return SL-07? | confidence breakdown, verified quotes, foreman inputs, rupee arithmetic, models with latency and cost | No |
| `approve_action` | PM-01 approves this. | records a person's approval or dismissal | **Yes, the only one** |

Every tool returns the same envelope: `data`, `confidence`, `needs_review`, `citations`. Read tools are open so any client can try them. `approve_action` needs the server's write token (`Authorization: Bearer <MCP_WRITE_TOKEN>`) and a role id such as `PM-01`, never a person's name; it never sends an email. Every call, including each approval, is kept in the `mcp_calls` audit log. Full reference: [docs/mcp-and-api.md](docs/mcp-and-api.md).

## Try it

Open **[trana-ai-beige.vercel.app](https://trana-ai-beige.vercel.app/login)**. The demo site-office account is filled in; press **Sign in**. The foreman app is at [/app](https://trana-ai-beige.vercel.app/app) (`foreman.b@trana.site` / `trana-foreman`).

### Run it locally

You need Node.js 20.9+ and a [Gemini API key](https://aistudio.google.com/apikey):

```sh
git clone https://github.com/JoelGeorge2006/Trana-AI && cd Trana-AI
npm install
cp .env.example .env.local   # set GEMINI_API_KEY
npm run dev                  # http://localhost:3000
```

No database is needed for a first run. Docker Compose, Supabase, the Android APK and every environment variable are in [docs/setup.md](docs/setup.md).

## Development

```sh
npm test         # 19 tests: decision rules and MCP server, no API key or database needed
npm run typecheck
npm run lint
```

CI runs all three plus a production build on every push and pull request. The tests prove, among other things, that the rupee rules are deterministic, that confidence is the weakest piece of evidence, that a missing contract term sends a decision to a person, and that `approve_action` refuses without a token or with a name in place of a role id. Details: [docs/testing.md](docs/testing.md).

## How Trana AI meets the challenge rules

| Rule | How |
|---|---|
| Structured output | Every MCP answer is JSON with `data`, `confidence`, `needs_review` and `citations` |
| Callable by another agent | MCP server at `/api/mcp` with eight tools; only `approve_action` writes, behind a token and a role id. A scripted Amber client (`/api/amber`) and the test suite prove it end to end |
| Shows its sources | Each recommendation quotes the signed clause (document, clause number, page) and links the foreman's words, form or photo |
| Confidence and handoff | Every item has a 0–1 score. Below 0.80, `needs_review` is true and a person decides |
| Never makes things up | Rupee figures come from fixed rules. Sample vendors and the sample site are labelled "sample". Live data comes only from signed-in foremen, by app or LoRa |
| Easy to run | `npm install`, set `GEMINI_API_KEY`, `npm run dev` |
| Names the AI models | `gemini-3.8-flash` and `gemini-3.5-flash-lite` on the server, AI4Bharat IndicConformer on the phone. Admin shows the cost and time of each call |

## Privacy

- **Machines, not people.** Trana AI tracks equipment. Foremen appear only as the person who filed a report; no location tracking of workers.
- **Sample data is labelled.** Vendors are placeholders on the reserved `.example` domain, and sample records are flagged `is_sample` / `simulated` in every MCP answer.
- **Demo voices are synthetic.** The 10 sample voice notes are generated speech and are labelled "Demo audio" in the app.
- **Hindi speech stays on the phone** when the on-device model is used; only the text is sent.
- Passwords are scrypt-hashed, sessions are signed, and photos and audio are served only to signed-in users. Details: [docs/security.md](docs/security.md).

## Docs

- [How the AI works](docs/how-the-ai-works.md): MCP, extraction schemas, guardrails, confidence formula, where ML is and is not used
- [Architecture](docs/architecture.md): what each part does, system diagram, stack, AI models, components
- [MCP server and HTTP API](docs/mcp-and-api.md): every tool and route
- [Setup and deployment](docs/setup.md): local, Docker, Vercel + Supabase, Android APK, environment variables
- [LoRa link](docs/lora-protocol.md) and [LoRa hardware guide](docs/LORA.md): offline reporting from site
- [Security and privacy](docs/security.md)
- [Testing and repository map](docs/testing.md)
- [RUN.md](RUN.md): device setup and the demo script

## Team

**Team Southside Devs**, Vellore Institute of Technology, Vellore:

| Name |
|---|
| Joel George |
| Aaron Gladly Joseph |
| Sidharth P Nair |
| Rithu Reji |

Pitch deck: [trana-pitch-deck.pdf](public/trana-pitch-deck.pdf) · Demo video: [YouTube](https://www.youtube.com/watch?v=85c-nLI1NVI)

## License

No license file has been added yet. Until one is added, all rights are reserved by the authors. Third-party assets keep their own licences: the generator 3D model is CC BY 4.0 (YoeriBervoets, Sketchfab); the scissor-lift model is used under the Sketchfab Standard licence and is not stored in this repository.

<p align="center"><sub><i>Trāṇa</i> (त्राण) is Sanskrit for protection. Here it protects the site's budget from idle rent.</sub></p>
