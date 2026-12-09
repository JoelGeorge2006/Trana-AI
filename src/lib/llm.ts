/**
 * AI layer — Google Gemini (free tier by default; GEMINI_API_KEY).
 * Gemini does document understanding, photo and audio reading, translation and
 * drafting. It never produces the rupee figures: those come from the engine.
 */
import { GoogleGenAI, type Content, type Part } from "@google/genai";
import { getStore } from "./store";
import type { ContractField, ContractKey } from "./types";
import { uid } from "./util";

export const MODELS = {
  reason: "gemini-3.8-flash", // contracts, invoices, schedules, clauses, chat agent, drafting
  fast: "gemini-3.5-flash-lite", // photos, audio transcription, translation, intent parsing
} as const;

// USD per 1M tokens [input, output], paid Standard tier (free tier costs $0, with rate limits).
const PRICE: Record<string, [number, number]> = {
  "gemini-3.8-flash": [0.75, 3.75],
  "gemini-3.5-flash-lite": [0.3, 2.5],
};

export const llmConfigured = () => !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
export class LlmError extends Error {}

let _client: GoogleGenAI | null = null;
const client = () => (_client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY }));

async function logCall(purpose: string, model: string, t0: number, ok: boolean, inTok = 0, outTok = 0, error?: string) {
  const p = PRICE[model] ?? [0, 0];
  await getStore().insert("llm_calls", {
    id: uid("llm_"), purpose, model, input_tokens: inTok, output_tokens: outTok,
    cost_usd: (inTok * p[0] + outTok * p[1]) / 1e6, ms: Date.now() - t0, ok, error, created_at: new Date().toISOString(),
  });
}

function explain(e: unknown) {
  const m = String((e as Error)?.message ?? e);
  if (/API key|permission|401|403/i.test(m)) return "Gemini rejected the API key";
  if (/429|quota|rate/i.test(m)) return "Gemini free-tier rate limit reached; try again in a minute";
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(m)) return "Gemini model is temporarily busy; retrying fallback model failed";
  return `Gemini error: ${m.slice(0, 200)}`;
}

const isTransient = (e: unknown) => /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|abort|timed? ?out/i.test(String((e as Error)?.message ?? e) + String((e as Error)?.name ?? ""));
/** Per-call time limit, so a slow or rate-limited call falls back instead of hanging the serverless function. */
/**
 * Circuit breaker: when gemini-3.8-flash answers "503 high demand" (or times out), skip it for 2 minutes
 * and go straight to gemini-3.5-flash-lite, instead of making every request wait for the same failure.
 */
let reasonDownUntil = 0;
const reasonDown = () => Date.now() < reasonDownUntil;
const markReasonDown = (m: string, e: unknown) => { if (m === MODELS.reason && isTransient(e)) reasonDownUntil = Date.now() + 120_000; };
const callLimit = (model: string, reasonMs = 25_000) => AbortSignal.timeout(model === MODELS.reason ? reasonMs : 20_000);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One JSON call with a schema (with automatic fallback to fast model on transient 503/429). */
async function callJSON<T>(opts: { purpose: string; model: string; system: string; parts: Part[]; schema: Record<string, unknown>; reasonMs?: number; retryFast?: boolean }): Promise<{ data: T; model: string }> {
  if (!llmConfigured()) throw new LlmError("GEMINI_API_KEY is not set. Trana AI will not guess; the item goes to a person.");
  const candidates = opts.model === MODELS.reason ? (reasonDown() ? [MODELS.fast] : [MODELS.reason, MODELS.fast])
    // Voice path: Flash-Lite, Flash-Lite again after a short pause, then 3.8 Flash (free-tier "busy" errors are brief).
    : opts.retryFast ? [MODELS.fast, MODELS.fast, ...(reasonDown() ? [] : [MODELS.reason])]
      : [opts.model];
  let attempt = 0;
  let lastErr: unknown = null;
  for (const m of candidates) {
    if (attempt++ > 0 && m === MODELS.fast) await wait(800);
    const t0 = Date.now();
    try {
      const res = await client().models.generateContent({
        model: m,
        contents: [{ role: "user", parts: opts.parts }],
        config: { systemInstruction: opts.system, responseMimeType: "application/json", responseJsonSchema: opts.schema, abortSignal: callLimit(m, opts.reasonMs) },
      });
      const u = res.usageMetadata;
      await logCall(opts.purpose, m, t0, true, u?.promptTokenCount ?? 0, u?.candidatesTokenCount ?? 0);
      const text = res.text;
      if (!text) throw new LlmError("Gemini returned no text");
      return { data: JSON.parse(text) as T, model: m };
    } catch (e) {
      lastErr = e;
      if (e instanceof LlmError) throw e;
      const msg = e instanceof SyntaxError ? "Gemini returned invalid JSON" : explain(e);
      await logCall(opts.purpose, m, t0, false, 0, 0, msg);
      markReasonDown(m, e);
      if (isTransient(e) && m !== candidates[candidates.length - 1]) continue;
      throw new LlmError(msg);
    }
  }
  throw new LlmError(explain(lastErr));
}

