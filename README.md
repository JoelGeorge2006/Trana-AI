# Trana AI

Trana AI helps construction site teams stop silent equipment rental waste, prevent unnecessary new rentals, and challenge billing errors by turning **foreman voice, form-scan and photo updates** and **signed rental contract clauses** into verified, clause-cited recommendations.

> **Foremen speak on site, signed clauses set the rules, Gemini compares both, and Kaya Amber MCP exposes every decision.**

---

## How Trana AI Works

1. **Foreman phone app (`"Hey Trana"` wake phrase)**
   - The website is for the project manager. The phone app is for the foreman only.
   - The foreman signs in with email and password, then says **"Hey Trana"**. The app answers in the same language and asks for the update (machine stopped, wrong specification, damage, hour-meter reading, ready to off-hire).
   - Languages: Hindi, English, Marathi, Tamil, Telugu, Kannada, Malayalam, Bengali, Gujarati. Gemini replies in the language the foreman used.
   - **Scan form**: photo of a paper log sheet, delivery challan or breakdown form. Gemini reads every field into data points.
   - **Take photo**: photo of the machine (damage, nameplate). It is attached to the report and to any vendor complaint.
   - **One report, many machines**: "DG-02 aaj bhi band raha. Zone B ka kaam khatam. SL-07 teen din se idle." becomes one record and one clause-cited recommendation per machine. Trana repeats the points back and asks for a photo. On "yes", the foreman scans the machine's QR sticker (printed from `/admin`) and photographs the hour meter.
   - The voice is calm: speech rate 0.88 and slightly lower pitch.
   - **No network**: short text reports go over **LoRa** to the PM base station (see [docs/LORA.md](docs/LORA.md)). Photos wait on the phone and upload when the internet is back. Duplicates are dropped by `client_id`.
2. **Data Point & Clause Extraction**
   - Voice & form inputs are converted into structured operational data points (`Machine`, `Status`, `Spec issue`, `Meter reading`, `Availability`).
   - Rental contracts, specification sheets, and invoices uploaded on `/documents` are split into searchable clauses (`src/lib/documents.ts`) with extracted key commercial terms (`notice period`, `monthly rate`, `running-hour cap`, `delivery/pickup charge`).
3. **Gemini Comparison & Deterministic Audit Engine**
   - Google Gemini (`gemini-3.8-flash` with automatic fallback to `gemini-3.5-flash-lite`) compares extracted foreman data points against signed contract clauses (`src/lib/llm.ts`, `src/lib/foreman.ts`) to produce plain-English recommendations with confidence scores and exact clause quotes.
   - Rupee math (`Rent per day`, `Lost on idle machines`, `Saved, verified`, `Can still save`) is computed deterministically by the engine (`src/lib/engine.ts`) — never invented by the LLM.
4. **Action Execution & Kaya AI Amber MCP**
   - Every recommendation includes a **Proceed** action button (`POST /api/recommendations/act`) to draft off-hire notices, payment holds, equipment move requests, or vendor issue emails managed in `/mail`.
   - The full decision and clause pipeline is exposed over Streamable HTTP MCP (`/api/mcp`) and synced to the **Kaya API pipeline** (`src/lib/kaya.ts`, `src/app/api/kaya/route.ts`).

---

## Dashboard & Navigation (`/` · `/chat` · `/analytics` · `/mail` · `/documents` · `/admin`)

