/**
 * Voice companion brain. Deterministic first: machine IDs, yes/no and common
 * questions are parsed with rules (works in Hindi, Hinglish and English).
 * Claude (Haiku) is used only as a fallback parser and for live translation.
 * Every number in a reply comes from the engine snapshot, never from a model.
 */
import type { Decision, MachineView, Snapshot } from "./engine";
import { inr, inrRange, fmtDate } from "./util";

export type Lang = "hi" | "en";
export type Role = "foreman" | "pm";
export type Intent = "status" | "confirm" | "cancel" | "summary" | "dispute" | "help" | "unknown";

export interface Pending { op: "offhire" | "move" | "dispute"; machine_id?: string; invoice_id?: string; key: string }

export interface Card {
  kind: "offhire" | "move" | "dispute" | "info";
  title: string;
  value?: string;
  tone?: "save" | "warn" | "neutral";
  meta?: string;
  actionable: boolean;
}

export interface Reply {
  intent: Intent;
  machine_id?: string;
  hi: string; // Hinglish, Roman script (what the foreman reads)
  en: string;
  card?: Card;
  list?: { label: string; value: string; tone: "warn" | "red"; target: string }[];
  pending?: Pending;
  parsed_by: "rules" | string;
}

const LETTERS: [RegExp, string][] = [
  [/एस\s*-?\s*एल/g, "sl"], [/डी\s*-?\s*जी/g, "dg"], [/बी\s*-?\s*एल/g, "bl"], [/ए\s*-?\s*सी/g, "ac"], [/एल\s*-?\s*टी/g, "lt"],
  [/\bs\s*\.?\s*l\b/g, "sl"], [/\bd\s*\.?\s*g\b/g, "dg"], [/\bb\s*\.?\s*l\b/g, "bl"], [/\ba\s*\.?\s*c\b/g, "ac"], [/\bl\s*\.?\s*t\b/g, "lt"],
];
const NUM_WORDS: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  "शून्य": "0", "एक": "1", "दो": "2", "तीन": "3", "चार": "4", "पांच": "5", "पाँच": "5", "छह": "6", "छः": "6", "सात": "7", "आठ": "8", "नौ": "9", "दस": "10",
  "ज़ीरो": "0", "जीरो": "0", "वन": "1", "टू": "2", "थ्री": "3", "फोर": "4", "फाइव": "5", "सिक्स": "6", "सेवन": "7", "एट": "8", "नाइन": "9", "टेन": "10",
};

export function normalize(text: string) {
  let s = text.toLowerCase().replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
  for (const [w, n] of Object.entries(NUM_WORDS)) s = s.replace(new RegExp(`(^|\\s)${w}(?=\\s|$)`, "g"), `$1${n}`);
  for (const [re, r] of LETTERS) s = s.replace(re, r);
  return s;
}

export function findMachine(text: string, fleet: string[]): string | undefined {
  const s = normalize(text);
  const re = /(sl|dg|bl|ac|lt)\s*[-–]?\s*(\d)\s*(\d)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const num = m[3] != null ? `${m[2]}${m[3]}` : m[2];
    const id = `${m[1].toUpperCase()}-${num.padStart(2, "0")}`;
    if (fleet.includes(id)) return id;
  }
  return undefined;
}

export function findInvoice(text: string, invoices: string[]): string | undefined {
  const s = normalize(text);
  const m = /(\d{3})/.exec(s);
  return m ? invoices.find((i) => i.endsWith(m[1])) : undefined;
}

