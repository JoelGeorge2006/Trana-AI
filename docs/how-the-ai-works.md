# How the AI works

[← Back to the README](../README.md)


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
  CONF --> MCP["POST api/mcp<br/>8 tools, JSON-RPC 2.0"]
  MCP <--> AMBER["Kaya Amber"]
  CONF --> UI["Dashboard · Mail drafts · spoken reply"]
```

### B. How the MCP server works

| | |
|---|---|
| Endpoint | `POST /api/mcp` ([`src/app/api/mcp/route.ts`](../src/app/api/mcp/route.ts), [`src/lib/mcp.ts`](../src/lib/mcp.ts)) |
| Transport | Streamable HTTP, **stateless**, JSON responses. JSON-RPC 2.0 with batch support. Notifications get `202`. |
| Protocol versions | `2025-06-18` (default), `2025-03-26`, `2025-11-25`. The server returns the version the client asks for if it supports it. |
| Methods | `initialize`, `ping`, `tools/list`, `tools/call` |
| Server instructions | Sent in the `initialize` reply. They tell Amber which tool to call when, and to **respect `needs_review=true`**. |
| Audit trail | Every `tools/call` is saved to `mcp_calls` with the caller (`x-mcp-caller`), arguments, response and time taken. It is shown live in the dashboard. |

**The eight tools Amber can call** (seven read; only `approve_action` writes)

| Tool | Amber asks | Trana AI answers with |
|---|---|---|
| `get_foreman_recommendations` | "What have foremen reported, and what does the contract say?" | voice or form input → extracted data points → matched clauses → recommendation |
| `get_actions` | "What should I do today?" | off-hire / move / dispute / review queue, each with a ₹ savings range |
| `find_idle_equipment` | "Should I raise a PO for a new scissor lift?" | "Don't rent. Move SL-04 …", or "renting is justified" |
| `audit_invoice` | "Can I pay INV-881?" | line-by-line findings, disputed total, dispute draft (not sent) |
| `get_machine` | "Tell me everything about SL-07" | status, idle time, notice deadline, contract terms with clause quotes, voice logs |
| `search_clauses` | "What does the contract say about notice?" | document, clause number, page, verbatim text |
| `explain` | "Why should I return SL-07?" | every step behind one decision: confidence breakdown, contract terms (with quote verification), foreman inputs, rupee arithmetic, models used, human status |
| `approve_action` | "PM-01 approves this." | **the only tool that writes.** Needs `Authorization: Bearer <MCP_WRITE_TOKEN>` and a role id (`PM-01`), never a name. Records approval or dismissal; never sends an email |

Write errors are plain text that starts with a code, so an agent can react: `WRITE_DISABLED`, `WRITE_DENIED`, `BAD_ROLE`, `NOT_FOUND`, `NOT_OPEN`. Read tools stay open so any MCP client can try Trana AI without credentials.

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

All Gemini calls go through one helper, `callJSON` ([`src/lib/llm.ts`](../src/lib/llm.ts)). It sets **`responseMimeType: application/json` and a strict `responseJsonSchema`** (required fields, `enum`s, nullable numbers), so the model cannot return free text in place of data.

| Extractor | Model | Input | Structured output |
|---|---|---|---|
| `analyzeForemanWithClauses` | gemini-3.5-flash-lite (the faster model, because a person is waiting for the spoken reply; median 5.6 s measured) | audio, text, form fields, scanned form or photo, fleet list, up to 80 ranked clauses | transcript, language, `translation_en`, `extracted_points[]`, `compared_clauses[]` (verbatim), recommendation, `action` (enum of 7), `confidence`, **`machine_updates[]`** (one entry per machine mentioned), reply in the foreman's own language and script |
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
| Money, dates, hire periods, notice deadlines, invoice checks | **No ML.** Deterministic rules in [`src/lib/engine.ts`](../src/lib/engine.ts), so every ₹ figure can be reproduced |
| Delivery over poor connectivity | LoRa radio with a 200-byte line protocol. The same Gemini pipeline runs when the report reaches the base station |

**Why this split:** language models are good at reading messy human input and bad at arithmetic. Trana AI uses them only where they are strong, checks their output against the source, and does every rupee calculation with code that can be tested.


### F. Cost and speed (measured)

Measured on 9 Dec 2026 with [`scripts/measure-ai.ts`](../scripts/measure-ai.ts): live Gemini API calls on the sample site, 3 runs of 10 foreman reports, 3 voice clips, 3 contracts and 1 email draft each. Raw calls are in [`ai-cost-latency.json`](ai-cost-latency.json). Prices are the paid Standard tier in `src/lib/llm.ts` (the free tier costs $0 with rate limits).

<p align="center"><img alt="One foreman report: $0.0044, 5.6 s median" src="assets/cost-receipt.jpg" width="420"></p>

| Task | Model | Median / p90 time | Avg cost per call | Successful calls |
|---|---|---|---|---|
| Foreman report → data points → clauses → recommendation | gemini-3.5-flash-lite | 5.6 s / 10.3 s | $0.0044 | 13 |
| Voice clip transcription (server path) | gemini-3.5-flash-lite | 4.7 s / 5.7 s | $0.0004 | 7 |
| Contract term extraction | gemini-3.5-flash-lite (fallback) | 4.0 s / 10.9 s | $0.0015 | 3 |
| Vendor email draft | gemini-3.5-flash-lite (fallback) | 6.4 s | $0.0004 | 2 |
| Rupee rules for the whole site (18 machines, 3 invoices) | none: `engine.ts` | 3 ms / 4 ms | $0 | 30 |
| Hindi speech-to-text | AI4Bharat IndicConformer, on the phone | on device | $0 | n/a |

**What this means:** one spoken report costs about **$0.0044**. A site with 4 foremen sending 10 reports a day would spend about **$5 a month** on Gemini (4 × 10 × 30 × $0.0044).

**Read honestly:** the samples are small. On the measurement day Gemini returned `503 high demand` on 31 of 58 calls and timed out on 2; those are not in the table. gemini-3.8-flash failed every attempt, so contract extraction and email drafts ran on the fallback model, exactly as designed (see *Resilience* above). Run `npm run measure:ai -- --append` to add more samples.

The `explain` MCP tool returns the same breakdown (models, recent latency and cost, confidence parts) for any single decision.
