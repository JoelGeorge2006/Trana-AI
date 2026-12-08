<div align="center">

<img src="public/logo.png" alt="Trana AI" width="120"/>

# Trana AI

### An MCP agent for Kaya's Amber

**Voice-first rental equipment intelligence for Indian construction sites**

*The foreman speaks. The signed contract sets the rules. Trana AI tells the project manager what to off-hire, move, keep, hold or dispute, and cites the clause.*

![Next.js](https://img.shields.io/badge/Next.js-16.5-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19.3-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?logo=tailwindcss&logoColor=white)
![Gemini](https://img.shields.io/badge/Google_Gemini-3.8_Flash_%7C_3.5_Flash--Lite-8E75B2?logo=googlegemini&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP-111111)
![Supabase](https://img.shields.io/badge/Supabase-Postgres_%2B_Realtime-3FCF8E?logo=supabase&logoColor=white)
![Capacitor](https://img.shields.io/badge/Capacitor-8_Android-119EFF?logo=capacitor&logoColor=white)
![LoRa](https://img.shields.io/badge/LoRa-offline_link-E7352C)
![Docker](https://img.shields.io/badge/Docker_Compose-ready-2496ED?logo=docker&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-ready-000000?logo=vercel&logoColor=white)

**Kaya AI Grand Challenge · Track 02 · Contextual Intelligence · Student division**

**Team Southside Devs:** Joel George · Aaron Gladly Joseph · Sidharth P Nair<br/>
**College:** Vellore Institute of Technology, Vellore

**Demo video:** [Watch on YouTube](https://www.youtube.com/watch?v=85c-nLI1NVI)<br/>
**Pitch deck:** [trana-pitch-deck.pdf](public/trana-pitch-deck.pdf) · [on the live site](https://trana-ai-beige.vercel.app/trana-pitch-deck.pdf)

**Live:** [trana-ai-beige.vercel.app](https://trana-ai-beige.vercel.app/login) · Foreman web app: [/app](https://trana-ai-beige.vercel.app/app) · MCP: `https://trana-ai-beige.vercel.app/api/mcp`

</div>

---

## Contents

- ⭐ [How the AI works: MCP, extraction and confidence](#-how-the-ai-works-mcp-extraction-and-confidence)
1. [Quick start](#1-quick-start)
2. [Environment variables and API keys](#2-environment-variables-and-api-keys)
3. [What Trana AI does](#3-what-trana-ai-does)
4. [System architecture](#4-system-architecture)
5. [Technology stack](#5-technology-stack)
6. [AI models](#6-ai-models)
7. [External services](#7-external-services)
8. [Components in detail](#8-components-in-detail)
9. [LoRa link](#9-lora-link)
10. [LoRa line protocol](#10-lora-line-protocol)
11. [MCP server for Kaya Amber](#11-mcp-server-for-kaya-amber)
12. [HTTP API reference](#12-http-api-reference)
13. [Deployment](#13-deployment)
14. [Security and privacy](#14-security-and-privacy)
15. [Testing and verification](#15-testing-and-verification)
16. [Repository map](#16-repository-map)
17. [Challenge rules: how Trana AI meets them](#17-challenge-rules-how-trana-ai-meets-them)
18. [License](#18-license)

---

## ⭐ How the AI works: MCP, extraction and confidence

> **Read this first.** Trana AI is an **MCP agent for Kaya's Amber**. Language models read messy input: speech, scanned forms, photos and contracts. **Fixed rules** do the money arithmetic. **Every answer** carries a confidence score and the evidence it is based on. Anything below **0.80** goes to a person.

### A. End-to-end pipeline

```mermaid
flowchart LR
  subgraph Phone["Foreman phone (offline-capable)"]
    W["Wake phrase 'Hey Trana'<br/>Silero VAD v5"] --> ASR["AI4Bharat IndicConformer<br/>(Hindi CTC, int8, sherpa-onnx)"]
    QR["QR sticker<br/>(ML Kit)"]
    CAM["Form scan / photo"]
  end
  ASR -->|text, or audio| ING
  QR --> ING
  CAM --> ING
  LORA["LoRa base station<br/>(no internet)"] --> ING
  ING["POST api/foreman/ingest<br/>dedupe by client_id"] --> RANK["Clause ranking<br/>(mentioned machines first)"]
  RANK --> G1["gemini-3.5-flash-lite<br/>foreman_clause_compare<br/>JSON-schema output"]
  DOCS["Contracts / invoices / schedules"] --> G2["gemini-3.8-flash<br/>extract + split clauses"]
  G2 --> VER["Quote verification<br/>(verbatim match)"]
  VER --> DB[(Supabase)]
  G1 --> GUARD["Guardrails<br/>fleet-ID whitelist, dedupe"]
  GUARD --> DB
  DB --> ENG["engine.ts<br/>deterministic rules: ₹, dates, hire periods"]
  ENG --> CONF["Confidence = min(evidence)<br/>needs_review if < 0.80"]
  CONF --> MCP["POST api/mcp<br/>6 tools, JSON-RPC 2.0"]
  MCP <--> AMBER["Kaya Amber"]
  CONF --> UI["Dashboard · Mail drafts · spoken reply"]
```

### B. How the MCP server works

| | |
|---|---|
| Endpoint | `POST /api/mcp` ([`src/app/api/mcp/route.ts`](src/app/api/mcp/route.ts), [`src/lib/mcp.ts`](src/lib/mcp.ts)) |
| Transport | Streamable HTTP, **stateless**, JSON responses. JSON-RPC 2.0 with batch support. Notifications get `202`. |
| Protocol versions | `2025-06-18` (default), `2025-03-26`, `2025-11-25`. The server returns the version the client asks for if it supports it. |
| Methods | `initialize`, `ping`, `tools/list`, `tools/call` |
| Server instructions | Sent in the `initialize` reply. They tell Amber which tool to call when, and to **respect `needs_review=true`**. |
| Audit trail | Every `tools/call` is saved to `mcp_calls` with the caller (`x-mcp-caller`), arguments, response and time taken. It is shown live in the dashboard. |

**The six tools Amber can call**

| Tool | Amber asks | Trana AI answers with |
|---|---|---|
| `get_foreman_recommendations` | "What have foremen reported, and what does the contract say?" | voice or form input → extracted data points → matched clauses → recommendation |
| `get_actions` | "What should I do today?" | off-hire / move / dispute / review queue, each with a ₹ savings range |
| `find_idle_equipment` | "Should I raise a PO for a new scissor lift?" | "Don't rent. Move SL-04 …", or "renting is justified" |
| `audit_invoice` | "Can I pay INV-881?" | line-by-line findings, disputed total, dispute draft (not sent) |
| `get_machine` | "Tell me everything about SL-07" | status, idle time, notice deadline, contract terms with clause quotes, voice logs |
| `search_clauses` | "What does the contract say about notice?" | document, clause number, page, verbatim text |

**Every tool returns the same envelope**, as both `structuredContent` and a text copy:

```json
{
  "data": { "...": "tool-specific result" },
  "confidence": 0.94,
  "needs_review": false,
  "citations": [
    { "kind": "contract", "doc_id": "HA-SL07", "locator": "clause 6.1",
      "quote": "The Hirer shall give not less than 2 days' written notice of off-hire ..." }
  ],
  "generated_at": "2026-12-08T10:15:00.000Z",
  "site_time": "2026-12-08T15:45:00.000Z",
  "source_note": "Sample-site records are synthetic and flagged is_sample/simulated ..."
}
```

**Try it:**

```bash
curl -s https://trana-ai-beige.vercel.app/api/mcp \
  -H 'content-type: application/json' -H 'x-mcp-caller: my-test' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"find_idle_equipment","arguments":{"type":"scissor_lift","zone":"zone-c"}}}'
```

If a tool is unknown, the server returns JSON-RPC error `-32602`. If a tool fails at run time, it returns `isError: true` with the message, so Amber can recover. A failure is never presented as an empty success.

### C. AI model extraction

All Gemini calls go through one helper, `callJSON` ([`src/lib/llm.ts`](src/lib/llm.ts)). It sets **`responseMimeType: application/json` and a strict `responseJsonSchema`** (required fields, `enum`s, nullable numbers), so the model cannot return free text in place of data.

| Extractor | Model | Input | Structured output |
|---|---|---|---|
| `analyzeForemanWithClauses` | gemini-3.5-flash-lite (about 1 s; a person is waiting for the spoken reply) | audio, text, form fields, scanned form or photo, fleet list, up to 80 ranked clauses | transcript, language, `translation_en`, `extracted_points[]`, `compared_clauses[]` (verbatim), recommendation, `action` (enum of 7), `confidence`, **`machine_updates[]`** (one entry per machine mentioned), reply in the foreman's own language and script |
| `extractContract` | gemini-3.8-flash | contract PDF or text | 7 terms (`rate_per_cycle`, `cycle_days`, `min_hire_days`, `notice_days`, `mob_demob`, `hour_cap`, `extra_hour_rate`), each with value, unit, clause, **verbatim quote** and confidence |
| `splitClauses` | gemini-3.8-flash | any document | numbered clauses with heading, page and topic |
| `extractInvoice` / `extractSchedule` | gemini-3.8-flash | invoice or programme export | lines and activities, limited to real fleet IDs and zones |
| `readHourMeter` | gemini-3.5-flash-lite | meter photo | reading with a **low–high range** when digits are unclear, `legible` flag, confidence |
| `transcribeAudio` | gemini-3.5-flash-lite | voice clip | transcript, translation, log type, machine |

**Rules in the prompts**
- "Never infer a number that is not written."
- "Cite the exact clause verbatim. If no clause matches, leave `compared_clauses` empty and say so."
- "Never claim a repair, payment or off-hire is done."
- Scanned forms: read every field. Photos: describe only what is visible.

**Checks in code, after the model replies**
1. **Fleet-ID whitelist.** Any `machine_id` that is not on the site is set to `null`. Machine updates are de-duplicated by ID. The model cannot invent a machine.
2. **Quote verification.** For contracts, each extracted quote is checked word for word (whitespace-normalised) against the source text. If a value's quote is not found there, its confidence is **capped at 0.60**, which sends it to a person.
3. **Missing terms.** A missing key gets confidence 0.3 and value `null`. It is never filled with a guess.
4. **Clause ranking before the call.** Clauses for the machines the foreman mentioned (from QR scan, form fields or IDs in the speech) go first, so the model compares against the right contract.
5. **Speech misspellings.** The on-device Hindi model writes English words in Devanagari ("डीजी ज़ीरो टू" = DG-02). The prompt maps these to fleet IDs, and the whitelist then checks the result.
6. **Duplicate protection.** A report that arrives twice (internet and LoRa) has the same `client_id` and is saved once.

**Resilience.** Each call has a time limit: 20 s for Flash-Lite, 10–25 s for Flash. On a `503`/`429`/timeout from gemini-3.8-flash, the server switches to gemini-3.5-flash-lite **for 2 minutes**. Every call is logged to `llm_calls` with model, tokens, time taken and estimated cost, shown under **Admin → AI models, cost and speed**.

### D. How the confidence score is calculated

Confidence is a probability from 0 to 1 that the answer is right. **A decision is only as confident as its weakest piece of evidence**, so Trana AI takes the **minimum**, not an average:

```
contract_conf = min( confidence of rate_per_cycle, cycle_days, notice_days, mob_demob )   // a missing term counts as 0.30
sensor_conf   = 0.30 if no signal | latest foreman voice-log confidence | 0.92 simulated | 0.85 live tag
schedule_conf = 0.95 if the programme names the next need | 0.85 if no need was found

decision.confidence = min(contract_conf, sensor_conf, schedule_conf)
needs_review        = decision.confidence < 0.80        // CONFIDENCE_THRESHOLD, src/lib/engine.ts
```

| Source | How its confidence is set |
|---|---|
| Contract term | Gemini's probability, **capped at 0.60** if the quote is not in the document |
| Hour-meter photo | Gemini's probability. A photo below 0.80 creates a "confirm this reading" review item and is **not** used to dispute an invoice |
| Invoice finding | 0.95 for live sensor evidence, 0.90 for simulated. Photo findings are capped at 0.97. An invoice line that matches no machine gets **0.40** and is never matched by guessing |
| Invoice audit | minimum over its findings |
| MCP `get_actions` | minimum over the actionable items. Each item keeps its own `needs_review` |
| MCP `get_foreman_recommendations` | minimum over the returned recommendations |
| MCP `search_clauses` | 0.90 with matches, 0.50 with none (*"Do not assume a term that is not written"*) |

**What happens below 0.80:** the item is flagged `needs_review: true` in the MCP reply and in the UI. Amber is told in the server instructions to hand it to a person. Trana AI never sends an email on its own: every email waits as a draft for a person to approve it.

### E. Where ML is used and where it is not

| Layer | Technique |
|---|---|
| Wake word + speech detection | Silero VAD v5 (neural voice activity detection), on device |
| Hindi speech-to-text | AI4Bharat **IndicConformer**: Conformer encoder, CTC decoding, int8-quantised, run with sherpa-onnx **fully offline** on Android |
| Other 8 Indian languages | Android `SpeechRecognizer` / browser speech recognition |
| Understanding and matching to clauses | Gemini multimodal (audio, image, text) with schema-constrained JSON decoding |
| Clause retrieval for MCP `search_clauses` | Keyword scoring: exact word ×2, substring ×1, same machine +2. Simple, explainable and fast |
| Money, dates, hire periods, notice deadlines, invoice checks | **No ML.** Deterministic rules in [`src/lib/engine.ts`](src/lib/engine.ts), so every ₹ figure can be reproduced |
| Delivery over poor connectivity | LoRa radio with a 200-byte line protocol. The same Gemini pipeline runs when the report reaches the base station |

**Why this split:** language models are good at reading messy human input and bad at arithmetic. Trana AI uses them only where they are strong, checks their output against the source, and does every rupee calculation with code that can be tested.

---

## 1. Quick start

**Requirements:** Node.js 20.9 or later, npm, and a Google Gemini API key (free from [Google AI Studio](https://aistudio.google.com/apikey)).

```bash
git clone https://github.com/JoelGeorge2006/Trana-AI.git
cd Trana-AI
npm install
cp .env.example .env.local      # set GEMINI_API_KEY at minimum
npm run dev
```

| What | Where |
|---|---|
| Project manager website | <http://localhost:3000> |
| Foreman app (web version) | <http://localhost:3000/app> |
| MCP server (for Kaya Amber) | `POST http://localhost:3000/api/mcp` |
| Submission notes | <http://localhost:3000/about> |

**Or with Docker Compose** (Docker Engine 24+):

```bash
cp .env.example .env.local      # set GEMINI_API_KEY (and Supabase keys to keep data)
docker compose up --build       # http://localhost:3000
```

**Demo accounts** (sample site, created on the first request):

| Role | Email | Password | Used on |
|---|---|---|---|
| Project manager (admin) | `admin@trana.site` | `trana-admin` | Website |
| Foreman, Zone B | `foreman.b@trana.site` | `trana-foreman` | Phone app |
| Foreman, Zone A | `foreman.a@trana.site` | `trana-foreman` | Phone app |

> **No database is necessary for a first run.** Without Supabase keys the server uses an in-memory store. The data resets when the server restarts. Use Supabase for anything that must persist (see [Deployment](#13-deployment)).

**Android app** (foreman phone, USB debugging on):

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
npm run mobile:build      # voice models (first time, ~200 MB) → web bundle → Capacitor sync → debug APK
npm run mobile:install    # adb reverse tcp:3000, install, launch
```

The APK (about 165 MB: it contains the 137 MB IndicConformer model, for 64-bit ARM phones) is written to `android/app/build/outputs/apk/debug/app-debug.apk`. The models are downloaded once by [`scripts/fetch-voice-models.sh`](scripts/fetch-voice-models.sh), pinned and checked by SHA-256, and are not stored in Git. Step-by-step device setup and the demo script are in [`RUN.md`](RUN.md).

---

## 2. Environment variables and API keys

Set them in `.env.local` for local work, or in the Vercel project settings for production. Template: [`.env.example`](.env.example).

| Variable | Required | Description |
|---|:---:|---|
| `GEMINI_API_KEY` | **Yes** | Google Gemini key. `GOOGLE_API_KEY` also works. Without a key the server uses fixed rules only, and replies say "rules-only" |
| `SESSION_SECRET` | **Production** | Secret that signs the session tokens (32 or more random characters). `AUTH_SECRET` also works. In development a fixed dev secret is used |
| `SUPABASE_URL` | Production | Supabase project URL (server side) |
| `SUPABASE_SERVICE_ROLE_KEY` | Production | Supabase service-role (secret) key, server side only. **If it is empty, the server uses the in-memory store** |
| `NEXT_PUBLIC_SUPABASE_URL` | Optional | Supabase URL for browser Realtime |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Optional | Supabase publishable key for browser Realtime (or `NEXT_PUBLIC_SUPABASE_ANON_KEY`) |
| `GATEWAY_TOKENS` | With LoRa | Comma-separated `ID:secret` pairs, for example `GW-01:long-random-secret`. The LoRa bridge sends the secret as a Bearer token. Dev default: `GW-01:dev-gateway-token` |
| `CRON_SECRET` | Production | Protects `/api/cron` (Vercel Cron sends it automatically) |
| `KAYA_API_URL` | No | Kaya API base URL. Default `https://api.kaya.ai/v1` |
| `KAYA_API_KEY` | No | Kaya API key. If it is empty, the Kaya pipeline runs in placeholder mode and logs what it would send |
| `RESEND_API_KEY` | No | Send approved vendor emails through Resend. If it is empty, approved emails are marked "approved" and can be downloaded |
| `EMAIL_FROM` | With Resend | Verified sender, for example `Trana AI <offhire@your-domain.com>` |
| `DEMO_INBOX` | No | Send all outgoing mail to this address (sample vendors use `.example` addresses) |
| `ADMIN_PIN` | No | Fallback PIN for older headless callers. Signed-in admins do not need it |
| `PUBLIC_BASE_URL` | No | Public URL that the scripted Amber MCP client connects to. Default: the request origin |
| `SHOW_DEMO_ACCOUNTS` | No | `1` shows the demo logins on the sign-in page in production |

Android build variable: `VITE_TRANA_SERVER` sets the default server address in the APK (default `http://localhost:3000`). The foreman can also change it on the sign-in screen.

---

## 3. What Trana AI does

Trana AI is built as an **MCP agent for Kaya's Amber**. Amber, Kaya AI's procurement agent, connects to `/api/mcp` and calls Trana AI's six tools to get off-hire, move and dispute decisions with confidence scores and cited contract clauses. The website and phone app produce the evidence those tools return.

The **website is for the project manager**. The **phone app is for the foreman**. The project manager does not need the phone app.

| Situation | Trana AI behaviour |
|---|---|
| The foreman says **"Hey Trana"** | The app answers in the same language, in a calm voice: *"हाँ जी, बोलिए। आज साइट पर क्या अपडेट है?"* |
| The foreman gives the update, in one or more sentences | The app waits for a 2-second pause, then sends the whole update. Gemini extracts data points for **each machine** and compares them with the signed clauses |
| The update covers several machines or a zone | *"DG-02 aaj bhi band raha. Zone B ka kaam khatam. SL-07 teen din se idle."* becomes one record and one recommendation per machine. "Zone B finished" adds off-hire or move recommendations for the Zone B machines |
| Trana repeats the points back | *"समझ गया। DG-02 बंद, SL-07 तीन दिन से idle, ज़ोन B का काम पूरा। कोई फ़ोटो भेजनी है?"* |
| The foreman says "haan" | The app scans the QR sticker on the machine, then opens the camera for the hour meter or the damage. *"फ़ोटो और QR मिल गए। डेटा प्रोजेक्ट मैनेजर को भेज दिया।"* |
| The foreman taps **Scan form** | Gemini reads a paper log sheet, delivery challan or breakdown form into data points |
| A machine is broken or the wrong specification | The issue goes to the top of the project manager's queue. Off-hire and payment are put on hold. A vendor complaint is drafted with the photo and the contract's equipment line |
| There is no mobile network | A short text report goes over **LoRa** to the base station at the site office. Photos wait on the phone and upload when the internet returns |
| The project manager opens the website | Each recommendation shows the foreman's words, the extracted data points, the matched clause (quoted), the rupee impact and the confidence. One click drafts the off-hire notice or dispute |
| Kaya's Amber agent asks a question | It calls the MCP server and gets structured JSON with citations, confidence and `needs_review` |

**Languages:** Hindi, English, Marathi, Tamil, Telugu, Kannada, Malayalam, Bengali and Gujarati.

**Rupee figures come from fixed rules, not from a model.** Gemini reads, extracts, compares and drafts. The engine (`src/lib/engine.ts`) does the arithmetic.

---

## 4. System architecture

```mermaid
flowchart LR
    subgraph Phone["📱 Foreman app (Android APK / web)"]
        W["Wake phrase 'Hey Trana'<br/>Android SpeechRecognizer"] --> R["Spoken update<br/>(joined until silence)"]
        R --> F["Scan form · Take photo<br/>QR sticker (ML Kit)"]
        TTS["Calm reply<br/>Android TTS"]
    end

    subgraph Server["☁️ Next.js server (Vercel)"]
        ING["/api/foreman/ingest"]
        LORA["/api/lora"]
        G["Gemini 3.8 Flash<br/>data points ↔ signed clauses"]
        ENG["Decision engine<br/>(fixed rupee rules)"]
        MCP["POST api/mcp<br/>MCP Streamable HTTP"]
        CHAT["/api/chat<br/>Gemini agent + MCP tools"]
        DB[("Supabase Postgres<br/>JSONB tables + Realtime")]
        ING --> G --> DB
        LORA --> G
        DB --> ENG --> MCP
        CHAT --> MCP
    end

    subgraph PM["🖥️ Project manager website"]
        OV["Overview · Chat · Analytics<br/>Documents · Mail · Admin"]
    end

    subgraph Offline["📡 No-network path"]
        SND["LoRa sender<br/>(BLE serial)"]
        RCV["LoRa receiver<br/>(USB serial)"]
        BR["scripts/lora-bridge.mjs<br/>on the PM laptop"]
    end

    R -- "HTTPS" --> ING
    F -- "HTTPS (photo)" --> ING
    ING -- "reply in the foreman's language" --> TTS
    R -- "BLE" --> SND
    SND -- "LoRa radio" --> RCV
    RCV --> BR -- "HTTPS" --> LORA
    DB <--> OV
    AMBER["🤖 Kaya Amber agent"] -- "JSON-RPC" --> MCP
    ENG -. "Kaya API pipeline" .-> KAYA["Kaya API"]
```

### Report lifecycle (online path)

```mermaid
sequenceDiagram
    autonumber
    participant F as Foreman
    participant A as Phone app
    participant S as Trana server
    participant G as Gemini
    participant P as PM website
    F->>A: "Hey Trana"
    A->>F: "हाँ जी, बोलिए। आज साइट पर क्या अपडेट है?"
    F->>A: "DG-02 aaj bhi band raha. Zone B ka kaam khatam. SL-07 teen din se idle."
    A->>S: POST /api/foreman/ingest (text, lang, client_id)
    S->>G: transcript + fleet + signed clauses
    G-->>S: machine_updates[], cited clauses, reply in Hindi
    S->>S: one voice log + recommendation per machine, issues, complaint drafts
    S-->>P: Realtime: recommendations, action queue, mail drafts
    S-->>A: "समझ गया। DG-02 बंद, … कोई फ़ोटो भेजनी है?"
    F->>A: "Haan" (scans QR, takes photo)
    A->>S: POST /api/foreman/ingest (photo, qr_machine_id, related_client_id)
    S-->>A: saved
    A->>F: "फ़ोटो और QR मिल गए। डेटा प्रोजेक्ट मैनेजर को भेज दिया।"
```

---

## 5. Technology stack

| Layer | Technologies |
|---|---|
| **Website and API** (`src/app`) | Next.js 16.5 (App Router, Route Handlers, Cache Components, `proxy.ts` session guard, `after()` background work), React 19.3, TypeScript 5 |
| **UI** | Tailwind CSS 4.3, shadcn and Radix UI primitives, Lucide icons, Recharts, `react-force-graph-2d` relationship graph, Three.js with `@react-three/fiber` and `drei` (3D machine view), Plus Jakarta Sans |
| **AI** | Google GenAI SDK (`@google/genai` 3.7): JSON-schema output, function calling (chat agent), multimodal input (text, audio, images, PDF) |
| **Agent protocol** | Model Context Protocol (`@modelcontextprotocol/sdk` 1.32), stateless Streamable HTTP, protocol version `2025-06-18` |
| **Database** | Supabase Postgres (24 JSONB document tables, Row Level Security, Realtime publication) through `@supabase/supabase-js` 2.120. In-memory fallback for development |
| **Auth** | App-managed accounts: scrypt password hashes, HMAC-SHA256 signed session tokens in an `HttpOnly` cookie (website) or a Bearer header (phone) |
| **Foreman app** (`mobile/`, `android/`) | Capacitor 8 (Android), Vite 8 bundle of the shared React screens. Plugins: `@capacitor-community/speech-recognition`, `@capacitor-community/text-to-speech`, `@capacitor/camera`, `@capacitor-mlkit/barcode-scanning`, `@capacitor-community/bluetooth-le`. JDK 21, Android SDK 36 |
| **LoRa bridge** (`scripts/`) | Node.js script with no npm dependencies (`stty` + file streams) |
| **Validation** | Zod 4 and Gemini `responseJsonSchema` |
| **Hosting** | Vercel (Functions + daily Cron) and Supabase |

---

## 6. AI models

| Where | Task | Model |
|---|---|---|
| Server | Compare foreman data points with signed clauses, split multi-machine reports, write the reply in the foreman's language (`foreman_clause_compare`). A person is waiting for the spoken reply, so this uses the fast model (about 1 s) | **gemini-3.5-flash-lite** |
| Server | Read scanned paper forms and machine photos (same call, image input) | **gemini-3.5-flash-lite** |
| Server | Split uploaded documents into clauses, extract contract, invoice and schedule terms | **gemini-3.8-flash** |
| Server | Chat agent with MCP tools (`/chat`), vendor email drafts | **gemini-3.8-flash** |
| Server | Audio transcription, translation, intent parsing, hour-meter photo reading; fallback when 3.8 Flash is busy (503 / 429) | **gemini-3.5-flash-lite** |
| Phone | Wake phrase "Hey Trana" and Hindi speech-to-text, continuously, offline | **AI4Bharat IndicConformer** (Hindi, CTC, int8) with **Silero VAD v5**, through sherpa-onnx, on the device ([`TranaEarsPlugin.kt`](android/app/src/main/java/ai/trana/companion/TranaEarsPlugin.kt)) |
| Phone | Speech-to-text for the other 8 languages, and in the web app | Android `SpeechRecognizer` / browser speech recognition |
| Phone | Spoken replies (rate 0.88, slightly lower pitch; Google neural voice when online, on-device voice offline) | Android `TextToSpeech` |
| Phone | QR sticker reading | Google ML Kit code scanner |
| Server | Rupee figures, idle time, notice deadlines, hire periods, invoice checks | **No model.** Fixed rules in `src/lib/engine.ts` |

When gemini-3.8-flash returns "503 high demand" or times out, the server uses gemini-3.5-flash-lite for the next 2 minutes instead of waiting on it again.

Every Gemini call is logged to the `llm_calls` table with the model, token counts, time and an estimated cost. The **Admin → AI models, cost and speed** panel shows them.

---

## 7. External services

| Service | Purpose | Without it |
|---|---|---|
| Google Gemini API | Reading, comparing, drafting, chat | Rules-only answers; foreman reports are stored with a rule-based type and reply |
| Supabase | Persistent database and browser Realtime | In-memory store (data resets on restart) |
| Kaya API | Receives verified recommendations | Placeholder mode: payloads are logged, not sent |
| Resend | Sends approved vendor emails | Emails are marked "approved" and can be downloaded |
| Vercel Cron | Daily retry of agent runs left pending | Use **Admin → Resume pending agent runs** |

> **Gemini free tier:** Google may use prompts and responses sent on the free tier to improve its products. Use a paid key for real contracts and site data.

---

## 8. Components in detail

<details open>
<summary><b>🖥️ Project manager website (<code>src/app</code>, <code>src/components/trana</code>)</b></summary>

| Page | What it shows |
|---|---|
| `/login` | Sign-in for the project manager. Foremen are sent to the phone app |
| `/` Overview | Live fleet (3D machine model and relationship graph), rupee counters (rent per day, lost on idle, saved and verified, can still save), Recommendations with **Proceed** buttons, fleet by zone |
| `/chat` | Gemini assistant that calls the MCP tools, the latest model recommendations, and the Kaya MCP console with the 4-stage pipeline: voice and form input → extracted data points → signed clauses matched → recommendation |
| `/analytics` | Saved so far / Can still save, relationship graph (zone → machine → foreman → voice logs), live voice and photo log with transcript, English translation, scanned-form fields, photo, and a "Via LoRa" badge |
| `/documents` | Upload contracts, specifications and invoices (PDF or text). Gemini splits them into searchable clauses and key terms (notice period, rate, hour cap, delivery charge) |
| `/mail` | Vendor off-hire notices, invoice disputes and complaints, drafted from evidence. Approve and send, or discard |
| `/admin` | Site clock shift (demo), LoRa base station status and bridge command, machine QR stickers, AI cost and MCP logs, sample site reset |
| `/about` | Submission facts and how each challenge rule is met |

</details>

<details open>
<summary><b>📱 Foreman app (<code>src/components/companion</code>, <code>mobile/</code>, <code>android/</code>)</b></summary>

- **One code base** for the Android APK and the web version at `/app`. Only the platform layer differs: `src/components/companion/platform.ts` (web) and `mobile/src/platform.native.ts` (Android), swapped by a Vite alias.
- **Sign-in** with email and password. The token is stored on the phone and sent as a Bearer header.
- **Always listening for "Hey Trana"** while the app is open. In Hindi this runs on the phone with **AI4Bharat IndicConformer**: one microphone stream, no system beeps, no network needed, muted while Trana speaks. The model writes the name inconsistently ("हेप राना", "हे ट्रैनर", "य ट्रैनर"), so [`wake.ts`](src/components/companion/wake.ts) matches measured spellings and rejects look-alikes ("पुराना", "आज ही जाना है").
- **Conversation like a voice assistant:** every Trana line is shown in Hindi with an English subtitle; the foreman's words are shown with Gemini's English translation. Trana greets the foreman by name ("हाँ रमेश जी, बोलिए। आज साइट का क्या अपडेट है?") and, after the update, asks for the one photo that settles the bill ("नोट कर लिया। लिफ़्ट का QR स्कैन करके मीटर की फ़ोटो भेज दीजिए।"). The machine is the one idle the longest. "ठीक है" opens the QR scanner, then the camera.
- **Joined sentences:** Android ends recognition at each pause. The app joins the parts and sends after 2.2 s of silence.
- **Follow-up:** if the reply asks for a photo, the app waits 25 s for yes or no, and shows **Scan QR + photo** and **No photo** buttons.
- **Scan form** and **Take photo:** the image is resized to 1600 px JPEG before upload.
- **Offline outbox:** reports that cannot be sent are kept and retried every 30 s and when the network returns. Each report has a `client_id`, so the server never saves it twice.
- **LoRa:** with no internet and a connected LoRa sender, a text report goes over Bluetooth LE to the sender.
- **Removed on purpose:** project-manager mode, notifications and on-site machine tags. The phone is for the foreman only.

</details>

<details>
<summary><b>⚙️ Foreman pipeline (<code>src/lib/foreman.ts</code>, <code>src/lib/llm.ts</code>)</b></summary>

1. Find the machines named in the text, the QR scan or the form fields.
2. Rank the signed clauses: clauses of those machines first.
3. Gemini returns the transcript, English translation, `machine_updates[]` (one per machine), cited clauses, the recommendation and action per machine, and `reply_local` in the foreman's language.
4. For each machine: update its working state, store a voice log, store a recommendation, and send it to the Kaya pipeline.
5. For a breakdown, damage or wrong specification: open an issue, hold payment, and draft a vendor complaint (with the photo).
6. Log one `foreman_clause_compare` entry to the MCP console.

Without Gemini, a rule-based type (`stopped`, `spec mismatch`, `off-hire`) and a template reply are used.

</details>

<details>
<summary><b>📊 Decision engine (<code>src/lib/engine.ts</code>)</b></summary>

- Builds the action queue: open issues first, then off-hire, move-instead-of-rent, invoice disputes and items that need a person.
- Computes rupee ranges from the contract terms: monthly rate, notice days, hire period, running-hour cap, delivery and pickup charges.
- Audits invoice lines against recorded exits, hour-meter photos and hour caps.
- Confidence below 0.80 sets `needs_review`, and the item goes to a person.

</details>

---

## 9. LoRa link

The LoRa link lets a foreman report from a site with no mobile network. Full guide with wiring, settings and reference firmware: **[`docs/LORA.md`](docs/LORA.md)**.

```mermaid
flowchart LR
    P["📱 Foreman phone<br/>Trana app"] -- "Bluetooth LE<br/>Nordic UART or HM-10" --> S["LoRa sender"]
    S -- "LoRa radio<br/>one line ≤ 200 bytes" --> R["LoRa receiver"]
    R -- "USB serial 115200" --> L["PM laptop<br/>scripts/lora-bridge.mjs"]
    L -- "HTTPS + Bearer token" --> A["/api/lora"]
    L -. "ACK|client_id" .-> R
    R -. "ACK by LoRa" .-> S
    S -. "BLE notify" .-> P
```

| Part | What it must do |
|---|---|
| LoRa sender | Expose a BLE serial service (Nordic UART `6e400001-…` or HM-10 `ffe0`/`ffe1`). Join bytes until `\n`, then transmit the line. Optionally pass `ACK|…` lines back to the phone |
| LoRa receiver | Print each packet as one line on USB serial at 115200 baud. `RSSI:` and `SNR:` on the same line are stored. Optionally transmit `ACK|…` lines it reads from serial |
| PM laptop | `TRANA_SERVER=https://<app> GATEWAY_TOKEN=<secret> node scripts/lora-bridge.mjs /dev/cu.usbserial-0001` |

- Only text goes by radio. Photos and scanned forms wait on the phone.
- If the office internet is down, the bridge keeps lines in `scripts/lora-queue.jsonl` and retries every 15 s.
- The reference firmware in `docs/LORA.md` uses 866 MHz (licence-free in India), spreading factor 9 and sync word `0x54`. Use the same settings on both boards.

---

## 10. LoRa line protocol

One report is one line of UTF-8 text, at most **200 bytes**:

```
TR1|<client_id>|<foreman_id>|<lang>|<machine_id or ->|<kind>|<text>
TR1|k3x9a|u-fm-b|hi-IN|SL-07|S|SL-07 kal se band hai
```

| Field | Example | Notes |
|---|---|---|
| Prefix | `TR1` | Protocol version 1. Text before `TR1|` on the line is ignored |
| `client_id` | `k3x9a` | Made by the phone. The server drops duplicates (LoRa and internet) |
| `foreman_id` | `u-fm-b` | User ID of the signed-in foreman. Unknown IDs are rejected |
| `lang` | `hi-IN` | BCP-47 language of the text |
| `machine_id` | `SL-07` or `-` | Found by the phone in the spoken text |
| `kind` | `S` | `N` note · `S` stopped working · `M` wrong specification · `D` damage · `O` ready to off-hire · `H` hour-meter reading |
| `text` | `SL-07 kal se band hai` | Cut to fit 200 bytes; `|` and new lines are replaced by spaces |

Parser: [`src/lib/lora.ts`](src/lib/lora.ts). The server runs the same Gemini pipeline on LoRa reports as on app reports, with `channel: "lora"`.

---

## 11. MCP server for Kaya Amber

`POST /api/mcp` · stateless Streamable HTTP · JSON-RPC 2.0 · protocol `2025-06-18`.

Every tool returns `{ data, confidence, needs_review, citations, generated_at, site_time }`.

| Tool | Purpose |
|---|---|
| `get_foreman_recommendations` | Foreman inputs, extracted data points, matched signed clauses and the recommendation for each |
| `get_actions` | Ranked queue: off-hire, move, invoice dispute and review items with ₹ savings ranges |
| `get_machine` | One machine: status, zone, foreman logs, recommendations and cited contract terms |
| `audit_invoice` | Line-by-line invoice check against exits, hour-meter photos and hour caps, with a dispute draft |
| `find_idle_equipment` | Is an idle machine of the same type free elsewhere on site, before a new rental is raised? |
| `search_clauses` | Keyword and synonym search across uploaded contracts and specifications, with citations |

```bash
curl -s -X POST https://<app>/api/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

`POST /api/amber` runs a scripted Amber client (a real MCP client from the official SDK) against this server. The calls appear in the MCP console on `/chat`.

---

## 12. HTTP API reference

**Auth column:** *Session* = signed-in user (cookie or Bearer). *Admin* = signed-in project manager. *Gateway* = `GATEWAY_TOKENS` secret. *PIN* = admin session or `ADMIN_PIN`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/auth/login` | – | Email + password → session cookie and token |
| `POST` | `/api/auth/logout` | – | Clear the session cookie |
| `GET` | `/api/auth/me` | Session | Current user |
| `POST` | `/api/foreman/ingest` | Session | Foreman report: `text`, `lang`, `client_id`, optional `image_b64` + `image_kind` (`form_scan` or `photo`), `qr_machine_id`, `related_client_id`, `form` |
| `POST` | `/api/foreman/photo` | Session | Photo for a known machine: `{ machine_id, data_url, scanned_qr? }` |
| `POST` | `/api/companion/ask` · `/api/companion/translate` | Session | Spoken question to the agent; text translation |
| `POST` | `/api/lora` | Gateway | One LoRa line or an array: `{ line, rssi?, snr? }` |
| `GET` | `/api/state` | – | Snapshot for the website: machines, actions, audits, recommendations, logs. Also the container health check |
| `POST` | `/api/chat` | Admin | Gemini agent with MCP tools: `{ messages: [{ role, text }] }` |
| `POST` | `/api/mcp` | – | MCP server (see section 11) |
| `POST` | `/api/amber` | Admin | Run the scripted Amber MCP client |
| `GET` · `POST` | `/api/kaya` | Session / Admin | Status of (session), or sync to (admin), the Kaya API pipeline |
| `POST` | `/api/recommendations/act` | Session | Proceed with a recommendation (draft notice, hold, move request) |
| `GET` · `POST` · `DELETE` | `/api/documents` | Session / Admin | List and search clauses; upload (admin); delete (admin) |
| `POST` | `/api/documents/analyze` | Admin | Feed a document's clauses and foreman logs to Gemini |
| `GET` · `POST` | `/api/issues` | Session | List or create foreman issues |
| `POST` | `/api/issues/{id}` | Admin | Resolve an issue |
| `GET` · `POST` | `/api/voice-logs` | Session | List logs, or upload audio for transcription |
| `GET` | `/api/voice-logs/{id}` | Session | One log |
| `GET` | `/api/blobs/{id}` | Session | Stored audio or photo |
| `GET` · `POST` | `/api/emails/{id}` | PIN | Read, edit, approve or discard a draft |
| `POST` | `/api/decisions` | PIN | Off-hire, dispute, approve, dismiss, credit |
| `POST` | `/api/admin` | PIN | Clock shift, reset, resume runs |
| `GET` | `/api/cron` | `CRON_SECRET` | Resume pending agent runs (Vercel Cron, daily 03:00 UTC) |

---

## 13. Deployment

| Target | Summary |
|---|---|
| **Vercel + Supabase** (recommended) | Vercel runs the website, API and MCP server. Supabase stores the data |
| **Docker Compose** (any host) | [`Dockerfile`](Dockerfile) (multi-stage, Node 22 Alpine, Next.js standalone output, health check on `/api/state`) and [`docker-compose.yml`](docker-compose.yml). Run `docker compose up --build -d` |
| **Any Node host** | `npm run build && npm start` with the same environment variables |

### Vercel + Supabase, step by step

1. **Supabase:** create a project. In **SQL Editor**, run [`supabase/schema.sql`](supabase/schema.sql) once. It creates the 24 tables, Row Level Security policies and the Realtime publication.
2. Copy the **service role (secret) key** from **Project Settings → API**.
3. **Vercel:** **Add New → Project** → import this repository (branch `main`). Framework: Next.js. No build changes.
4. Add the environment variables: `GEMINI_API_KEY`, `SESSION_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `GATEWAY_TOKENS`, `CRON_SECRET`.
5. **Deploy.** Open `https://<app>.vercel.app/login`. The first request seeds the sample site into Supabase.
6. **Change the demo passwords** before you share the link.
7. **Phone app:** on the sign-in screen tap **Server** and enter `https://<app>.vercel.app`, or build the APK with it:

   ```bash
   VITE_TRANA_SERVER=https://<app>.vercel.app npm run mobile:build
   ```

8. **Kaya Amber:** give Kaya the MCP endpoint `https://<app>.vercel.app/api/mcp`.
9. **LoRa base station:** run the bridge on the PM laptop with `TRANA_SERVER=https://<app>.vercel.app`.
10. **QR stickers:** print them from **Admin → QR stickers for the machines** after deploying, so they hold the live address.

> **3D model:** `public/models/scissor-lift.glb` is not in the repository (Sketchfab Standard licence). Without it, the scissor-lift 3D view is skipped and the rest of the page works. The generator model (CC BY 4.0) is included.

> **Uploads on Vercel:** request bodies are limited to about 4.5 MB. The phone resizes photos to 1600 px JPEG, and the server rejects images over about 3 MB.

---

## 14. Security and privacy

- **Passwords** are hashed with scrypt and a random salt, and checked in constant time.
- **Sessions** are HMAC-SHA256 signed tokens, valid for 14 days. The website uses an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production). The phone sends the token as a Bearer header. In production the server refuses to sign sessions without `SESSION_SECRET`.
- **Website pages** are protected by `src/proxy.ts`: only a valid admin session reaches them; others go to `/login`.
- **Foreman reports** need a signed-in user. A foreman's identity and zone come from the token, not from the request body.
- **LoRa reports** need a gateway secret, and the foreman ID in the line must exist.
- **Photos and audio** are served only to signed-in users.
- **Supabase:** Row Level Security is on for all tables. The server writes with the service-role key. The browser key can read only the tables needed for Realtime; `users` and `blobs` are server-only.
- **Secrets:** `.env*` files and the LoRa queue file are in `.gitignore`.
- **Open endpoints (by design, review before production):** `/api/mcp` and `/api/state` need no sign-in, so that Kaya's agent can call the MCP server and the container health check works. Put them behind a token or IP allow-list for real sites. All other API routes need a session, an admin session, a gateway secret or `CRON_SECRET`.
- **Gemini free tier:** see the note in [External services](#7-external-services).

---

## 15. Testing and verification

There is no automated test suite yet. These checks were run on the final build.

| Check | Command | Result |
|---|---|---|
| Type check | `npx tsc --noEmit` | Pass |
| Lint | `npm run lint` | Pass (0 errors) |
| Production build | `npx next build` | Pass |
| Login, page guard, MCP, chat | Production server (`npm start`) with `curl` | Login 200; `/` redirects to `/login` without a session; MCP lists 6 tools; chat answers with clause citations |
| Multi-machine Hindi report | `POST /api/foreman/ingest` with the demo sentence | 6 recommendations (DG-02, SL-07 and the Zone B machines), each citing a hire-agreement clause; Hindi reply that asks for a photo |
| Form scan | `POST /api/foreman/ingest` with a log-sheet image | Date, machine, hour meter, status and remarks extracted |
| LoRa | `echo "TR1|…" \| node scripts/lora-bridge.mjs -` | Saved, recommendation returned; missing token → 401 |
| Conversation flow | Web app with a scripted recogniser (Playwright) | Wake → Hindi prompt → 3 joined sentences → recap + photo question → "haan" → photo → confirmation |
| Android APK | Installed on a phone over USB | Sign-in, camera and photo upload work; the spoken wake phrase needs a person speaking to the phone |

Quick API checks against any running server:

```bash
# MCP tools
curl -s -X POST http://localhost:3000/api/mcp -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# Foreman report (demo account)
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login -H 'content-type: application/json' \
  -d '{"email":"foreman.b@trana.site","password":"trana-foreman"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s -X POST http://localhost:3000/api/foreman/ingest -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"text":"SL-07 teen din se idle hai","lang":"hi-IN"}'
```

---

## 16. Repository map

```text
Trana-AI/
├── src/
│   ├── app/                      # Next.js pages and API routes
│   │   ├── page.tsx              # Overview
│   │   ├── chat/ analytics/ documents/ mail/ admin/ about/ login/
│   │   ├── app/                  # foreman app (web version)
│   │   └── api/                  # auth, foreman, lora, mcp, chat, documents, issues, …
│   ├── components/
│   │   ├── trana/                # project manager website
│   │   ├── companion/            # foreman app: Companion.tsx, CompanionAuth.tsx, platform layer
│   │   └── ui/                   # shadcn / Radix primitives
│   ├── lib/
│   │   ├── foreman.ts            # foreman report pipeline (multi-machine)
│   │   ├── llm.ts                # Gemini calls, schemas, chat agent
│   │   ├── engine.ts             # decision engine and rupee rules
│   │   ├── mcp.ts                # MCP tools
│   │   ├── lora.ts               # LoRa line parser
│   │   ├── documents.ts clauses.ts
│   │   ├── store.ts seed.ts      # Supabase / memory store, sample site
│   │   ├── session.ts password.ts auth.ts
│   │   └── kaya.ts               # Kaya API pipeline
│   └── proxy.ts                  # page guard (session)
├── mobile/                       # Vite entry + native platform layer for the APK
├── android/                      # Capacitor Android project
├── scripts/lora-bridge.mjs       # PM laptop: LoRa receiver → /api/lora
├── docs/LORA.md                  # LoRa wiring, protocol and reference firmware
├── supabase/schema.sql           # 24 tables, RLS, Realtime
├── public/                       # logo, icons, 3D model, service worker
├── .env.example                  # all environment variables
├── Dockerfile  docker-compose.yml  # container build and run
├── vercel.json                   # daily cron
└── RUN.md                        # device setup and demo script
```

---

## 17. Challenge rules: how Trana AI meets them

| Rule | How |
|---|---|
| Structured output | Every MCP answer is JSON with `data`, `confidence`, `needs_review` and `citations` |
| Callable by another agent | MCP server at `/api/mcp` with six tools. A scripted Amber client (`/api/amber`) proves it end to end |
| Shows its sources | Each recommendation quotes the signed clause (document, clause number, page) and links the foreman's words, form or photo |
| Confidence and handoff | Every item has a 0–1 score. Below 0.80, `needs_review` is true and a person decides |
| Never makes things up | Rupee figures come from fixed rules. Sample vendors and the sample site are labelled "sample". Live data comes only from signed-in foremen, by app or LoRa |
| Easy to run | `npm install`, set `GEMINI_API_KEY`, `npm run dev` |
| Names the AI models | gemini-3.8-flash and gemini-3.5-flash-lite (section 6). Admin shows the cost and time of each call |

Submission facts (track, division, demo video, pitch deck, team) are on the `/about` page.

---

## 18. License

No license file has been added yet. Until one is added, all rights are reserved by the authors. Third-party assets keep their own licences: the generator 3D model is CC BY 4.0 (YoeriBervoets, Sketchfab).