export type DocInput = { text: string } | { pdf_base64: string };
const docPart = (d: DocInput): Part => ("text" in d ? { text: `DOCUMENT:\n${d.text}` } : { inlineData: { mimeType: "application/pdf", data: d.pdf_base64 } });

const NUM_OR_NULL = { type: ["number", "null"] };
const STR_OR_NULL = { type: ["string", "null"] };

// ------------------------------------------------------------------ contracts
const CONTRACT_KEYS: ContractKey[] = ["rate_per_cycle", "cycle_days", "min_hire_days", "notice_days", "mob_demob", "hour_cap", "extra_hour_rate"];

export async function extractContract(doc: DocInput, title: string) {
  const schema = {
    type: "object", required: ["fields", "notes"],
    properties: {
      notes: { type: "string" },
      fields: { type: "array", items: { type: "object", required: ["key", "value", "unit", "clause", "quote", "confidence"], properties: {
        key: { type: "string", enum: CONTRACT_KEYS }, value: NUM_OR_NULL, unit: { type: "string" }, clause: { type: "string" }, quote: { type: "string" }, confidence: { type: "number" },
      } } },
    },
  };
  const { data, model } = await callJSON<{ fields: Omit<ContractField, "source">[]; notes: string }>({
    purpose: `extract_contract ${title}`, model: MODELS.reason, schema,
    system:
      "You extract equipment-rental contract terms for a construction site's off-hire agent. Return one entry per key: " +
      "rate_per_cycle (INR per hire period), cycle_days, min_hire_days, notice_days, mob_demob (INR delivery + collection), hour_cap (running hours per period), extra_hour_rate (INR per extra hour). " +
      "`quote` is the full sentence copied verbatim from the document; `clause` is its number. If a term is absent or unclear, value is null, quote is empty and confidence is below 0.5. Never infer a number that is not written. confidence is your probability (0–1) that the value is right.",
    parts: [docPart(doc), { text: "Extract the rental terms." }],
  });
  const text = "text" in doc ? doc.text : null;
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const fields: ContractField[] = CONTRACT_KEYS.map((k) => {
    const f = data.fields.find((x) => x.key === k);
    if (!f) return { key: k, value: null, unit: "", clause: "", quote: "", confidence: 0.3, source: model, verified_quote: false };
    const verified = text ? f.quote !== "" && norm(text).includes(norm(f.quote)) : undefined;
    const conf = f.value != null && verified === false ? Math.min(f.confidence, 0.6) : f.confidence;
    return { ...f, confidence: Math.round(conf * 100) / 100, source: model, verified_quote: verified };
  });
  for (const f of fields) if ((f.key === "hour_cap" || f.key === "extra_hour_rate" || f.key === "min_hire_days") && f.value == null) f.confidence = Math.max(f.confidence, 0.9);
  return { fields, notes: data.notes, model };
}

