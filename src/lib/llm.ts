import Anthropic from "@anthropic-ai/sdk";
import { getStore } from "./store";
import type { ContractField, ContractKey } from "./types";
import { uid } from "./util";

export const MODELS = {
  extract: "claude-sonnet-5-5", // contracts, invoices, schedules (document understanding)
  draft: "claude-sonnet-5-5", // off-hire / dispute emails
  vision: "claude-haiku-5-5", // hour-meter photo reading
} as const;

// USD per 1M tokens [input, output] — Anthropic first-party list prices.
const PRICE: Record<string, [number, number]> = {
  "claude-sonnet-5-5": [2, 10],
  "claude-sonnet-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-opus-5-5": [4, 20],
};

export const llmConfigured = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

let _client: Anthropic | null = null;
const client = () => (_client ??= new Anthropic());

export class LlmError extends Error {}

type Content = Anthropic.Beta.BetaContentBlockParam[];

async function callJSON<T>(opts: {
  purpose: string;
  model: string;
  system: string;
  content: Content;
  schema: Record<string, unknown>;
  effort?: "low" | "medium" | "high";
}): Promise<{ data: T; model: string }> {
  if (!llmConfigured()) throw new LlmError("ANTHROPIC_API_KEY is not set — Trana AI will not guess; item routed to human review.");
  const t0 = Date.now();
  const store = getStore();
  const log = async (ok: boolean, model: string, inTok = 0, outTok = 0, error?: string) => {
    const p = PRICE[model] ?? PRICE[opts.model] ?? [0, 0];
    await store.insert("llm_calls", {
      id: uid("llm_"), purpose: opts.purpose, model, input_tokens: inTok, output_tokens: outTok,
      cost_usd: (inTok * p[0] + outTok * p[1]) / 1e6, ms: Date.now() - t0, ok, error, created_at: new Date().toISOString(),
    });
  };
  const isSonnet = opts.model.startsWith("claude-sonnet");
  try {
    const res = await client().beta.messages.create({
      model: opts.model,
      max_tokens: 16000,
      system: opts.system,
      messages: [{ role: "user", content: opts.content }],
      output_config: { effort: opts.effort ?? "medium", format: { type: "json_schema", schema: opts.schema } },
      ...(isSonnet ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    await log(res.stop_reason !== "refusal", res.model, res.usage.input_tokens, res.usage.output_tokens, res.stop_reason === "refusal" ? "refusal" : undefined);
    if (res.stop_reason === "refusal") throw new LlmError("Model declined this request; routed to human review.");
    if (res.stop_reason === "max_tokens") throw new LlmError("Model output was cut off; routed to human review.");
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return { data: JSON.parse(text) as T, model: res.model };
  } catch (e) {
    if (e instanceof LlmError) throw e;
    const msg =
      e instanceof Anthropic.AuthenticationError ? "Invalid Anthropic API key"
      : e instanceof Anthropic.RateLimitError ? "Rate limited by Anthropic API"
      : e instanceof Anthropic.APIError ? `Anthropic API error ${e.status}: ${e.message}`
      : e instanceof SyntaxError ? "Model returned invalid JSON"
      : String((e as Error)?.message ?? e);
    await log(false, opts.model, 0, 0, msg);
    throw new LlmError(msg);
  }
}

/** A document can be plain text or a base64 PDF. */
export type DocInput = { text: string } | { pdf_base64: string };
const docBlock = (d: DocInput, title: string): Anthropic.Beta.BetaContentBlockParam =>
  "text" in d
    ? { type: "document", source: { type: "text", media_type: "text/plain", data: d.text }, title }
    : { type: "document", source: { type: "base64", media_type: "application/pdf", data: d.pdf_base64 }, title };

const NUM_OR_NULL = { type: ["number", "null"] };
const STR_OR_NULL = { type: ["string", "null"] };

// ------------------------------------------------------------------ contracts
const CONTRACT_KEYS: ContractKey[] = ["rate_per_cycle", "cycle_days", "min_hire_days", "notice_days", "mob_demob", "hour_cap", "extra_hour_rate"];

export async function extractContract(doc: DocInput, title: string) {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["fields", "notes"],
    properties: {
      notes: { type: "string" },
      fields: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["key", "value", "unit", "clause", "quote", "confidence"],
          properties: {
            key: { type: "string", enum: CONTRACT_KEYS },
            value: NUM_OR_NULL,
            unit: { type: "string" },
            clause: { type: "string" },
            quote: { type: "string" },
            confidence: { type: "number" },
          },
        },
      },
    },
  };
  const { data, model } = await callJSON<{ fields: Omit<ContractField, "source">[]; notes: string }>({
    purpose: `extract_contract ${title}`,
    model: MODELS.extract,
    effort: "medium",
    system:
      "You extract equipment-rental contract terms for a construction site's off-hire agent. Return exactly one entry per key: " +
      "rate_per_cycle (INR charged per hire period), cycle_days (length of one hire period in days), min_hire_days, notice_days (off-hire notice), " +
      "mob_demob (total delivery+collection charge in INR), hour_cap (running hours included per hire period), extra_hour_rate (INR per hour above the cap). " +
      "`quote` must be copied verbatim from the document (the full sentence that states the value) and `clause` is its clause number. " +
      "If a term is absent or ambiguous, set value to null, quote to an empty string, and confidence below 0.5 — never infer a number that is not written. " +
      "confidence is your probability (0–1) that the value is correct.",
    content: [docBlock(doc, title), { type: "text", text: "Extract the rental terms." }],
    schema,
  });
  const text = "text" in doc ? doc.text : null;
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const fields: ContractField[] = CONTRACT_KEYS.map((k) => {
    const f = data.fields.find((x) => x.key === k);
    if (!f) return { key: k, value: null, unit: "", clause: "", quote: "", confidence: 0.3, source: model, verified_quote: false };
    const verified = text ? f.quote !== "" && norm(text).includes(norm(f.quote)) : undefined;
    // Value absent with high confidence is fine (e.g. no hour cap); a value whose quote can't be found is not.
    const conf = f.value != null && verified === false ? Math.min(f.confidence, 0.6) : f.confidence;
    return { ...f, confidence: Math.round(conf * 100) / 100, source: model, verified_quote: verified };
  });
  // Optional terms that are genuinely absent shouldn't block decisions.
  for (const f of fields) if ((f.key === "hour_cap" || f.key === "extra_hour_rate" || f.key === "min_hire_days") && f.value == null) f.confidence = Math.max(f.confidence, 0.9);
  return { fields, notes: data.notes, model };
}

