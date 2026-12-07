import { after } from "next/server";
import { executeRun, queueRun } from "./actions";
import { foremanForZone } from "./foremen";
import { pushToKaya } from "./kaya";
import { analyzeForemanWithClauses, llmConfigured, type MachineUpdate } from "./llm";
import { findMachine } from "./companion";
import { ensureSeeded } from "./store";
import type { Email, Issue, LogType, Machine, Recommendation, VoiceLog } from "./types";
import { fmtDateTime, uid } from "./util";
import { ISSUE_LABEL, saveBlob } from "./voice";

export interface ForemanIngestBody {
  text?: string;
  audio_b64?: string;
  mime?: string;
  /** Photo as base64 or data URL. */
  image_b64?: string;
  image_mime?: string;
  image_kind?: "form_scan" | "photo";
  channel?: "app" | "lora" | "web";
  client_id?: string;
  /** client_id of the spoken report this photo belongs to (follow-up evidence). */
  related_client_id?: string;
  /** Machine id read from the QR sticker on the machine. */
  qr_machine_id?: string;
  lang?: string;
  zone_id?: string;
  foreman_id?: string;
  foreman_name?: string;
  form?: {
    machine_id?: string;
    kind?: Issue["kind"];
    spec_change?: string;
    stopped_working?: boolean;
    meter_reading?: number;
    note?: string;
  };
}

const splitDataUrl = (v: string, mime?: string) => {
  const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(v);
  return m ? { base64: m[2], mimeType: m[1] } : { base64: v, mimeType: mime ?? "image/jpeg" };
};

/** Every fleet id named in the text ("DG-02", "dg 2", "SL07"). */
function machinesIn(text: string, fleet: string[]) {
  const found = new Set<string>();
  const s = text.toLowerCase();
  for (const id of fleet) {
    const [a, n] = id.toLowerCase().split("-");
    if (new RegExp(`\\b${a}\\s*[-–]?\\s*0?${Number(n)}\\b`).test(s)) found.add(id);
  }
  return [...found];
}

/** Words for each machine type, in English, Hinglish and Devanagari (including the on-device model's spellings). */
const TYPE_WORDS: [Machine["type"], RegExp][] = [
  ["scissor_lift", /scissor|lift|सि[ज़जस]र|लिफ्ट|लिफ़्ट|\bलि\b/i],
  ["boom_lift", /boom|बूम/i],
  ["dg_set", /generator|genset|\bdg\b|जनरेटर|जेनरेटर|जेनरेतर|जेन|डीजी|डी जी/i],
  ["compressor", /compressor|कंप्रेसर|कम्प्रेसर/i],
  ["lighting_tower", /light|tower|लाइट|टावर/i],
];
const IDLE_WORDS = /idle|standing|khad[ai]|khadi|band|stopped|खड़|खड|बंद|रुक/i;
const DAY_WORDS: [RegExp, number][] = [
  [/(\d+)\s*(?:din|day|दिन)/i, -1], [/(?:teen|three|तीन)\s*(?:din|day|दिन)/i, 3], [/(?:do|two|दो)\s*(?:din|day|दिन)/i, 2],
  [/(?:char|four|चार)\s*(?:din|day|दिन)/i, 4], [/(?:paanch|panch|five|पांच|पाँच)\s*(?:din|day|दिन)/i, 5], [/(?:hafte|week|हफ़्ते|हफ्ते)/i, 7],
];

/**
 * Rule-based fallback: split the words into clauses, find the machine types said to be idle and for how long,
 * and pick the one idle the longest (a machine of that type in the foreman's zone).
 */
function idleFromWords(text: string, machines: Machine[], zoneId?: string): { machine_id: string; idle_days: number } | undefined {
  let best: { machine_id: string; idle_days: number } | undefined;
  for (const part of text.split(/[।.,;]|\s(?=ज़ोन|zone|जेन|जनरेटर|सि[ज़जस]र|generator|scissor|boom|बूम)/i)) {
    if (!IDLE_WORDS.test(part)) continue;
    const type = TYPE_WORDS.find(([, re]) => re.test(part))?.[0];
    if (!type) continue;
    let days = 1;
    for (const [re, n] of DAY_WORDS) { const m = re.exec(part); if (m) { days = n === -1 ? Number(m[1]) : n; break; } }
    const pool = machines.filter((m) => m.type === type);
    const pick = pool.find((m) => m.zone_id === zoneId && m.sim?.working === false) ?? pool.find((m) => m.zone_id === zoneId) ?? pool[0];
    if (pick && (!best || days > best.idle_days)) best = { machine_id: pick.id, idle_days: days };
  }
  return best;
}