// ------------------------------------------------------------------ invoices
export interface ExtractedInvoice {
  number: string; issued: string | null; notes: string;
  lines: { line_no: number; raw_ref: string; machine_id: string | null; description: string; billed_from: string; billed_to: string; billed_days: number; billed_hours: number | null; meter_start: number | null; meter_end: number | null; amount: number; match_confidence: number }[];
}
export async function extractInvoice(doc: DocInput, fleetIds: string[]) {
  const line = { type: "object", required: ["line_no", "raw_ref", "machine_id", "description", "billed_from", "billed_to", "billed_days", "billed_hours", "meter_start", "meter_end", "amount", "match_confidence"], properties: {
    line_no: { type: "integer" }, raw_ref: { type: "string" }, machine_id: STR_OR_NULL, description: { type: "string" }, billed_from: { type: "string" }, billed_to: { type: "string" },
    billed_days: { type: "number" }, billed_hours: NUM_OR_NULL, meter_start: NUM_OR_NULL, meter_end: NUM_OR_NULL, amount: { type: "number" }, match_confidence: { type: "number" },
  } };
  const { data, model } = await callJSON<ExtractedInvoice>({
    purpose: "extract_invoice", model: MODELS.reason,
    schema: { type: "object", required: ["number", "issued", "lines", "notes"], properties: { number: { type: "string" }, issued: STR_OR_NULL, notes: { type: "string" }, lines: { type: "array", items: line } } },
    system: `You read equipment-rental invoices. Extract every billed line; dates as YYYY-MM-DD. Match a line to one of these fleet IDs only if the invoice clearly names it: ${fleetIds.join(", ")}. Otherwise machine_id is null. Do not guess.`,
    parts: [docPart(doc), { text: "Extract the invoice." }],
  });
  for (const l of data.lines) if (l.machine_id && !fleetIds.includes(l.machine_id)) l.machine_id = null;
  return { ...data, model };
}

// ------------------------------------------------------------------ schedule
export interface ExtractedActivity { activity_id: string; name: string; zone: string | null; equipment_type: string | null; qty: number; start: string; end: string; float_days: number; slip_days: number; assigned: string[]; source_row: string; confidence: number }
export async function extractSchedule(doc: DocInput, zones: { id: string; name: string }[], fleetIds: string[]) {
  const act = { type: "object", required: ["activity_id", "name", "zone", "equipment_type", "qty", "start", "end", "float_days", "slip_days", "assigned", "source_row", "confidence"], properties: {
    activity_id: { type: "string" }, name: { type: "string" }, zone: STR_OR_NULL, equipment_type: { type: ["string", "null"], enum: ["scissor_lift", "boom_lift", "dg_set", "compressor", "lighting_tower", null] },
    qty: { type: "integer" }, start: { type: "string" }, end: { type: "string" }, float_days: { type: "number" }, slip_days: { type: "number" }, assigned: { type: "array", items: { type: "string" } }, source_row: { type: "string" }, confidence: { type: "number" },
  } };
  const { data, model } = await callJSON<{ activities: ExtractedActivity[]; notes: string }>({
    purpose: "extract_schedule", model: MODELS.reason,
    schema: { type: "object", required: ["activities", "notes"], properties: { notes: { type: "string" }, activities: { type: "array", items: act } } },
    system: `You read construction programme exports. Return only activities that need rented equipment. zone must be one of: ${zones.map((z) => `${z.id} (${z.name})`).join(", ")} or null. assigned may contain only: ${fleetIds.join(", ")}. Dates YYYY-MM-DD. Never invent activities.`,
    parts: [docPart(doc), { text: "Extract equipment-needing activities." }],
  });
  return { ...data, model };
}

// ------------------------------------------------------------------ document clauses
export interface Clause { number: string; heading: string; text: string; page: number | null; topic: string }
export async function splitClauses(doc: DocInput, title: string) {
  const { data, model } = await callJSON<{ kind: string; clauses: Clause[] }>({
    purpose: `split_clauses ${title}`, model: MODELS.reason,
    schema: { type: "object", required: ["kind", "clauses"], properties: {
      kind: { type: "string", enum: ["contract", "spec_sheet", "invoice", "schedule", "other"] },
      clauses: { type: "array", items: { type: "object", required: ["number", "heading", "text", "page", "topic"], properties: {
        number: { type: "string" }, heading: { type: "string" }, text: { type: "string" }, page: { type: ["integer", "null"] },
        topic: { type: "string", enum: ["rates", "hire_period", "minimum_hire", "notice", "transport", "running_hours", "specification", "damage_liability", "payment", "other"] },
      } } },
    } },
    system: "Split this construction-rental document into its numbered clauses (or logical sections if unnumbered). Copy each clause text verbatim. page is the PDF page number, or null for plain text. Do not summarise or add anything.",
    parts: [docPart(doc), { text: "Split into clauses." }],
  });
  return { ...data, model };
}