// ------------------------------------------------------------------ invoices
export interface ExtractedInvoice {
  number: string;
  issued: string | null;
  lines: {
    line_no: number; raw_ref: string; machine_id: string | null; description: string; billed_from: string; billed_to: string;
    billed_days: number; billed_hours: number | null; meter_start: number | null; meter_end: number | null; amount: number; match_confidence: number;
  }[];
  notes: string;
}
export async function extractInvoice(doc: DocInput, fleetIds: string[]) {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["number", "issued", "lines", "notes"],
    properties: {
      number: { type: "string" },
      issued: STR_OR_NULL,
      notes: { type: "string" },
      lines: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["line_no", "raw_ref", "machine_id", "description", "billed_from", "billed_to", "billed_days", "billed_hours", "meter_start", "meter_end", "amount", "match_confidence"],
          properties: {
            line_no: { type: "integer" }, raw_ref: { type: "string" }, machine_id: STR_OR_NULL, description: { type: "string" },
            billed_from: { type: "string" }, billed_to: { type: "string" }, billed_days: { type: "number" }, billed_hours: NUM_OR_NULL,
            meter_start: NUM_OR_NULL, meter_end: NUM_OR_NULL, amount: { type: "number" }, match_confidence: { type: "number" },
          },
        },
      },
    },
  };
  const { data, model } = await callJSON<ExtractedInvoice>({
    purpose: "extract_invoice",
    model: MODELS.extract,
    system:
      "You read equipment-rental invoices for a construction site. Extract every billed line. Dates as ISO 8601 (YYYY-MM-DD). " +
      `Match each line to one of these fleet IDs only if the invoice clearly refers to it: ${fleetIds.join(", ")}. ` +
      "If no fleet ID clearly matches, set machine_id to null — do not guess. raw_ref is the asset reference exactly as printed.",
    content: [docBlock(doc, "invoice"), { type: "text", text: "Extract the invoice." }],
    schema,
  });
  for (const l of data.lines) if (l.machine_id && !fleetIds.includes(l.machine_id)) l.machine_id = null;
  return { ...data, model };
}

// ------------------------------------------------------------------ schedule
export interface ExtractedActivity {
  activity_id: string; name: string; zone: string | null; equipment_type: string | null; qty: number;
  start: string; end: string; float_days: number; slip_days: number; assigned: string[]; source_row: string; confidence: number;
}
export async function extractSchedule(doc: DocInput, zones: { id: string; name: string }[], fleetIds: string[]) {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["activities", "notes"],
    properties: {
      notes: { type: "string" },
      activities: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["activity_id", "name", "zone", "equipment_type", "qty", "start", "end", "float_days", "slip_days", "assigned", "source_row", "confidence"],
          properties: {
            activity_id: { type: "string" }, name: { type: "string" }, zone: STR_OR_NULL,
            equipment_type: { type: ["string", "null"], enum: ["scissor_lift", "boom_lift", "dg_set", "compressor", "lighting_tower", null] },
            qty: { type: "integer" }, start: { type: "string" }, end: { type: "string" }, float_days: { type: "number" },
            slip_days: { type: "number" }, assigned: { type: "array", items: { type: "string" } }, source_row: { type: "string" },
            confidence: { type: "number" },
          },
        },
      },
    },
  };
  const { data, model } = await callJSON<{ activities: ExtractedActivity[]; notes: string }>({
    purpose: "extract_schedule",
    model: MODELS.extract,
    system:
      "You read construction programme exports (CSV, Excel text, or PDF Gantt). Return only activities that need rented equipment. " +
      `zone must be one of these ids or null: ${zones.map((z) => `${z.id} (${z.name})`).join(", ")}. ` +
      `assigned may only contain these fleet IDs: ${fleetIds.join(", ")}. Dates ISO 8601. source_row identifies the row/page it came from. ` +
      "If float or historical slip is not stated, use 0 and say so in notes. Never invent activities.",
    content: [docBlock(doc, "programme"), { type: "text", text: "Extract equipment-needing activities." }],
    schema,
  });
  return { ...data, model };
}

