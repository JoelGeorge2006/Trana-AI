# Trana AI — Rental Equipment Intelligence & Amber MCP Tool

Trana AI eliminates silent construction-equipment rental waste by comparing **multilingual foreman reports** (voice, scanned paper forms, QR + hour-meter photos, and offline LoRa transmissions) against **signed rental contract clauses**, **vendor invoices**, and **project schedules** — exposing every verified decision to **Kaya's Amber procurement agent** as a stateless **MCP Server** (`POST /api/mcp`).

---

## Using Trana as an Amber MCP Tool

**Endpoint:** `POST https://<your-host>/api/mcp` (`Streamable HTTP`, JSON-RPC 2.0, MCP `2025-06-18`)

Every tool returns a structured JSON envelope in both `result.content[0].text` and `result.structuredContent`:

- **`data`**: machine-readable operational payload (`recommendation`, `actions`, `items`, `disputed_total_inr`)
- **`confidence`** (`0–1`) & **`needs_review`** (`boolean`): automatically `true` when `confidence < 0.80` (for example unmatched invoice refs or illegible photos) so humans verify instead of guessing
- **`citations[]`**: source proof (`doc_id`, `locator` clause/page/row, verbatim `quote`, voice transcript ID, or photo ID)
- **`generated_at` & `site_time`**: ISO timestamps
- **`source_note`**: explicitly distinguishes synthetic sample data (`is_sample`) from live hardware/foreman inputs

### MCP Tools Exposed (`tools/list`)

| Tool | Purpose | Key Input Args |
|---|---|---|
| `get_foreman_recommendations` | Returns voice/form inputs, extracted data points, matched contract clauses, and Gemini recommendations | `{ machine_id?, limit? }` |
| `get_actions` | Prioritised off-hire / move / dispute / human-review queue with rupee savings ranges | `{ types?, include_simulated? }` |
| `get_machine` | Full machine status, zone, voice logs, cited contract clauses, and current decision | `{ machine_id }` |
| `audit_invoice` | Line-by-line invoice check against hour caps, meter photos, GPS exits, and dispute draft | `{ invoice_id }` |
| `find_idle_equipment` | Checks whether a same-type idle unit is available on site before raising a new rental PO | `{ type, zone? }` |
| `search_clauses` | Keyword + synonym search over uploaded PDFs/contracts returning verbatim clause citations | `{ query, machine_id? }` |

### Example: Amber Invoking `get_foreman_recommendations`

```bash
curl -X POST http://localhost:3001/api/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "x-mcp-caller: Amber" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_foreman_recommendations","arguments":{"machine_id":"SL-07","limit":1}}}'
```

**Observed JSON Response (`structuredContent`):**

```json
{
  "data": {
    "pipeline": "voice_and_form -> data_points -> clause_match -> ai_recommendation",
    "count": 1,
    "recommendation": "Submit 2 days' written notice to off-hire Scissor lift, 10 m class (SL-07).",
    "items": [
      {
        "id": "rec_mxc0rq1iqy4eel",
        "foreman": "Rajesh Kumar",
        "machine_id": "SL-07",
        "voice_and_form_input": "Generator DG-02 aaj bhi band raha. Zone B ka kaam khatam ho gaya. Scissor lift SL-07 bhi teen din se idle hai.",
        "translation_en": "DG-02 generator remained stopped today as well. Zone B work is finished. Scissor lift SL-07 is also idle for three days.",
        "extracted_data_points": [
          { "key": "machine", "value": "Scissor lift, 10 m class (SL-07)" },
          { "key": "stopped working", "value": "idle for three days" }
        ],
        "matched_clauses": [
          {
            "doc_title": "Hire Agreement HA-SL07",
            "clause": "6.1",
            "page": 1,
            "quote": "6.1 The Hirer shall give not less than 2 days' written notice of off-hire by email to the Owner. Hire charges continue until the end of the notice period."
          }
        ],
        "comparison_summary": "For Scissor lift, 10 m class (SL-07), hire charges continue until the 2 days' written notice period ends.",
        "recommendation": "Submit 2 days' written notice to off-hire Scissor lift, 10 m class (SL-07).",
        "action": "offhire",
        "confidence": 0.95,
        "analyzed_by": "gemini-3.5-flash-lite"
      }
    ]
  },
  "confidence": 0.95,
  "needs_review": false,
  "citations": [
    {
      "kind": "contract",
      "doc_id": "Hire Agreement HA-SL07",
      "locator": "clause 6.1, page 1",
      "quote": "6.1 The Hirer shall give not less than 2 days' written notice of off-hire by email to the Owner. Hire charges continue until the end of the notice period."
    }
  ],
  "generated_at": "2026-12-06T15:52:49.080Z",
  "site_time": "2026-12-06T15:52:49.080Z",
  "source_note": "Sample-site records are synthetic and flagged is_sample/simulated; live-tag data comes from hardware packets."
}
```