// ------------------------------------------------------------------ hour-meter photo
export async function readHourMeter(base64: string, mediaType: "image/jpeg" | "image/png" | "image/webp") {
  const { data, model } = await callJSON<{ legible: boolean; reading: number | null; reading_low: number | null; reading_high: number | null; confidence: number; notes: string }>({
    purpose: "read_hour_meter", model: MODELS.fast,
    schema: { type: "object", required: ["legible", "reading", "reading_low", "reading_high", "confidence", "notes"], properties: { legible: { type: "boolean" }, reading: NUM_OR_NULL, reading_low: NUM_OR_NULL, reading_high: NUM_OR_NULL, confidence: { type: "number" }, notes: { type: "string" } } },
    system: "You read equipment hour meters from site photos. Report total running hours (include tenths if shown). If a digit is unclear, widen reading_low/reading_high. If not legible, legible=false and reading=null. confidence is your probability that reading is exactly right.",
    parts: [{ inlineData: { mimeType: mediaType, data: base64 } }, { text: "Read this hour meter." }],
  });
  return { ...data, model };
}

// ------------------------------------------------------------------ foreman audio logs
export const LOG_TYPES = ["status_question", "offhire_confirmation", "issue_report", "spec_mismatch", "voice_note"] as const;
export type LogType = (typeof LOG_TYPES)[number];
export async function transcribeAudio(base64: string, mimeType: string, fleetIds: string[], hint?: { type?: string; machine_id?: string }) {
  const { data, model } = await callJSON<{ transcript: string; language: string; translation_en: string; type: LogType; machine_id: string | null; summary: string; confidence: number }>({
    purpose: "transcribe_audio", model: MODELS.fast,
    schema: { type: "object", required: ["transcript", "language", "translation_en", "type", "machine_id", "summary", "confidence"], properties: {
      transcript: { type: "string" }, language: { type: "string" }, translation_en: { type: "string" }, type: { type: "string", enum: [...LOG_TYPES] },
      machine_id: STR_OR_NULL, summary: { type: "string" }, confidence: { type: "number" },
    } },
    system:
      "You transcribe a construction foreman's voice log (Hindi, Hinglish or English). transcript: exactly what was said, in the original script. translation_en: plain English. " +
      `type: status_question, offhire_confirmation, issue_report (damage/breakdown), spec_mismatch (wrong model/capacity delivered) or voice_note. machine_id: one of ${fleetIds.join(", ")} if said, else null. ` +
      `summary: one short English sentence. confidence: probability the transcript is accurate.${hint?.type ? ` The foreman marked this as ${hint.type}.` : ""}${hint?.machine_id ? ` The foreman selected ${hint.machine_id}.` : ""}`,
    parts: [{ inlineData: { mimeType, data: base64 } }, { text: "Transcribe and classify this voice log." }],
  });
  if (data.machine_id && !fleetIds.includes(data.machine_id)) data.machine_id = null;
  return { ...data, model };
}

// ------------------------------------------------------------------ drafting + speech helpers
export async function draftEmail(kind: "offhire" | "dispute" | "complaint", facts: Record<string, unknown>) {
  const { data, model } = await callJSON<{ subject: string; body: string }>({
    purpose: `draft_${kind}_email`, model: MODELS.reason,
    schema: { type: "object", required: ["subject", "body"], properties: { subject: { type: "string" }, body: { type: "string" } } },
    system: "You draft short, firm, polite emails from a construction site's plant desk to an equipment rental company. Use ONLY the given facts; every number, date and clause must appear in the facts. Cite clause numbers. Mention the attachment. Sign off 'Plant Desk, Sample Site (sent via Trana AI)'. Plain text, under 180 words.",
    parts: [{ text: `Draft a ${kind === "offhire" ? "off-hire notice" : kind === "dispute" ? "invoice dispute" : "complaint about the delivered machine"} from these facts:\n${JSON.stringify(facts, null, 2)}` }],
  });
  return { ...data, model };
}

