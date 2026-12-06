import { after } from "next/server";
import { executeRun, queueRun } from "./actions";
import { foremanForZone } from "./foremen";
import { pushToKaya } from "./kaya";
import { analyzeForemanWithClauses, llmConfigured } from "./llm";
import { findMachine } from "./companion";
import { ensureSeeded } from "./store";
import type { Email, Issue, LogType, Recommendation, VoiceLog } from "./types";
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

export async function processForemanInput(b: ForemanIngestBody) {
  const store = await ensureSeeded();
  if (b.client_id) {
    const dup = (await store.all("voice_logs")).find((v) => v.client_id === b.client_id);
    if (dup) {
      const rec = (await store.all("recommendations")).find((r) => r.voice_log_id === dup.id) ?? null;
      return { voice_log: dup, recommendation: rec, duplicate: true, reply_hi: "", reply_en: "", reply_local: "", reply_lang: "" };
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
  const rawText = [b.text?.trim(), b.form?.note?.trim(), b.form?.spec_change?.trim()].filter(Boolean).join(" · ");
  const guessedMachine = b.form?.machine_id && fleetIds.includes(b.form.machine_id)
    ? b.form.machine_id
    : findMachine(rawText, fleetIds);

  // Prioritise clauses belonging to the mentioned machine, plus general contract clauses.
  const rankedClauses = [
    ...clauses.filter((c) => guessedMachine && c.machine_id === guessedMachine),
    ...clauses.filter((c) => !guessedMachine || c.machine_id !== guessedMachine),
  ].slice(0, 60);

  let analysis: Awaited<ReturnType<typeof analyzeForemanWithClauses>> | null = null;
  if (llmConfigured()) {
    try {
      analysis = await analyzeForemanWithClauses({
        text: b.text,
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
  const machineId = analysis?.machine_id ?? guessedMachine ?? null;
  const machine = machineId ? machines.find((m) => m.id === machineId) : null;
  const zoneId = machine?.zone_id ?? b.zone_id ?? "zone-b";
  const fm = foremanForZone(zoneId);
  const fmId = b.foreman_id ?? fm.id;
  const fmName = b.foreman_name ?? fm.name;

  const inferredType: LogType = analysis?.type ?? (
    b.form?.kind === "wrong_spec" || /spec|size|model|capacity|galat/i.test(rawText) ? "spec_mismatch"
      : b.form?.stopped_working || /band|stop|kharab|damage|broken|nahi chal/i.test(rawText) ? "issue_report"
        : /off-?hire|wapas|return/i.test(rawText) ? "offhire_confirmation"
          : "voice_note"
  );

  // Reflect foreman's reported operational status directly on the machine record.
  if (machine) {
    const stopped = inferredType === "issue_report" || inferredType === "spec_mismatch" || inferredType === "offhire_confirmation" || !!b.form?.stopped_working || /band|stop|idle|nahi chal/i.test(rawText);
    await store.update("machines", machine.id, {
      sim: { working: !stopped, last_worked_at: now, hours_per_day: machine.sim?.hours_per_day ?? 6, left_site_at: machine.sim?.left_site_at },
    });
  }

  const blobId = b.audio_b64 && b.mime ? await saveBlob(b.audio_b64, b.mime) : null;
  const photoId = image ? await saveBlob(image.base64, image.mimeType) : null;
  const source: VoiceLog["source"] = image?.kind ?? (b.audio_b64 ? "voice" : b.text ? "voice" : "text");
  const transcript = analysis?.transcript || rawText || (image?.kind === "form_scan" ? "(scanned form)" : image ? "(photo)" : "(voice input)");
  const translation = analysis?.translation_en || transcript;
  const extractedPoints = analysis?.extracted_points?.length
    ? analysis.extracted_points
    : [
        ...(machineId ? [{ key: "machine", value: machineId }] : []),
        ...(b.form?.stopped_working ? [{ key: "status", value: "stopped working" }] : []),
        ...(b.form?.spec_change ? [{ key: "spec_change", value: b.form.spec_change }] : []),
        ...(b.form?.meter_reading != null ? [{ key: "meter_reading", value: String(b.form.meter_reading) }] : []),
        { key: "input", value: translation.slice(0, 140) },
      ];

  const matchedClauses = analysis?.compared_clauses?.length
    ? analysis.compared_clauses
    : rankedClauses.slice(0, 2).map((c) => ({ doc_title: c.doc_title, clause: c.number, page: c.page, quote: c.text }));

  const voiceLog: VoiceLog = {
    id: uid("vl_"),
    foreman_id: fmId,
    foreman_name: fmName,
    zone_id: zoneId,
    machine_id: machineId,
    type: inferredType,
    status: "done",
    transcript,
    translation_en: translation,
    summary: analysis?.summary || translation,
    language: analysis?.language || b.lang || "hi",
    confidence: Math.round((analysis?.confidence ?? 0.85) * 100) / 100,
    extracted_points: extractedPoints,
    audio_blob_id: blobId,
    audio_mime: b.mime,
    photo_blob_id: photoId,
    source,
    channel: b.channel ?? "app",
    client_id: b.client_id,
    model: analysis?.model ?? "rules-fallback",
    created_at: now,
  };
  await store.insert("voice_logs", voiceLog);

  // If the foreman reported stopped working, spec mismatch, or damage, open/record an issue + hold draft.
  if (machine && (inferredType === "spec_mismatch" || inferredType === "issue_report" || b.form?.stopped_working || b.form?.kind)) {
    const issueKind: Issue["kind"] = b.form?.kind ?? (inferredType === "spec_mismatch" ? "wrong_spec" : /damage|broken/i.test(translation) ? "damage" : "not_working");
    const vendor = vendors.find((v) => v.id === machine.vendor_id);
    const contract = contracts.find((c) => c.id === machine.contract_id);
    const issue: Issue = {
      id: uid("is_"), machine_id: machine.id, zone_id: machine.zone_id, kind: issueKind,
      note: translation, voice_log_id: voiceLog.id, photo_blob_id: photoId ?? undefined, reported_by: fmId, reported_by_name: fmName, status: "open", created_at: now,
    };
    const equipLine = contract?.doc_text.split("\n").find((l) => l.startsWith("Equipment:")) ?? `Equipment: ${machine.label}`;
    const facts = {
      machine: `${machine.id} (${machine.label})`, contract: contract?.id, contracted_equipment: equipLine,
      problem: ISSUE_LABEL[issueKind], foreman_note: translation, reported: `${fmtDateTime(now)} by ${fmName}`,
      request: "Replace or repair the machine, and confirm. Hire charges are on hold until resolved.",
    };
    const email: Email = {
      id: uid("em_"), kind: "complaint", machine_id: machine.id, decision_key: `issue:${issue.id}`, to: vendor?.email ?? "",
      subject: `${ISSUE_LABEL[issueKind]} — ${machine.id} (${contract?.id ?? "hire agreement"})`,
      body: [
        `Dear ${vendor?.name ?? "hire desk"},`, "",
        `Our foreman (${fmName}) reported an update on ${machine.id} (${machine.label}) on ${fmtDateTime(now)}: ${ISSUE_LABEL[issueKind].toLowerCase()}.`,
        `Site report: "${translation}"`,
        `${contract?.id ?? "The hire agreement"} states: ${equipLine.replace("Equipment: ", "")}.`, "",
        facts.request, "", `Plant Desk, Sample Site (sent via Trana AI)`,
      ].join("\n"),
      attachment_name: `${machine.id}-foreman-report.txt`,
      attachment_csv: `machine,${machine.id}\nissue,${ISSUE_LABEL[issueKind]}\nforeman,${fmName}\nreported,${now}\nnote,"${translation.replace(/"/g, "'")}"\n`,
      status: "draft", trigger: "issue", drafted_by: "template", created_at: now,
    };
    issue.complaint_email_id = email.id;
    await store.insert("issues", issue);
    await store.insert("emails", email);
    const run = await queueRun("draft_email", { email_id: email.id, kind: "complaint", facts }, `run_${email.id}`);
    after(() => executeRun(run.id));
  }

  const recommendationText = analysis?.recommendation || (
    inferredType === "spec_mismatch"
      ? `Hold payment on ${machineId ?? "machine"} and request spec replacement citing ${matchedClauses[0] ? `${matchedClauses[0].doc_title} clause ${matchedClauses[0].clause}` : "hire specification"}.`
      : inferredType === "issue_report" || b.form?.stopped_working
        ? `Put ${machineId ?? "machine"} hire charges on hold and review off-hire/repair terms per ${matchedClauses[0] ? `${matchedClauses[0].doc_title} clause ${matchedClauses[0].clause}` : "contract clauses"}.`
        : `Logged update for ${machineId ?? "site"} and compared against signed clauses.`
  );

  const rec: Recommendation = {
    id: uid("rec_"),
    machine_id: machineId,
    zone_id: zoneId,
    foreman_id: fmId,
    foreman_name: fmName,
    voice_log_id: voiceLog.id,
    foreman_input: transcript,
    extracted_points: extractedPoints,
    compared_clauses: matchedClauses,
    comparison_summary: analysis?.comparison_summary || `Compared ${extractedPoints.length} extracted foreman data point(s) against ${matchedClauses.length} signed document clause(s).`,
    recommendation: recommendationText,
    action: analysis?.action ?? (inferredType === "spec_mismatch" ? "replace_spec" : inferredType === "issue_report" ? "hold_payment" : inferredType === "offhire_confirmation" ? "offhire" : "review"),
    confidence: voiceLog.confidence,
    model: analysis?.model ?? "rules-fallback",
    created_at: now,
  };
  await store.insert("recommendations", rec);

  // Dispatch through Kaya API pipeline (live when KAYA_API_KEY is set, placeholder otherwise).
  await pushToKaya("foreman_recommendation", {
    recommendation_id: rec.id,
    machine_id: machineId,
    foreman: fmName,
    action: rec.action,
    recommendation: rec.recommendation,
    extracted_points: extractedPoints,
    clauses: matchedClauses.map((c) => `${c.doc_title} cl.${c.clause}`),
    confidence: rec.confidence,
  });

  await store.insert("mcp_calls", {
    id: uid("mcp_"),
    caller: b.channel === "lora" ? `LoRa base station (${fmName})` : `Foreman App (${fmName})`,
    tool: "foreman_clause_compare",
    args: { machine_id: machineId, points: extractedPoints.length, clauses: matchedClauses.length },
    response: { data: { recommendation: rec.recommendation, action: rec.action }, confidence: rec.confidence, citations: matchedClauses },
    ms: 0,
    note: translation.slice(0, 160),
    created_at: now,
  });

  return {
    voice_log: voiceLog,
    recommendation: rec,
    reply_hi: analysis?.reply_hi || `Samajh gaya. ${machineId ? `${machineId} ka update` : "Update"} server par save karke clauses se compare kar diya hai.`,
    reply_en: analysis?.reply_en || recommendationText,
    reply_local: analysis?.reply_local || (/^en/i.test(b.lang ?? "") ? "Saved. The project manager will see it now." : "Samajh gaya. Update save ho gaya, project manager ko dikh raha hai."),
    reply_lang: analysis?.reply_lang || b.lang || "hi-IN",
  };
}