| Route | Purpose |
|---|---|
| **`/login`** | Admin / Foreman authentication (`HttpOnly` signed `trana_session` cookie via `src/proxy.ts`). Default seeded admin: `admin@trana.site` / `trana-admin`. |
| **`/` Overview** | **Live fleet** interactive 3D machine model (`Three.js` / `@react-three/fiber`) + relationship graph toggle + 4 live rupee counters paired side-by-side with **Recommendations** (`Proceed` action buttons), followed by **Foreman voice inputs** and **Fleet by zone**. |
| **`/chat`** | **Gemini Assistant** connected to Kaya MCP tools (`gemini-3.8-flash`), **Gemini model recommendations** card, and a full-width horizontal **Kaya MCP Server Console** showing the live 4-stage AI Analysis Pipeline (`Voice & form input` → `Extracted data points` → `Signed clauses matched` → `AI model recommendation`) and live MCP tool calls. |
| **`/analytics`** | Two savings tabs (**Saved so far** / **Can still save**), interactive **Relationship graph** with inline `Zone → Machine → Machine # → Foreman → Voice logs` drill-down, and a full-width **Real-time voice recordings & transcripts** panel synced to graph node clicks and auto-updating live. |
| **`/mail`** | Site office inbox/outbox for vendor off-hire notices, invoice disputes, and machine spec/damage complaints drafted from verified evidence. |
| **`/documents`** | Drag-and-drop **Upload files** workflow, document search (`?doc_q=`), clause keyword search (`?q=`), key term extraction, and automatic + manual **Feed clauses to Gemini** pipeline. |
| **`/admin`** | Demo clock time-shift, **LoRa base station** status and bridge command, machine QR stickers, LLM/MCP observability logs (`UnderTheHood`), and sample site reset. |
| **`/app`** | Web version of the foreman app (same screens as the Android APK; no LoRa). |

---

## Technology & Tech Stack

### 1. Frontend & Visualization
- **Next.js 16.5.0** (App Router, Turbopack, Route Handlers, Cache Components, `src/proxy.ts` request/session middleware)
- **React 19.3.1** & **TypeScript 5**
- **Tailwind CSS 4.3.3** (`@tailwindcss/turbopack`, `@tailwindcss/vite`, `tw-animate-css`) with warm cream (`#f6f4ef`), amber/gold brand (`#f5b82e`), ink (`#111`), and custom halftone photography styling
- **Radix UI (`radix-ui`) + shadcn UI primitives + `class-variance-authority` + `clsx` + `tailwind-merge`**
- **Lucide React (`lucide-react`)** icons
- **Three.js + `@react-three/fiber` + `@react-three/drei`** for interactive 3D fleet models (`public/models/generator.glb`, `scissor-lift.glb`)
- **`react-force-graph-2d`** (`2D Canvas`) for the interactive Zone ↔ Machine ↔ Contract ↔ Schedule ↔ Invoice ↔ Vendor relationship graph
- **Plus Jakarta Sans** (`@fontsource-variable/plus-jakarta-sans` & `next/font/google`) variable typography
- **QRCode (`qrcode`)** for generating scannable machine tag stickers

### 2. AI Models, Agents & Protocol Layer
- **Google GenAI SDK (`@google/genai` `^3.7.0`)**
  - **`gemini-3.8-flash`**: contract/invoice/schedule/clause extraction (`splitClauses`), cross-comparing clauses with foreman voice/form inputs (`analyzeForemanWithClauses`, `analyzeClausesForRecommendation`), tool-calling chat agent (`runAgent`), and plain-English vendor email drafting (`draftEmail`).
  - **`gemini-3.5-flash-lite`**: multilingual speech transcription (`transcribeAudio`), translation (`translateSpeech`), voice intent parsing (`parseRequest`), hour-meter photo reading (`readHourMeter`), plus automatic transient `503`/`429` fallback from `gemini-3.8-flash`.
- **Model Context Protocol (`@modelcontextprotocol/sdk` `^1.32.2`)**
  - Stateless Streamable HTTP MCP Server at `POST /api/mcp` (`protocolVersion: 2025-06-18`) exposing 6 tools (`get_foreman_recommendations`, `get_actions`, `get_machine`, `audit_invoice`, `find_idle_equipment`, `search_clauses`).
  - Scripted Amber MCP verification client (`POST /api/amber`).
- **Kaya AI API Pipeline (`src/lib/kaya.ts`, `POST /api/kaya`)**
  - Dispatches verified recommendations & document clause summaries to `KAYA_API_URL` using `KAYA_API_KEY` when configured (runs cleanly in placeholder mode when unset).