const translateCache = new Map<string, string>();
export async function translateSpeech(text: string, to: "en" | "hi") {
  const key = `${to}:${text}`;
  const hit = translateCache.get(key);
  if (hit) return { translation: hit, model: "cache" };
  const { data, model } = await callJSON<{ translation: string }>({
    purpose: "translate_speech", model: MODELS.fast,
    schema: { type: "object", required: ["translation"], properties: { translation: { type: "string" } } },
    system: to === "en" ? "Translate construction-site speech from Hindi or Hinglish into plain English. Keep machine IDs exactly." : "Translate construction-site speech from English into simple Hindi (Devanagari). Keep machine IDs in Latin letters.",
    parts: [{ text }],
  });
  if (translateCache.size > 500) translateCache.clear();
  translateCache.set(key, data.translation);
  return { translation: data.translation, model };
}

export async function parseRequest(text: string, fleet: string[], invoices: string[]) {
  return callJSON<{ intent: "status" | "summary" | "dispute" | "confirm" | "cancel" | "help" | "unknown"; machine_id: string | null; invoice_id: string | null }>({
    purpose: "parse_voice_request", model: MODELS.fast,
    schema: { type: "object", required: ["intent", "machine_id", "invoice_id"], properties: { intent: { type: "string", enum: ["status", "summary", "dispute", "confirm", "cancel", "help", "unknown"] }, machine_id: STR_OR_NULL, invoice_id: STR_OR_NULL } },
    system: `Map a foreman's spoken request (Hindi, Hinglish or English) to one intent. machine_id must be one of: ${fleet.join(", ")} or null. invoice_id one of: ${invoices.join(", ")} or null. Never guess an ID that was not said.`,
    parts: [{ text }],
  });
}

// ------------------------------------------------------------------ chat agent (function calling)
export interface AgentTool { name: string; description: string; parameters: Record<string, unknown>; run: (args: Record<string, unknown>) => Promise<unknown> }
export interface AgentStep { tool: string; args: Record<string, unknown>; result: unknown; ms: number }

/** Gemini agent loop: the model calls tools until it can answer. Falls back to fast model on transient 503/429. */
export async function runAgent(system: string, history: Content[], tools: AgentTool[], maxSteps = 6) {
  if (!llmConfigured()) throw new LlmError("GEMINI_API_KEY is not set.");
  const contents: Content[] = [...history];
  const steps: AgentStep[] = [];
  const decl = tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters }));
  let activeModel: string = MODELS.reason;
  for (let i = 0; i < maxSteps; i++) {
    let res;
    const tryModels = activeModel === MODELS.reason && !reasonDown() ? [MODELS.reason, MODELS.fast, MODELS.fast] : [MODELS.fast, MODELS.fast];
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < tryModels.length; attempt++) {
      const m = tryModels[attempt];
      const t0 = Date.now();
      try {
        res = await client().models.generateContent({ model: m, contents, config: { systemInstruction: system, tools: [{ functionDeclarations: decl }], abortSignal: callLimit(m) } });
        activeModel = m;
        const u = res.usageMetadata;
        await logCall("chat_agent", m, t0, true, u?.promptTokenCount ?? 0, u?.candidatesTokenCount ?? 0);
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        await logCall("chat_agent", m, t0, false, 0, 0, explain(e));
        markReasonDown(m, e);
        if (!isTransient(e)) throw new LlmError(explain(e));
        if (attempt > 0) await wait(600);
      }
    }
    if (!res || lastErr) throw new LlmError(explain(lastErr));
    const calls = res.functionCalls ?? [];
    const modelContent = res.candidates?.[0]?.content;
    if (!calls.length) return { text: res.text ?? "", steps, model: activeModel };
    if (modelContent) contents.push(modelContent);
    const responses: Part[] = [];
    for (const c of calls) {
      const tool = tools.find((t) => t.name === c.name);
      const s0 = Date.now();
      const result = tool ? await tool.run((c.args ?? {}) as Record<string, unknown>).catch((e) => ({ error: String(e?.message ?? e) })) : { error: `Unknown tool ${c.name}` };
      steps.push({ tool: c.name ?? "?", args: (c.args ?? {}) as Record<string, unknown>, result, ms: Date.now() - s0 });
      responses.push({ functionResponse: { name: c.name, response: { output: result } } });
    }
    contents.push({ role: "user", parts: responses });
  }
  return { text: "I stopped after several tool calls without a final answer. Please narrow the question.", steps, model: activeModel };
}