### Guardrails & Honesty Rules
- **No invented entities**: Unknown fleet IDs return `{ error, known }` with `needs_review: true`; unquoted contract numbers drop confidence below `0.80` (`needs_review: true`).
- **Deterministic rupee math**: `src/lib/engine.ts` computes idle burn, break-even days, and savings ranges from cited rates/clauses — never generated by an LLM.
- **Built-in Amber demo check**: Click **Run Amber MCP check** on `/chat` (or `POST /api/amber`) to execute the official `@modelcontextprotocol/sdk` client against `/api/mcp` and stream results into the horizontal **Kaya MCP Server Console**.

---

## AI Models, Cost & Measured Response Time

Inference runs through Google's `@google/genai` SDK (`src/lib/llm.ts`) with automatic transient `503`/`429` fallback from `gemini-3.8-flash` to `gemini-3.5-flash-lite` and per-call telemetry persisted in `llm_calls` (visible in `/admin`):

| Task | Model (`src/lib/llm.ts`) | List Pricing (USD / 1M tokens) | Measured Run Cost & Latency |
|---|---|---|---|
| Clause splitting, foreman vs. clause analysis, chat agent, email drafting | `gemini-3.8-flash` (fallback `gemini-3.5-flash-lite`) | `$0.75` in / `$3.75` out (`3.8-flash`) · `$0.30` in / `$2.50` out (`3.5-flash-lite`) | Foreman compare: `~6.6 s`, `~$0.0086` (`9,154` in / `2,355` out)<br>Email draft: `~1.5 s`, `~$0.0005` (`224` in / `170` out) |
| Audio transcription, speech translation, intent parsing, hour-meter OCR | `gemini-3.5-flash-lite` | `$0.30` in / `$2.50` out | `~1–3 s`, `< $0.001` per clip/photo |
| Deterministic fleet audit engine & MCP tool calls (`/api/mcp`) | Deterministic TS engine (`src/lib/engine.ts`) | `$0` (no LLM) | **`4–53 ms`** per MCP tool call |

---

## Tech Stack

| Layer | Technologies Used |
|---|---|
| **Framework & UI** | Next.js `16.5.0` (App Router, Turbopack, Cache Components, `src/proxy.ts`), React `19.3.1`, TypeScript `5`, Tailwind CSS `4.3.3`, Radix UI, shadcn UI, Lucide React, Plus Jakarta Sans |
| **3D & Graph Visualization** | Three.js `0.182`, `@react-three/fiber` `9.8`, `@react-three/drei` `10.7` (`.glb` scissor lift & generator), `react-force-graph-2d` (Zone ↔ Machine ↔ Contract ↔ Schedule ↔ Invoice ↔ Vendor graph) |
| **AI & Agent Protocol** | `@google/genai` (`gemini-3.8-flash`, `gemini-3.5-flash-lite`), `@modelcontextprotocol/sdk` `1.32.2` (Streamable HTTP MCP server & Amber client), Kaya AI pipeline (`src/lib/kaya.ts`), Zod schema validation |
| **Database & Realtime** | Supabase (`@supabase/supabase-js` `2.120`), 24 JSONB tables + RLS + Realtime publication (`supabase/schema.sql`), automatic in-memory fallback (`MemoryStore` in `src/lib/store.ts`) |
| **Auth & Security** | Scrypt password hashing, HMAC-SHA256 signed `HttpOnly` cookie sessions (`trana_session`), Bearer tokens for mobile & hardware/LoRa gateways |
| **Mobile Companion (Android)** | Capacitor `8.3` (`ai.trana.companion`), Vite `8.4`, `@capacitor-community/speech-recognition`, `@capacitor-community/text-to-speech`, `@capacitor-mlkit/barcode-scanning`, `@capacitor/camera`, `@capacitor/local-notifications`, `@capacitor-community/bluetooth-le`, Android SDK 36 / JDK 21 |
| **Offline Field Telemetry** | LoRa USB base-station bridge (`scripts/lora-bridge.mjs` → `POST /api/lora`, see `docs/LORA.md`), QR machine sticker generator (`qrcode`) |