/** Single words match whole tokens only ("हाँ" must not match "कहाँ"); phrases match as substrings. */
function has(s: string, words: string[]) {
  const tokens = new Set(s.split(/[\s,.!?।"'“”]+/).filter(Boolean));
  return words.some((w) => (w.includes(" ") ? s.includes(w) : tokens.has(w)));
}
const CONFIRM = ["haan", "han", "haa", "ha", "हाँ", "हां", "हा", "जी", "ji", "yes", "yeah", "confirm", "ok", "okay", "kar do", "कर दो", "करदो", "kardo", "bhej do", "भेज दो", "theek hai", "ठीक है", "go ahead", "do it"];
const CANCEL = ["nahi", "nahin", "नहीं", "नही", "no", "cancel", "ruko", "रुको", "not now", "baad mein", "बाद में", "mat karo", "मत करो", "रहने दो", "rehne do"];
const SUMMARY = ["paisa", "पैसा", "पैसे", "money", "waste", "wasting", "kharcha", "खर्चा", "kitna", "कितना", "सबसे", "sabse", "summary", "kya karna", "क्या करना", "what should", "today", "aaj", "आज", "kahan", "कहाँ", "कहां"];
const DISPUTE = ["invoice", "bill", "बिल", "इनवॉइस", "dispute", "overbill", "overbilled"];

/** Returns an intent for yes/no/summary/dispute words, or null (then a machine mention means "status"). */
export function ruleIntent(text: string, hasPending: boolean, mentionsMachine: boolean): Intent | null {
  const s = ` ${normalize(text)} `;
  if (hasPending && has(s, CONFIRM)) return "confirm";
  if (has(s, CANCEL)) return "cancel";
  if (mentionsMachine) return "status";
  if (has(s, DISPUTE)) return "dispute";
  if (has(s, SUMMARY)) return "summary";
  return null;
}

const TYPE_HI: Record<string, string> = { scissor_lift: "scissor lift", boom_lift: "boom lift", dg_set: "DG set", compressor: "compressor", lighting_tower: "lighting tower" };
const days = (n: number) => (n < 1 ? `${Math.round(n * 24)} ghante` : `${Math.round(n)} din`);
const daysEn = (n: number) => (n < 1 ? `${Math.round(n * 24)} hours` : `${Math.round(n)} days`);

function machineMeta(snap: Snapshot, m: MachineView, d?: Decision | null) {
  const c = snap.contracts.find((x) => x.id === m.contract_id);
  const notice = c?.fields.find((f) => f.key === "notice_days");
  const hours = m.daily.reduce((s, x) => s + x.hours, 0);
  return [
    notice ? `Contract cl. ${notice.clause}` : null,
    m.next_need ? `${m.next_need.name.split(" — ")[0]} ${fmtDate(m.next_need.p10)}` : "Not in schedule",
    `${hours.toFixed(0)} h in 14 days`,
    d ? `conf ${d.confidence}` : null,
  ].filter(Boolean).join(" · ");
}

export function machineReply(snap: Snapshot, id: string): Reply {
  const m = snap.machines.find((x) => x.id === id)!;
  const d = m.decision;
  const what = TYPE_HI[m.type] ?? m.type;
  const base = { intent: "status" as const, machine_id: id, parsed_by: "rules" };
  if (m.status === "no_signal")
    return { ...base, hi: `${id} ke tag se abhi tak data nahi aaya. Tag ki battery ya gateway check kijiye.`, en: `${id}'s tag has not sent any data yet. Check the tag battery or the gateway.` };
  if (m.status === "offhired")
    return { ...base, hi: `${id} off-hire ho chuka hai.`, en: `${id} is already off-hired.` };
  if (m.status === "working")
    return { ...base, hi: `${id} ${what} abhi kaam kar raha hai. Aaj ${m.hours_today} ghante chala.`, en: `${id} (${what}) is working now. It has run ${m.hours_today} hours today.`, card: { kind: "info", title: `${id} is working`, value: `${m.hours_today} h today`, tone: "neutral", meta: machineMeta(snap, m), actionable: false } };
  if (d?.type === "offhire" && d.savings && !d.needs_review) {
    const save = inrRange(d.savings.low, d.savings.high);
    const need = m.next_need ? `${fmtDate(m.next_need.p10)} tak koi kaam nahi` : "Schedule mein aage koi kaam nahi";
    const needEn = m.next_need ? `No work needs it until ${fmtDate(m.next_need.p10)}` : "Nothing in the schedule needs it";
    return {
      ...base,
      hi: `${id} ${days(m.idle_days)} se idle hai. Agla hire period ${fmtDate(m.next_cycle_start)} se. ${need}. Wapas bhej doon? ${save} bachenge.`,
      en: `${id} has been idle for ${daysEn(m.idle_days)}. The next hire period starts ${fmtDate(m.next_cycle_start)}. ${needEn}. Shall I off-hire it? It saves ${save}.`,
      card: { kind: "offhire", title: `Off-hire ${id}`, value: `Save ${save}`, tone: "save", meta: machineMeta(snap, m, d), actionable: true },
      pending: { op: "offhire", machine_id: id, key: d.key },
    };
  }
  if (d?.type === "move" && d.savings && !d.needs_review) {
    const to = String(d.facts.to_zone ?? "").replace("zone-", "Zone ").toUpperCase().replace("ZONE ", "Zone ");
    const save = inrRange(d.savings.low, d.savings.high);
    return {
      ...base,
      hi: `${id} ${days(m.idle_days)} se idle hai. ${to} mein ek ${what} chahiye. Naya rent karne ki jagah ${id} ko wahan bhej dein? ${save} bachenge.`,
      en: `${id} has been idle for ${daysEn(m.idle_days)}. ${to} needs a ${what}. Move ${id} there instead of renting a new one? It saves ${save}.`,
      card: { kind: "move", title: `Move ${id} to ${to}`, value: `Save ${save}`, tone: "save", meta: machineMeta(snap, m, d), actionable: true },
      pending: { op: "move", machine_id: id, key: d.key },
    };
  }
  if (d?.needs_review)
    return { ...base, hi: `${id} ke baare mein data pakka nahi hai (confidence ${d.confidence}). Office se check karwa lijiye.`, en: `The data for ${id} is not certain (confidence ${d.confidence}). Ask the site office to check it.` };
  if (m.next_need)
    return {
      ...base,
      hi: `${id} ${days(m.idle_days)} se idle hai, lekin ${m.next_need.name.split(" — ")[0]} ke liye ${fmtDate(m.next_need.p10)} ko chahiye. Rakhna sasta hai.`,
      en: `${id} has been idle for ${daysEn(m.idle_days)}, but ${m.next_need.name.split(" — ")[0]} needs it from ${fmtDate(m.next_need.p10)}. Keeping it costs less.`,
      card: { kind: "info", title: `Keep ${id}`, value: `${inr(m.day_rate)}/day`, tone: "neutral", meta: machineMeta(snap, m, d), actionable: false },
    };
  return { ...base, hi: `${id} ${days(m.idle_days)} se idle hai. Abhi koi action nahi.`, en: `${id} has been idle for ${daysEn(m.idle_days)}. No action is needed yet.` };
}

export function summaryReply(snap: Snapshot, zone?: string): Reply {
  const items = snap.decisions
    .filter((d) => d.status === "open" && d.savings && !d.needs_review && (d.type === "offhire" || d.type === "move" || d.type === "dispute"))
    .filter((d) => !zone || !d.machine_id || snap.machines.find((m) => m.id === d.machine_id)?.zone_id === zone || d.type === "dispute")
    .sort((a, b) => b.savings!.high - a.savings!.high);
  if (!items.length) return { intent: "summary", hi: "Sab theek hai. Koi machine bekaar kharcha nahi kar rahi.", en: "Everything is fine. No machine is wasting money.", parsed_by: "rules" };
  const total = items.reduce((s, d) => s + d.savings!.high, 0);
  const top = items[0];
  const topId = top.machine_id ?? top.invoice_id ?? "";
  const lakh = total >= 1e5 ? `₹${(total / 1e5).toFixed(1)} lakh` : inr(total);
  const r = top.machine_id ? machineReply(snap, top.machine_id) : null;
  return {
    intent: "summary",
    hi: `${items.length} cheezein. ${lakh} tak bach sakte hain. ${topId} se shuru karein?`,
    en: `${items.length} items. Up to ${lakh} can be saved. Start with ${topId}?`,
    list: items.slice(0, 4).map((d) => {
      const m = d.machine_id ? snap.machines.find((x) => x.id === d.machine_id) : null;
      const label = d.type === "dispute" ? `${d.invoice_id} · overbilled` : `${d.machine_id} ${TYPE_HI[m?.type ?? ""] ?? ""} · idle ${daysEn(m?.idle_days ?? 0).replace(" days", " d")}`;
      return { label, value: inr(d.savings!.high), tone: d.type === "dispute" ? "red" : "warn", target: d.machine_id ?? d.invoice_id ?? "" };
    }),
    pending: r?.pending,
    machine_id: top.machine_id,
    parsed_by: "rules",
  };
}

export function disputeReply(snap: Snapshot, invoiceId?: string): Reply {
  const audits = snap.audits.filter((a) => a.disputed_total > 0 && (!invoiceId || a.invoice_id === invoiceId)).sort((x, y) => y.disputed_total - x.disputed_total);
  const d = audits[0] && snap.decisions.find((x) => x.key === `dispute:${audits[0].invoice_id}`);
  if (!audits.length || !d) return { intent: "dispute", hi: "Kisi invoice mein galti nahi mili.", en: "No invoice has a problem.", parsed_by: "rules" };
  const a = audits[0];
  return {
    intent: "dispute",
    hi: `${a.number} mein ${inr(a.disputed_total)} zyada bill hua hai. Dispute bhej doon?`,
    en: `${a.number} overbills by ${inr(a.disputed_total)}. Shall I send a dispute?`,
    card: { kind: "dispute", title: `Dispute ${a.number}`, value: inr(a.disputed_total), tone: "warn", meta: a.lines.flatMap((l) => l.findings).filter((f) => f.kind !== "unmatched").map((f) => f.kind === "days" ? "Days after GPS exit" : f.kind === "hours" ? "Hours over cap" : "Meter photo").join(" · ") + ` · conf ${a.confidence}`, actionable: d.status === "open" },
    pending: d.status === "open" ? { op: "dispute", invoice_id: a.invoice_id, key: d.key } : undefined,
    parsed_by: "rules",
  };
}

export const HELP: Reply = {
  intent: "help",
  hi: "Machine ka naam boliye, jaise “SL-07 ka kya status hai?”, ya poochiye “aaj sabse zyada paisa kahan ja raha hai?”",
  en: "Say a machine name, like “What's SL-07's status?”, or ask “Where are we wasting the most money?”",
  parsed_by: "rules",
};