// ------------------------------------------------------------------ foreman voice + form → clause comparison
export interface ForemanAnalysis {
  transcript: string;
  language: string;
  translation_en: string;
  summary: string;
  type: LogType;
  machine_id: string | null;
  extracted_points: { key: string; value: string }[];
  compared_clauses: { doc_title: string; clause: string; page: number | null; quote: string }[];
  comparison_summary: string;
  recommendation: string;
  reply_hi: string;
  reply_en: string;
  /** Spoken confirmation in the same language the foreman used. */
  reply_local: string;
  /** BCP-47 code of reply_local, for text-to-speech (for example hi-IN, ta-IN, en-IN). */
  reply_lang: string;
  /** English subtitle for reply_local. */
  reply_local_en: string;
  /** Machine whose photo the reply asks for (QR + meter), or null. */
  evidence_machine_id: string | null;
  action: "offhire" | "dispute" | "hold_payment" | "replace_spec" | "move" | "keep" | "review";
  confidence: number;
  /** One entry per machine the foreman talked about (a report can cover several machines). */
  machine_updates: MachineUpdate[];
}

export interface MachineUpdate {
  machine_id: string;
  type: LogType;
  summary: string;
  extracted_points: { key: string; value: string }[];
  compared_clauses: { doc_title: string; clause: string; page: number | null; quote: string }[];
  comparison_summary: string;
  recommendation: string;
  action: ForemanAnalysis["action"];
  confidence: number;
  /** Days the foreman says it has stood idle or off ("today" = 1, "three days" = 3); null if not idle. */
  idle_days: number | null;
}

