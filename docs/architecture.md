# Architecture

[← Back to the README](../README.md)

## What Trana AI does

Trana AI is built as an **MCP agent for Kaya's Amber**. Amber, Kaya AI's procurement agent, connects to `/api/mcp` and calls Trana AI's eight tools to get off-hire, move and dispute decisions with confidence scores and cited contract clauses. The website and phone app produce the evidence those tools return.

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

## System architecture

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

## Technology stack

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

## AI models

| Where | Task | Model |
|---|---|---|
| Server | Compare foreman data points with signed clauses, split multi-machine reports, write the reply in the foreman's language (`foreman_clause_compare`). A person is waiting for the spoken reply, so this uses the faster model (median 5.6 s measured, see [cost and speed](how-the-ai-works.md#f-cost-and-speed-measured)) | **gemini-3.5-flash-lite** |
| Server | Read scanned paper forms and machine photos (same call, image input) | **gemini-3.5-flash-lite** |
| Server | Split uploaded documents into clauses, extract contract, invoice and schedule terms | **gemini-3.8-flash** |
| Server | Chat agent with MCP tools (`/chat`), vendor email drafts | **gemini-3.8-flash** |
| Server | Audio transcription, translation, intent parsing, hour-meter photo reading; fallback when 3.8 Flash is busy (503 / 429) | **gemini-3.5-flash-lite** |
| Phone | Wake phrase "Hey Trana" and Hindi speech-to-text, continuously, offline | **AI4Bharat IndicConformer** (Hindi, CTC, int8) with **Silero VAD v5**, through sherpa-onnx, on the device ([`TranaEarsPlugin.kt`](../android/app/src/main/java/ai/trana/companion/TranaEarsPlugin.kt)) |
| Phone | Speech-to-text for the other 8 languages, and in the web app | Android `SpeechRecognizer` / browser speech recognition |
| Phone | Spoken replies (rate 0.88, slightly lower pitch; Google neural voice when online, on-device voice offline) | Android `TextToSpeech` |
| Phone | QR sticker reading | Google ML Kit code scanner |
| Server | Rupee figures, idle time, notice deadlines, hire periods, invoice checks | **No model.** Fixed rules in `src/lib/engine.ts` |

When gemini-3.8-flash returns "503 high demand" or times out, the server uses gemini-3.5-flash-lite for the next 2 minutes instead of waiting on it again.

Every Gemini call is logged to the `llm_calls` table with the model, token counts, time and an estimated cost. The **Admin → AI models, cost and speed** panel shows them.


---

## External services

| Service | Purpose | Without it |
|---|---|---|
| Google Gemini API | Reading, comparing, drafting, chat | Rules-only answers; foreman reports are stored with a rule-based type and reply |
| Supabase | Persistent database and browser Realtime | In-memory store (data resets on restart) |
| Kaya API | Receives verified recommendations | Placeholder mode: payloads are logged, not sent |
| Resend | Sends approved vendor emails | Emails are marked "approved" and can be downloaded |
| Vercel Cron | Daily retry of agent runs left pending | Use **Admin → Resume pending agent runs** |

> **Gemini free tier:** Google may use prompts and responses sent on the free tier to improve its products. Use a paid key for real contracts and site data.


---

## Components in detail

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
- **Always listening for "Hey Trana"** while the app is open. In Hindi this runs on the phone with **AI4Bharat IndicConformer**: one microphone stream, no system beeps, no network needed, muted while Trana speaks. The model writes the name inconsistently ("हेप राना", "हे ट्रैनर", "य ट्रैनर"), so [`wake.ts`](../src/components/companion/wake.ts) matches measured spellings and rejects look-alikes ("पुराना", "आज ही जाना है").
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