- **Schema Validation**: **Zod (`zod` `^4.6.7`)** & strict JSON-schema responses from Gemini (`responseMimeType: "application/json"`, `responseJsonSchema`).

### 3. Backend, Auth & Database (Supabase + Local Fallback)
- **Supabase (`@supabase/supabase-js` `^2.120.0`)**
  - PostgreSQL storage (`SupabaseStore` in `src/lib/store.ts`) across 24 normalized JSONB tables defined in `supabase/schema.sql`.
  - Row Level Security (RLS) enabled on all tables (`service_role` server-side writes; `anon` read policies only on operational tables needed for Realtime; `users` and `blobs` restricted to server access).
  - **Supabase Realtime** publication across `packets`, `tag_state`, `voice_logs`, `recommendations`, `emails`, `mcp_calls`, `agent_runs`, `actions`, `machines`, `sites`, `contracts`, and `invoices`.
  - Automatic `MemoryStore` fallback for instant local dev when `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are not set.
- **Authentication & Security (`src/lib/session.ts`, `src/proxy.ts`)**
  - Scrypt salted password hashing + timing-safe verification + HMAC-SHA256 signed `HttpOnly` session cookies (`trana_session`) for `admin` and `foreman` roles.

### 4. Mobile Companion (Native Android APK)
- **Capacitor 8 (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`)** (`ai.trana.companion`)
- **Vite 8 (`vite` + `@vitejs/plugin-react`)** bundling shared React companion screens with platform swap (`src/components/companion/platform.ts` ↔ `mobile/src/platform.native.ts`)
- **Native Device Plugins** (five):
  - `@capacitor-community/speech-recognition` (always-on listening for `"Hey Trana"`)
  - `@capacitor-community/text-to-speech` (spoken replies in the foreman's language)
  - `@capacitor/camera` (Scan form, Take photo)
  - `@capacitor-mlkit/barcode-scanning` (machine QR sticker)
  - `@capacitor-community/bluetooth-le` (link to the LoRa sender: Nordic UART or HM-10)
- Built with **JDK 21**, **Gradle**, and **Android SDK 36**.

### 5. Developer Tooling & Verification
- **ESLint 10 (`eslint-config-next` 16.5.0)** & `tsc --noEmit`
- **Node 20+ / 25 runtime** & **Chrome CDP** automated layout/end-to-end verification

---

## MCP Server (`POST /api/mcp`)

Stateless Streamable HTTP (`2025-06-18`) returning `{ data, confidence, needs_review, citations, generated_at, site_time }`:

| Tool | Purpose |
|---|---|
| `get_foreman_recommendations` | Returns foreman voice & form inputs, extracted data points, matched signed agreement clauses, and AI recommendations. |
| `get_actions` | Ranked queue of off-hire, internal move, invoice dispute, and review items with ₹ savings ranges. |
| `get_machine` | Detailed machine evidence, zone, foreman voice logs, recommendations, and cited contract terms. |
| `audit_invoice` | Line-by-line invoice check against GPS exit events, hour-meter photos, and contract hour caps + dispute draft. |
| `find_idle_equipment` | Checks whether an idle same-type machine is available elsewhere on site before raising a new rental PO. |
| `search_clauses` | Keyword + synonym search across uploaded rental contracts and specs, returning clause citations and text. |

---

## Supabase Connection & Setup

1. Create a Supabase project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase dashboard and run [`supabase/schema.sql`](supabase/schema.sql) once. This creates all 24 tables, RLS policies, and the `supabase_realtime` publication.
3. Copy `.env.example` to `.env.local` and set your credentials:
   ```bash
   cp .env.example .env.local
   ```
   Fill in:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `GEMINI_API_KEY`
   - `SESSION_SECRET` (random 32+ char string in production)
   - `GATEWAY_TOKENS` (`GW-01:<secret>`, used by the LoRa bridge)
4. Start the server (`npm run dev`). On the first request, `ensureSeeded()` in `src/lib/store.ts` detects an empty `sites` table and seeds Supabase automatically (`store.kind === "supabase"`).

---

## Deploy (Vercel)

1. Supabase: run `supabase/schema.sql` once in the SQL Editor. Copy the **service role / secret key** (Project Settings → API). Without `SUPABASE_SERVICE_ROLE_KEY` the server uses an in-memory store, and data is lost on every cold start.
2. Vercel → New Project → import this repository. Framework: Next.js (no changes).
3. Environment variables (Production): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `GEMINI_API_KEY`, `SESSION_SECRET`, `GATEWAY_TOKENS`, `CRON_SECRET`. Optional: `KAYA_API_URL`, `KAYA_API_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`.
4. Deploy. Open `https://<app>.vercel.app/login` and sign in as admin. The first request seeds the sample site.
5. MCP endpoint for Kaya Amber: `https://<app>.vercel.app/api/mcp`.
6. Phone app: on the sign-in screen tap **Server** and enter `https://<app>.vercel.app`. Or build the APK with the URL built in:
   ```bash
   VITE_TRANA_SERVER=https://<app>.vercel.app npm run mobile:build
   ```
7. Change the demo passwords before you share the link (`/admin` or the `users` table).

Demo accounts (sample data): admin `admin@trana.site` / `trana-admin`; foremen `foreman.b@trana.site`, `foreman.a@trana.site` / `trana-foreman`.

## Local Development

```bash
npm install
npm run dev          # http://localhost:3000 (or npm run dev -- -p 3001)
npx tsc --noEmit && npm run lint
```

### Android Companion Build & Install (USB debugging)
```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
npm run mobile:build
adb reverse tcp:3001 tcp:3001   # or tcp:3000 when running on port 3000
npm run mobile:install
```

---

## Project Layout

```text
src/
├── app/
│   ├── page.tsx                  Overview dashboard
│   ├── login/page.tsx            Admin / foreman sign-in
│   ├── chat/page.tsx             Gemini chat + recommendations + horizontal Kaya MCP console
│   ├── analytics/page.tsx        Money saved tabs + relationship graph + real-time voice panel
│   ├── mail/page.tsx             Vendor off-hire / dispute / complaint drafts & sent log
│   ├── documents/page.tsx        Drag-and-drop upload, search, clause extraction & Gemini feed
│   ├── admin/page.tsx            Admin operations, LoRa base station & observability logs
│   ├── app/page.tsx              Web companion view
│   └── api/                      REST, Auth, MCP, Amber, Kaya, Foreman & Document APIs
├── components/
│   ├── trana/                    Web dashboard & tab components
│   ├── companion/                Shared React voice companion screens
│   └── ui/                       shadcn / Radix primitives
├── lib/
│   ├── engine.ts                 Deterministic financial & fleet decision engine
│   ├── llm.ts                    Gemini 3.8 Flash / 3.5 Flash Lite extraction, compare & chat agent
│   ├── foreman.ts & foremen.ts   Voice, form-scan & photo processing + foreman roster
│   ├── lora.ts                   LoRa line format (TR1|…) parser
│   ├── documents.ts & clauses.ts Document clause extraction, search & Gemini recommendation feeding
│   ├── kaya.ts                   Kaya API pipeline client (placeholder + live mode)
│   ├── mcp.ts                    MCP Streamable HTTP tool server
│   ├── store.ts & seed.ts        Supabase JSONB store + MemoryStore fallback + initial seed
│   └── session.ts & auth.ts      HMAC cookie auth & session guards
mobile/ & android/                Capacitor 8 Vite bundle & Android Gradle project
scripts/lora-bridge.mjs           PM laptop: LoRa receiver (USB serial) → /api/lora
docs/LORA.md                      LoRa wiring, line format and reference firmware
supabase/schema.sql               24-table Postgres schema, RLS & Realtime setup
```