export async function analyzeForemanWithClauses(input: {
  text?: string;
  audio?: { base64: string; mimeType: string };
  /** A photo: a scanned paper form, or a picture of the machine. */
  image?: { base64: string; mimeType: string; kind: "form_scan" | "photo" };
  form?: Record<string, unknown>;
  lang?: string;
  machines: { id: string; label: string; type: string; zone_id: string }[];
  clauses: { doc_title: string; number: string; heading: string; text: string; page: number | null; topic: string; machine_id?: string }[];
}) {
  const fleetIds = input.machines.map((m) => m.id);
  const parts: Part[] = [];
  if (input.audio) parts.push({ inlineData: { mimeType: input.audio.mimeType, data: input.audio.base64 } });
  if (input.image) parts.push({ inlineData: { mimeType: input.image.mimeType, data: input.image.base64 } });
  parts.push({
    text: JSON.stringify({
      image_kind: input.image?.kind ?? null,
      phone_language: input.lang ?? null,
      foreman_voice_text: input.text ?? "",
      form_inputs: input.form ?? {},
      fleet: input.machines,
      signed_clauses: input.clauses.slice(0, 80),
    }),
  });
  const schema = {
    type: "object",
    required: [
      "transcript", "language", "translation_en", "summary", "type", "machine_id",
      "extracted_points", "compared_clauses", "comparison_summary", "recommendation",
      "reply_hi", "reply_en", "reply_local", "reply_lang", "reply_local_en", "evidence_machine_id", "action", "confidence", "machine_updates",
    ],
    properties: {
      transcript: { type: "string" },
      language: { type: "string" },
      translation_en: { type: "string" },
      summary: { type: "string" },
      type: { type: "string", enum: [...LOG_TYPES] },
      machine_id: STR_OR_NULL,
      extracted_points: {
        type: "array",
        items: { type: "object", required: ["key", "value"], properties: { key: { type: "string" }, value: { type: "string" } } },
      },
      compared_clauses: {
        type: "array",
        items: {
          type: "object",
          required: ["doc_title", "clause", "page", "quote"],
          properties: { doc_title: { type: "string" }, clause: { type: "string" }, page: { type: ["integer", "null"] }, quote: { type: "string" } },
        },
      },
      comparison_summary: { type: "string" },
      recommendation: { type: "string" },
      reply_hi: { type: "string" },
      reply_en: { type: "string" },
      reply_local: { type: "string" },
      reply_lang: { type: "string" },
      reply_local_en: { type: "string" },
      evidence_machine_id: { type: ["string", "null"] },
      action: { type: "string", enum: ["offhire", "dispute", "hold_payment", "replace_spec", "move", "keep", "review"] },
      confidence: { type: "number" },
      machine_updates: {
        type: "array",
        items: {
          type: "object",
          required: ["machine_id", "type", "summary", "extracted_points", "compared_clauses", "comparison_summary", "recommendation", "action", "confidence", "idle_days"],
          properties: {
            machine_id: { type: "string", enum: fleetIds },
            type: { type: "string", enum: [...LOG_TYPES] },
            summary: { type: "string" },
            extracted_points: {
              type: "array",
              items: { type: "object", required: ["key", "value"], properties: { key: { type: "string" }, value: { type: "string" } } },
            },
            compared_clauses: {
              type: "array",
              items: {
                type: "object",
                required: ["doc_title", "clause", "page", "quote"],
                properties: { doc_title: { type: "string" }, clause: { type: "string" }, page: { type: ["integer", "null"] }, quote: { type: "string" } },
              },
            },
            comparison_summary: { type: "string" },
            recommendation: { type: "string" },
            action: { type: "string", enum: ["offhire", "dispute", "hold_payment", "replace_spec", "move", "keep", "review"] },
            confidence: { type: "number" },
            idle_days: { type: ["number", "null"] },
          },
        },
      },
    },
  };
  const { data, model } = await callJSON<ForemanAnalysis>({
    purpose: "foreman_clause_compare",
    model: MODELS.fast, // a person is waiting for the spoken reply: Flash-Lite is the faster model (median 5.6 s, docs/ai-cost-latency.json)
    retryFast: true,
    reasonMs: 10_000,
    schema,
    system:
      "You process construction foreman inputs (voice in any language: Hindi, Hinglish, English, Bengali, Tamil, Telugu, Marathi, etc., plus optional form fields). " +
      "1) Extract structured data points (machine, stopped working, specification changes/mismatch, damage, hours/meter, reason). " +
      "2) Compare those extracted data points and form inputs directly against the provided signed_clauses (monthly rate, rental period, notice days, delivery & pickup fees, running hours, specification, damage terms). " +
      "3) Cite the exact compared_clauses verbatim from signed_clauses (doc_title, clause number, page, quote). If no clause matches, leave compared_clauses empty and say so. " +
      "4) Write comparison_summary and recommendation in plain, everyday English (no legal or commercial jargon like 'mobilisation', 'demobilisation', 'pro-rated', or 're-hire'), always using the machine's full name and ID (for example, '10 m Scissor Lift (SL-07)'). Also give short spoken confirmations in Hinglish/Hindi (reply_hi) and English (reply_en). " +
      "5) reply_local: a calm, short spoken reply in the SAME language the foreman used, written in that language's own script so text-to-speech reads it well (Hindi and Hinglish in Devanagari, Tamil in Tamil script, English in English). " +
      "Form: 'Noted.' and then ONE short, polite instruction asking for the one photo that best settles the money question: prefer the hour meter of a machine reported idle or standing (its meter proves it was not used, which settles the hire bill; scan its QR sticker first; when several are idle or off, choose the one idle for the longest stated period, so 'standing for three days' beats 'off today'); only if nothing is idle, ask for the damage or nameplate of a broken or wrong-spec machine. Call the machine by its everyday name (lift, generator, compressor, boom lift), not its ID. Do not recap the data points; the screen shows them. " +
      "Hindi example: 'नोट कर लिया। लिफ़्ट का QR स्कैन करके मीटर की फ़ोटो भेज दीजिए।'. If no photo would help, say only 'Noted. Sent to the project manager.' in that language. " +
      "If an image was sent (image_kind set), do not ask for another photo; confirm in one sentence what was read. Never claim a repair, payment or off-hire is done. " +
      "reply_local_en: the exact English translation of reply_local (shown as a subtitle). evidence_machine_id: the fleet id of the machine whose photo reply_local asks for, or null. " +
      "reply_lang: the BCP-47 code of reply_local with -IN region (for example ta-IN, hi-IN, en-IN). If there is no speech, use phone_language. " +
      "The transcript may come from an on-device Hindi speech model that writes English words and machine IDs in Devanagari, sometimes misspelt ('डीजी ज़ीरो टू' or 'जेन ड ज़ीरो टू' = DG-02, 'सिजर लि' = scissor lift, 'ज़ोन ब' = Zone B). Map them to the fleet. " +
      "6) If image_kind is form_scan, the image is a paper site form (log sheet, delivery challan, breakdown or handover form): read every field (machine, date, hours, meter, status, remarks, signatures) into extracted_points and use it as the foreman input; transcript is the readable text of the form. " +
      "If image_kind is photo, describe only what is visible (damage, nameplate, model, capacity) as data points; do not guess what is not visible. " +
      "7) machine_updates: one entry for EACH machine the foreman mentions, with its own type, data points, compared clauses, recommendation and action. " +
      "A zone-level statement (for example 'Zone B work is finished') applies to the machines in that zone from fleet: add an update for each such machine (usually action offhire or move, citing notice and hire-period clauses), unless the foreman said something else about it. " +
      "If no machine is mentioned or implied, machine_updates is empty. The top-level machine_id, type, recommendation and action describe the most urgent update. " +
      `machine_id must be one of ${fleetIds.join(", ")} or null.`,
    parts,
  });
  if (data.machine_id && !fleetIds.includes(data.machine_id)) data.machine_id = null;
  if (data.evidence_machine_id && !fleetIds.includes(data.evidence_machine_id)) data.evidence_machine_id = null;
  data.machine_updates = (data.machine_updates ?? []).filter((u, i, a) => fleetIds.includes(u.machine_id) && a.findIndex((x) => x.machine_id === u.machine_id) === i);
  return { ...data, model };
}