---

## Dashboard Tabs & Routes

- **`/login`** — Role sign-in (default admin: `admin@trana.site` / `trana-admin`; foremen have zone accounts in `seed.ts`).
- **`/` Overview** — Full-width **Live fleet** (3D model / relationship graph + 4 rupee counters), 4-zone **Fleet by zone** strip, and multi-column **Recommendations** (`Proceed` action buttons).
- **`/chat`** — **Gemini Assistant** (`gemini-3.8-flash` connected status + MCP tool execution trace), **Gemini model recommendations**, and the full-width horizontal **Kaya MCP Server Console** showing the 4-stage pipeline (`Voice & form input` → `Extracted data points` → `Signed clauses matched` → `AI model recommendation`) + live MCP call log.
- **`/analytics`** — Savings toggle (**Saved so far** / **Can still save**), **Relationship graph** with inline `Zones → Machine → Machine # → Foreman → Voice logs` drill-down, and full-width **Real-time voice recordings & transcripts** filtered live by clicked graph nodes.
- **`/mail`** — Drafted & sent off-hire notices, invoice disputes, and vendor complaints.
- **`/documents`** — Drag-and-drop contract/spec upload card (`PDF`/`TXT`/`CSV`/`MD`), document search (`?doc_q=`), clause search (`?q=`), key term cards, and **Feed clauses to Gemini** (`POST /api/documents/analyze`).
- **`/admin`** — Time-shift simulation clock, LoRa bridge setup, QR tag stickers, LLM/MCP audit logs, and sample site reset.
- **`/app`** — Foreman voice companion web view (wake with `"Hey Trana"`, multi-machine Hindi/regional reports, QR + hour-meter photo capture).

---

## Setup & Deployment (Docker, Local Dev, Cloud + Supabase)

### 1. Run Anywhere with Docker Compose (Recommended for Reviewers)
```bash
cp .env.example .env.local   # optional: add GEMINI_API_KEY and/or Supabase keys
docker compose up --build    # http://localhost:3000 (MCP at http://localhost:3000/api/mcp)
```

### 2. Local Node Development
```bash
npm install
cp .env.example .env.local
# Add GEMINI_API_KEY in .env.local
npm run dev -- -p 3001
```

### 3. Connect Supabase (Persistent PostgreSQL + Realtime)
1. In your Supabase Dashboard, open **SQL Editor** and execute [`supabase/schema.sql`](supabase/schema.sql) once (creates all 24 JSONB tables, RLS policies, and `supabase_realtime` publications).
2. In `.env.local` (and your Vercel project environment variables), set:
   ```env
   SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-secret-or-service-role-key
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-or-anon-key
   GEMINI_API_KEY=your-gemini-api-key
   SESSION_SECRET=random-32-plus-char-secret
   ```
3. On first HTTP request, `ensureSeeded()` in `src/lib/store.ts` automatically populates empty Supabase tables.

### 4. Deploy Always-On to Vercel (No Laptop Needed)
1. Import `JoelGeorge2006/Trana-AI` (`main` branch) in [vercel.com/new](https://vercel.com/new).
2. Add the environment variables above (optional: `RESEND_API_KEY`, `KAYA_API_KEY`, `CRON_SECRET`).
3. Deploy — your MCP endpoint is live at `https://<your-app>.vercel.app/api/mcp`.

### 5. Android Companion App (USB Debugging or Hosted Server)
```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
VITE_TRANA_SERVER=https://<your-app>.vercel.app npm run mobile:build
# Or for local laptop dev over USB:
adb reverse tcp:3001 tcp:3001
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Project Layout

```text
src/app/             Pages (/login, /, /chat, /analytics, /mail, /documents, /admin, /app) & API routes
src/components/      Dashboard (trana/), Mobile/Voice UI (companion/), Radix/shadcn primitives (ui/)
src/lib/             engine.ts, llm.ts, mcp.ts, documents.ts, foreman.ts, kaya.ts, store.ts, seed.ts, lora.ts
supabase/schema.sql  24-table Postgres JSONB schema, RLS rules, and Realtime publication
scripts/             lora-bridge.mjs USB LoRa-to-HTTPS bridge
mobile/ & android/   Capacitor 8 + Vite 8 Android APK build
docs/LORA.md         Offline LoRa radio packet specification
```