// ------------------------------------------------------------------ hour meter photo
export async function readHourMeter(base64: string, mediaType: "image/jpeg" | "image/png" | "image/webp") {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["legible", "reading", "reading_low", "reading_high", "confidence", "notes"],
    properties: {
      legible: { type: "boolean" },
      reading: NUM_OR_NULL,
      reading_low: NUM_OR_NULL,
      reading_high: NUM_OR_NULL,
      confidence: { type: "number" },
      notes: { type: "string" },
    },
  };
  const { data, model } = await callJSON<{ legible: boolean; reading: number | null; reading_low: number | null; reading_high: number | null; confidence: number; notes: string }>({
    purpose: "read_hour_meter",
    model: MODELS.vision,
    system:
      "You read equipment hour meters from site photos. Report the total running hours shown (include the tenths digit if present). " +
      "If any digit is ambiguous, widen reading_low/reading_high to cover every plausible value. If the meter is not legible, set legible=false and reading=null. " +
      "confidence is your probability (0–1) that `reading` is exactly right. Describe any glare, blur or obstruction in notes.",
    content: [
      { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
      { type: "text", text: "Read this hour meter." },
    ],
    schema,
  });
  return { ...data, model };
}

// ------------------------------------------------------------------ email drafting
export async function draftEmail(kind: "offhire" | "dispute", facts: Record<string, unknown>) {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["subject", "body"],
    properties: { subject: { type: "string" }, body: { type: "string" } },
  };
  const { data, model } = await callJSON<{ subject: string; body: string }>({
    purpose: `draft_${kind}_email`,
    model: MODELS.draft,
    effort: "low",
    system:
      "You draft short, firm, polite emails from a construction site's plant desk to an equipment rental company. " +
      "Use ONLY the facts provided — every number, date and clause in the email must appear in the facts. Cite contract clauses by number. " +
      "Mention the attached usage log. Sign off as 'Plant Desk, Sample Site (sent via Trana AI)'. Plain text, no markdown, under 180 words.",
    content: [{ type: "text", text: `Draft a${kind === "offhire" ? "n off-hire notice" : " invoice dispute"} from these facts:\n${JSON.stringify(facts, null, 2)}` }],
    schema,
  });
  return { ...data, model };
}

// ------------------------------------------------------------------ companion app (voice)
const translateCache = new Map<string, string>();

/** Live translation of what the foreman/PM says (Hindi/Hinglish ⇄ English). */
export async function translateSpeech(text: string, to: "en" | "hi") {
  const key = `${to}:${text}`;
  const hit = translateCache.get(key);
  if (hit) return { translation: hit, model: "cache" };
  const { data, model } = await callJSON<{ translation: string }>({
    purpose: "translate_speech",
    model: MODELS.vision, // Haiku: fast and cheap
    effort: "low",
    system:
      to === "en"
        ? "Translate construction-site speech from Hindi or Hinglish into plain English. Keep machine IDs (like SL-07) exactly. Return only the translation."
        : "Translate construction-site speech from English into simple Hindi in Devanagari script. Keep machine IDs (like SL-07) in Latin letters. Return only the translation.",
    content: [{ type: "text", text }],
    schema: { type: "object", additionalProperties: false, required: ["translation"], properties: { translation: { type: "string" } } },
  });
  if (translateCache.size > 500) translateCache.clear();
  translateCache.set(key, data.translation);
  return { translation: data.translation, model };
}

/** Fallback parser when the rules do not recognise the request. */
export async function parseRequest(text: string, fleet: string[], invoices: string[]) {
  return callJSON<{ intent: "status" | "summary" | "dispute" | "confirm" | "cancel" | "help" | "unknown"; machine_id: string | null; invoice_id: string | null }>({
    purpose: "parse_voice_request",
    model: MODELS.vision,
    effort: "low",
    system:
      "You map a construction foreman's spoken request (Hindi, Hinglish or English) to one intent. " +
      "status = asks about one machine; summary = asks what is wasting money or what to do; dispute = asks about invoices or bills; " +
      "confirm = agrees (haan, kar do, yes); cancel = declines; help = asks how to use the app; unknown = anything else. " +
      `machine_id must be one of: ${fleet.join(", ")} or null. invoice_id must be one of: ${invoices.join(", ")} or null. Never guess an ID that was not said.`,
    content: [{ type: "text", text }],
    schema: {
      type: "object", additionalProperties: false, required: ["intent", "machine_id", "invoice_id"],
      properties: {
        intent: { type: "string", enum: ["status", "summary", "dispute", "confirm", "cancel", "help", "unknown"] },
        machine_id: { type: ["string", "null"] }, invoice_id: { type: ["string", "null"] },
      },
    },
  });
}