export interface DocumentClauseSummary {
  key_points: { label: string; value: string; clause: string }[];
  machine_id: string | null;
  foreman_name: string;
  foreman_input: string;
  comparison_summary: string;
  recommendation: string;
  action: "offhire" | "dispute" | "hold_payment" | "replace_spec" | "move" | "keep" | "review";
  compared_clauses: { doc_title: string; clause: string; page: number | null; quote: string }[];
  confidence: number;
}

/** Feed extracted document clauses + foreman voice logs into Gemini to produce an actionable site recommendation. */
export async function analyzeClausesForRecommendation(input: {
  docTitle: string;
  machineId?: string;
  clauses: { doc_title: string; number: string; heading: string; text: string; page: number | null; topic: string }[];
  voiceLogs: { id: string; foreman_id: string; foreman_name: string; machine_id: string | null; zone_id: string; translation_en: string; transcript: string }[];
  machines: { id: string; label: string; zone_id: string }[];
}) {
  const fleetIds = input.machines.map((m) => m.id);
  const { data, model } = await callJSON<DocumentClauseSummary>({
    purpose: `doc_to_gemini ${input.docTitle}`,
    model: MODELS.reason,
    schema: {
      type: "object",
      required: ["key_points", "machine_id", "foreman_name", "foreman_input", "comparison_summary", "recommendation", "action", "compared_clauses", "confidence"],
      properties: {
        key_points: {
          type: "array",
          items: { type: "object", required: ["label", "value", "clause"], properties: { label: { type: "string" }, value: { type: "string" }, clause: { type: "string" } } },
        },
        machine_id: STR_OR_NULL,
        foreman_name: { type: "string" },
        foreman_input: { type: "string" },
        comparison_summary: { type: "string" },
        recommendation: { type: "string" },
        action: { type: "string", enum: ["offhire", "dispute", "hold_payment", "replace_spec", "move", "keep", "review"] },
        compared_clauses: {
          type: "array",
          items: {
            type: "object",
            required: ["doc_title", "clause", "page", "quote"],
            properties: { doc_title: { type: "string" }, clause: { type: "string" }, page: { type: ["integer", "null"] }, quote: { type: "string" } },
          },
        },
        confidence: { type: "number" },
      },
    },
    system:
      "You extract the 3-5 most important commercial/operational terms from rental contract clauses (notice period, monthly rate, hour cap, extra-hour charge, delivery/pickup fee, specification) as key_points, " +
      "and compare them directly against the provided foreman voice updates. Write plain, everyday English (no heavy legal/commercial jargon) using full machine names + IDs and real foreman names. " +
      `machine_id must be one of ${fleetIds.join(", ")} or null. Cite exact clauses from the document in compared_clauses.`,
    parts: [{
      text: JSON.stringify({
        document_title: input.docTitle,
        linked_machine_id: input.machineId ?? null,
        clauses: input.clauses.slice(0, 40),
        recent_foreman_voice_logs: input.voiceLogs.slice(0, 12),
        machines: input.machines,
      }),
    }],
  });
  if (data.machine_id && !fleetIds.includes(data.machine_id)) data.machine_id = input.machineId ?? null;
  return { ...data, model };
}