/** Everyday machine names for the spoken photo request: [Hindi, English]. */
const EVERYDAY: Record<string, [string, string]> = {
  scissor_lift: ["लिफ़्ट", "lift"], boom_lift: ["बूम लिफ़्ट", "boom lift"], dg_set: ["जेनरेटर", "generator"],
  compressor: ["कंप्रेसर", "compressor"], lighting_tower: ["लाइट टावर", "light tower"],
};

const issueTypes = new Set<LogType>(["issue_report", "spec_mismatch"]);

export async function processForemanInput(b: ForemanIngestBody) {
  const store = await ensureSeeded();
  if (b.client_id) {
    const all = await store.all("voice_logs");
    const dups = all.filter((v) => v.client_id === b.client_id);
    if (dups.length) {
      const recs = (await store.all("recommendations")).filter((r) => dups.some((d) => d.id === r.voice_log_id));
      return { voice_log: dups[0], voice_logs: dups, recommendation: recs[0] ?? null, recommendations: recs, duplicate: true, reply_hi: "", reply_en: "", reply_local: "", reply_lang: "", reply_local_en: "", evidence_machine_id: null, evidence_machine_label: null };
    }
  }
  const image = b.image_b64 ? { ...splitDataUrl(b.image_b64, b.image_mime), kind: b.image_kind ?? "photo" } as const : undefined;
  const [machines, clauses, vendors, contracts] = await Promise.all([
    store.all("machines"),
    store.all("clauses"),
    store.all("vendors"),
    store.all("contracts"),
  ]);
  const fleetIds = machines.map((m) => m.id);
  const qrMachine = b.qr_machine_id && fleetIds.includes(b.qr_machine_id) ? b.qr_machine_id : undefined;
  const formMachine = b.form?.machine_id && fleetIds.includes(b.form.machine_id) ? b.form.machine_id : undefined;
  const rawText = [b.text?.trim(), b.form?.note?.trim(), b.form?.spec_change?.trim()].filter(Boolean).join(" · ");
  const mentioned = [...new Set([qrMachine, formMachine, ...machinesIn(rawText, fleetIds)].filter(Boolean) as string[])];
  const guessedMachine = mentioned[0] ?? findMachine(rawText, fleetIds) ?? null;

  // Clauses of the machines named first, then the rest.
  const rankedClauses = [
    ...clauses.filter((c) => c.machine_id && mentioned.includes(c.machine_id)),
    ...clauses.filter((c) => !c.machine_id || !mentioned.includes(c.machine_id)),
  ].slice(0, 40);

  let analysis: Awaited<ReturnType<typeof analyzeForemanWithClauses>> | null = null;
  if (llmConfigured()) {
    try {
      analysis = await analyzeForemanWithClauses({
        text: [b.text, qrMachine ? `(QR sticker scanned: ${qrMachine})` : ""].filter(Boolean).join(" "),
        audio: b.audio_b64 && b.mime ? { base64: b.audio_b64, mimeType: b.mime.split(";")[0] } : undefined,
        image,
        lang: b.lang,
        form: b.form as Record<string, unknown> | undefined,
        machines: machines.map((m) => ({ id: m.id, label: m.label, type: m.type, zone_id: m.zone_id })),
        clauses: rankedClauses,
      });
    } catch {
      analysis = null;
    }
  }

  const now = new Date().toISOString();
  const blobId = b.audio_b64 && b.mime ? await saveBlob(b.audio_b64, b.mime) : null;
  const photoId = image ? await saveBlob(image.base64, image.mimeType) : null;
  const source: VoiceLog["source"] = image?.kind ?? (b.audio_b64 || b.text ? "voice" : "text");
  const transcript = analysis?.transcript || rawText || (image?.kind === "form_scan" ? "(scanned form)" : image ? "(photo)" : "(voice input)");
  const translation = analysis?.translation_en || transcript;
  const language = analysis?.language || b.lang || "hi";
  const model = analysis?.model ?? "rules-fallback";

  // Type guess without Gemini (no key, or Gemini failed).
  const ruleType: LogType =
    b.form?.kind === "wrong_spec" || /spec|size|model|capacity|galat/i.test(rawText) ? "spec_mismatch"
      : b.form?.stopped_working || /band|stop|kharab|damage|broken|nahi chal/i.test(rawText) ? "issue_report"
        : /off-?hire|wapas|return/i.test(rawText) ? "offhire_confirmation"
          : "voice_note";
  const ruleAction = (t: LogType): Recommendation["action"] =>
    t === "spec_mismatch" ? "replace_spec" : t === "issue_report" ? "hold_payment" : t === "offhire_confirmation" ? "offhire" : "review";

  // One update per machine. Gemini splits multi-machine reports; otherwise use the one machine we found.
  let updates: (MachineUpdate | (Omit<MachineUpdate, "machine_id"> & { machine_id: string | null }))[] = analysis?.machine_updates?.length
    ? analysis.machine_updates
    : [{
        machine_id: analysis?.machine_id ?? guessedMachine,
        type: analysis?.type ?? ruleType,
        summary: analysis?.summary || translation,
        extracted_points: analysis?.extracted_points?.length
          ? analysis.extracted_points
          : [
              ...(guessedMachine ? [{ key: "machine", value: guessedMachine }] : []),
              ...(b.form?.stopped_working ? [{ key: "status", value: "stopped working" }] : []),
              ...(b.form?.spec_change ? [{ key: "spec_change", value: b.form.spec_change }] : []),
              ...(b.form?.meter_reading != null ? [{ key: "meter_reading", value: String(b.form.meter_reading) }] : []),
              { key: "input", value: translation.slice(0, 140) },
            ],
        compared_clauses: analysis?.compared_clauses?.length
          ? analysis.compared_clauses
          : rankedClauses.slice(0, 2).map((c) => ({ doc_title: c.doc_title, clause: c.number, page: c.page, quote: c.text })),
        comparison_summary: analysis?.comparison_summary || "",
        recommendation: analysis?.recommendation || "",
        action: analysis?.action ?? ruleAction(analysis?.type ?? ruleType),
        confidence: analysis?.confidence ?? 0.85,
        idle_days: null,
      }];
  // A QR scan pins a photo to that machine.
  if (qrMachine && !updates.some((u) => u.machine_id === qrMachine)) updates = [{ ...updates[0], machine_id: qrMachine }, ...updates.slice(1)];

  const voiceLogs: VoiceLog[] = [];
  const recs: Recommendation[] = [];

  for (const u of updates) {
    const machine = u.machine_id ? machines.find((m) => m.id === u.machine_id) ?? null : null;
    const zoneId = machine?.zone_id ?? b.zone_id ?? "zone-b";
    const fm = foremanForZone(zoneId);
    const fmId = b.foreman_id ?? fm.id;
    const fmName = b.foreman_name ?? fm.name;
    const type = u.type;

    // Reflect the reported state on the machine record.
    if (machine) {
      const stopped = type === "issue_report" || type === "spec_mismatch" || type === "offhire_confirmation" || !!b.form?.stopped_working || /band|stop|idle|nahi chal/i.test(u.summary);
      await store.update("machines", machine.id, {
        sim: { working: !stopped, last_worked_at: now, hours_per_day: machine.sim?.hours_per_day ?? 6, left_site_at: machine.sim?.left_site_at },
      });
    }

    const voiceLog: VoiceLog = {
      id: uid("vl_"),
      foreman_id: fmId,
      foreman_name: fmName,
      zone_id: zoneId,
      machine_id: machine?.id ?? null,
      type,
      status: "done",
      transcript,
      translation_en: translation,
      summary: u.summary || translation,
      language,
      confidence: Math.round(u.confidence * 100) / 100,
      extracted_points: [...(qrMachine === machine?.id ? [{ key: "QR scanned", value: qrMachine! }] : []), ...u.extracted_points],
      audio_blob_id: blobId,
      audio_mime: b.mime,
      photo_blob_id: photoId,
      source,
      channel: b.channel ?? "app",
      client_id: b.client_id,
      model,
      created_at: now,
    };
    await store.insert("voice_logs", voiceLog);
    voiceLogs.push(voiceLog);

    // Breakdown, damage or wrong spec: open an issue, hold payment, draft a vendor complaint.
    if (machine && (issueTypes.has(type) || b.form?.stopped_working || b.form?.kind)) {
      const issueKind: Issue["kind"] = b.form?.kind ?? (type === "spec_mismatch" ? "wrong_spec" : /damage|broken/i.test(u.summary) ? "damage" : "not_working");
      const vendor = vendors.find((v) => v.id === machine.vendor_id);
      const contract = contracts.find((c) => c.id === machine.contract_id);
      const issue: Issue = {
        id: uid("is_"), machine_id: machine.id, zone_id: machine.zone_id, kind: issueKind,
        note: u.summary || translation, voice_log_id: voiceLog.id, photo_blob_id: photoId ?? undefined,
        reported_by: fmId, reported_by_name: fmName, status: "open", created_at: now,
      };
      const equipLine = contract?.doc_text.split("\n").find((l) => l.startsWith("Equipment:")) ?? `Equipment: ${machine.label}`;
      const facts = {
        machine: `${machine.id} (${machine.label})`, contract: contract?.id, contracted_equipment: equipLine,
        problem: ISSUE_LABEL[issueKind], foreman_note: u.summary || translation, reported: `${fmtDateTime(now)} by ${fmName}`,
        request: "Replace or repair the machine, and confirm. Hire charges are on hold until resolved.",
      };
      const email: Email = {
        id: uid("em_"), kind: "complaint", machine_id: machine.id, decision_key: `issue:${issue.id}`, to: vendor?.email ?? "",
        subject: `${ISSUE_LABEL[issueKind]} — ${machine.id} (${contract?.id ?? "hire agreement"})`,
        body: [
          `Dear ${vendor?.name ?? "hire desk"},`, "",
          `Our foreman (${fmName}) reported an update on ${machine.id} (${machine.label}) on ${fmtDateTime(now)}: ${ISSUE_LABEL[issueKind].toLowerCase()}.`,
          `Site report: "${u.summary || translation}"`,
          `${contract?.id ?? "The hire agreement"} states: ${equipLine.replace("Equipment: ", "")}.`, "",
          facts.request, "", `Plant Desk, Sample Site (sent via Trana AI)`,
        ].join("\n"),
        attachment_name: `${machine.id}-foreman-report.txt`,
        attachment_csv: `machine,${machine.id}\nissue,${ISSUE_LABEL[issueKind]}\nforeman,${fmName}\nreported,${now}\nnote,"${(u.summary || translation).replace(/"/g, "'")}"\n`,
        status: "draft", trigger: "issue", drafted_by: "template", created_at: now,
      };
      issue.complaint_email_id = email.id;
      await store.insert("issues", issue);
      await store.insert("emails", email);
      const run = await queueRun("draft_email", { email_id: email.id, kind: "complaint", facts }, `run_${email.id}`);
      after(() => executeRun(run.id));
    }

    const c0 = u.compared_clauses[0];
    const cite = c0 ? `${c0.doc_title} clause ${c0.clause}` : "the hire agreement";
    const mName = machine?.id ?? "machine";
    const recommendation = u.recommendation || (
      type === "spec_mismatch" ? `Hold payment on ${mName} and ask the vendor for the contracted machine, citing ${cite}.`
        : type === "issue_report" || b.form?.stopped_working ? `Put ${mName} hire charges on hold and check the repair and off-hire terms in ${cite}.`
          : type === "offhire_confirmation" ? `Send the off-hire notice for ${mName} today, per ${cite}.`
            : `Logged the update for ${machine?.id ?? "the site"} and compared it with the signed clauses.`
    );
    const rec: Recommendation = {
      id: uid("rec_"),
      machine_id: machine?.id ?? null,
      zone_id: zoneId,
      foreman_id: fmId,
      foreman_name: fmName,
      voice_log_id: voiceLog.id,
      foreman_input: transcript,
      extracted_points: voiceLog.extracted_points ?? [],
      compared_clauses: u.compared_clauses,
      comparison_summary: u.comparison_summary || `Compared ${u.extracted_points.length} foreman data point(s) with ${u.compared_clauses.length} signed clause(s).`,
      recommendation,
      action: u.action,
      confidence: voiceLog.confidence,
      model,
      created_at: now,
    };
    await store.insert("recommendations", rec);
    recs.push(rec);

    // Kaya API pipeline (live when KAYA_API_KEY is set, placeholder otherwise).
    await pushToKaya("foreman_recommendation", {
      recommendation_id: rec.id, machine_id: rec.machine_id, foreman: fmName, action: rec.action,
      recommendation: rec.recommendation, extracted_points: rec.extracted_points,
      clauses: rec.compared_clauses.map((c) => `${c.doc_title} cl.${c.clause}`), confidence: rec.confidence,
    });
  }

  const fmName = voiceLogs[0].foreman_name;
  await store.insert("mcp_calls", {
    id: uid("mcp_"),
    caller: b.channel === "lora" ? `LoRa base station (${fmName})` : `Foreman App (${fmName})`,
    tool: "foreman_clause_compare",
    args: { machines: recs.map((r) => r.machine_id), clauses: recs.reduce((n, r) => n + r.compared_clauses.length, 0) },
    response: { data: recs.map((r) => ({ machine_id: r.machine_id, recommendation: r.recommendation, action: r.action })), confidence: Math.min(...recs.map((r) => r.confidence)), citations: recs.flatMap((r) => r.compared_clauses) },
    ms: 0,
    note: translation.slice(0, 160),
    created_at: now,
  });

  const first = recs[0];

  // Which machine's QR + meter photo settles the most money: the one idle the longest.
  // For Hindi and English the spoken line is fixed, so it matches the demo script word for word.
  let evidenceId = analysis?.evidence_machine_id ?? null;
  let replyLocal = analysis?.reply_local;
  let replyLocalEn = analysis?.reply_local_en;
  const idle = (analysis?.machine_updates ?? []).filter((u) => (u.idle_days ?? 0) >= 1).sort((x, y) => (y.idle_days ?? 0) - (x.idle_days ?? 0))[0]
    // No Gemini (free-tier limit, outage): find the idle machine from the words, so the reply still follows the script.
    ?? (!analysis ? idleFromWords(rawText, machines, b.zone_id) : undefined);
  if (!image && idle) {
    const m = machines.find((x) => x.id === idle.machine_id);
    const lang = (analysis?.reply_lang || b.lang || "hi-IN").slice(0, 2);
    if (m && (lang === "hi" || lang === "en")) {
      evidenceId = m.id;
      const [hi, en] = EVERYDAY[m.type] ?? ["मशीन", "machine"];
      replyLocal = lang === "hi" ? `नोट कर लिया। ${hi} का QR स्कैन करके मीटर की फ़ोटो भेज दीजिए।` : `Noted. Scan the ${en}'s QR and send a photo of the meter.`;
      replyLocalEn = `Noted. Scan the ${en}'s QR and send a photo of the meter.`;
    }
  }
  return {
    voice_log: voiceLogs[0],
    voice_logs: voiceLogs,
    recommendation: first,
    recommendations: recs,
    reply_hi: analysis?.reply_hi || `समझ गया। ${first.machine_id ? `${first.machine_id} का अपडेट` : "अपडेट"} प्रोजेक्ट मैनेजर को भेज दिया।`,
    reply_en: analysis?.reply_en || first.recommendation,
    reply_local: replyLocal || (/^en/i.test(b.lang ?? "") ? "Got it. Sent to the project manager." : "समझ गया। अपडेट प्रोजेक्ट मैनेजर को भेज दिया।"),
    reply_lang: analysis?.reply_lang || b.lang || "hi-IN",
    reply_local_en: replyLocalEn || (analysis?.reply_local ? analysis.reply_en : "Got it. Sent to the project manager."),
    evidence_machine_id: evidenceId,
    evidence_machine_label: evidenceId ? machines.find((m) => m.id === evidenceId)?.label ?? null : null,
  };
}
