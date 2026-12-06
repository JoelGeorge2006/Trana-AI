import { after } from "next/server";
import { executeRun, queueRun } from "./actions";
import { foremanForZone } from "./foremen";
import { pushToKaya } from "./kaya";
import { analyzeForemanWithClauses, llmConfigured } from "./llm";
import { findMachine } from "./companion";
import { ensureSeeded } from "./store";
import type { Email, Issue, LogType, Recommendation, VoiceLog } from "./types";
import { DAY, fmtDateTime, uid } from "./util";
import { ISSUE_LABEL, saveBlob } from "./voice";

export interface ForemanIngestBody {
  text?: string;
  audio_b64?: string;
  mime?: string;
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

function findAllMachines(text: string, fleetIds: string[]): string[] {
  if (!text) return [];
  const norm = text.toUpperCase();
  const found: string[] = [];
  for (const id of fleetIds) {
    const bare = id.replace("-", "");
    const re = new RegExp(`\\b(?:${id}|${bare}|${id.replace("-", "\\s+")})\\b`, "i");
    if (re.test(norm)) found.push(id);
  }
  return found;
}

function findCompletedZones(text: string): string[] {
  const out: string[] = [];
  for (const z of ["a", "b", "c", "d"]) {
    if (new RegExp(`zone\\s*${z}\\b.*?(?:khatam|complete|done|finished|band)|(?:khatam|complete|done|finished).*?zone\\s*${z}\\b`, "i").test(text)) {
      out.push(`zone-${z}`);
    }
  }
  return out;
}

export async function processForemanInput(b: ForemanIngestBody) {
  const store = await ensureSeeded();
  const [machines, clauses, vendors, contracts] = await Promise.all([
    store.all("machines"),
    store.all("clauses"),
    store.all("vendors"),
    store.all("contracts"),
  ]);
  const fleetIds = machines.map((m) => m.id);
  const rawText = [b.text?.trim(), b.form?.note?.trim(), b.form?.spec_change?.trim()].filter(Boolean).join(" · ");
  const textMentioned = findAllMachines(rawText, fleetIds);
  const primaryGuess = b.form?.machine_id && fleetIds.includes(b.form.machine_id)
    ? b.form.machine_id
    : (textMentioned[0] ?? findMachine(rawText, fleetIds));

  // Include clauses for all mentioned machines first.
  const mentionedSet = new Set([...(primaryGuess ? [primaryGuess] : []), ...textMentioned]);
  const rankedClauses = [
    ...clauses.filter((c) => c.machine_id && mentionedSet.has(c.machine_id)),
    ...clauses.filter((c) => !c.machine_id || !mentionedSet.has(c.machine_id)),
  ].slice(0, 65);

  let analysis: Awaited<ReturnType<typeof analyzeForemanWithClauses>> | null = null;
  if (llmConfigured()) {
    try {
      analysis = await analyzeForemanWithClauses({
        text: b.text,
        audio: b.audio_b64 && b.mime ? { base64: b.audio_b64, mimeType: b.mime.split(";")[0] } : undefined,
        form: b.form as Record<string, unknown> | undefined,
        machines: machines.map((m) => ({ id: m.id, label: m.label, type: m.type, zone_id: m.zone_id })),
        clauses: rankedClauses,
      });
    } catch {
      analysis = null;
    }
  }

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const aiUpdates = analysis?.machine_updates ?? [];
  const allMachineIds = [...new Set([
    ...(analysis?.machine_id ? [analysis.machine_id] : []),
    ...aiUpdates.map((u) => u.machine_id),
    ...textMentioned,
    ...(primaryGuess ? [primaryGuess] : []),
  ])].filter((id) => fleetIds.includes(id));

  const machineId = allMachineIds[0] ?? null;
  const primaryMachine = machineId ? machines.find((m) => m.id === machineId) : null;
  const completedZones = [...new Set([...(analysis?.completed_zone_ids ?? []), ...findCompletedZones(rawText)])];
  const zoneId = primaryMachine?.zone_id ?? completedZones[0] ?? b.zone_id ?? "zone-b";
  const fm = foremanForZone(zoneId);
  const fmId = b.foreman_id ?? fm.id;
  const fmName = b.foreman_name ?? fm.name;

  const inferredType: LogType = analysis?.type ?? (
    b.form?.kind === "wrong_spec" || /spec|size|model|capacity|galat/i.test(rawText) ? "spec_mismatch"
      : b.form?.stopped_working || /band|stop|kharab|damage|broken|nahi chal|idle/i.test(rawText) ? "issue_report"
        : /off-?hire|wapas|return/i.test(rawText) ? "offhire_confirmation"
          : "voice_note"
  );

  // Update every mentioned machine's operational status in the fleet store.
  for (const id of allMachineIds) {
    const mach = machines.find((m) => m.id === id);
    if (!mach) continue;
    const upd = aiUpdates.find((u) => u.machine_id === id);
    const stopped = upd
      ? upd.state !== "working"
      : (inferredType === "issue_report" || inferredType === "spec_mismatch" || inferredType === "offhire_confirmation" || !!b.form?.stopped_working || /band|stop|idle|nahi chal/i.test(rawText));
    const idleMs = upd?.idle_days && upd.idle_days > 0 ? upd.idle_days * DAY : 0;
    const lastWorkedIso = idleMs > 0 ? new Date(nowMs - idleMs).toISOString() : (mach.sim?.last_worked_at ?? now);
    await store.update("machines", mach.id, {
      sim: {
        working: !stopped,
        last_worked_at: stopped ? lastWorkedIso : now,
        hours_per_day: mach.sim?.hours_per_day ?? 6,
        left_site_at: mach.sim?.left_site_at,
      },
    });
  }

  const blobId = b.audio_b64 && b.mime ? await saveBlob(b.audio_b64, b.mime) : null;
  const transcript = analysis?.transcript || rawText || "(voice input)";
  const translation = analysis?.translation_en || transcript;
  const extractedPoints = analysis?.extracted_points?.length
    ? analysis.extracted_points
    : [
        ...allMachineIds.map((id) => ({ key: "Machine", value: id })),
        ...completedZones.map((z) => ({ key: "Zone finished", value: z.replace("zone-", "Zone ").toUpperCase() })),
        ...(b.form?.stopped_working ? [{ key: "Status", value: "Stopped / idle" }] : []),
        ...(b.form?.spec_change ? [{ key: "Spec update", value: b.form.spec_change }] : []),
        ...(b.form?.meter_reading != null ? [{ key: "Meter reading", value: String(b.form.meter_reading) }] : []),
      ];

  const matchedClauses = analysis?.compared_clauses?.length
    ? analysis.compared_clauses
    : rankedClauses.slice(0, 3).map((c) => ({ doc_title: c.doc_title, clause: c.number, page: c.page, quote: c.text }));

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
    confidence: Math.round((analysis?.confidence ?? 0.9) * 100) / 100,
    extracted_points: extractedPoints,
    audio_blob_id: blobId,
    audio_mime: b.mime,
    model: analysis?.model ?? "rules-fallback",
    created_at: now,
  };
  await store.insert("voice_logs", voiceLog);

  // Create issue draft if damage/wrong_spec/breakdown reported on the primary machine.
  if (primaryMachine && (inferredType === "spec_mismatch" || b.form?.kind === "damage" || b.form?.kind === "wrong_spec")) {
    const issueKind: Issue["kind"] = b.form?.kind ?? (inferredType === "spec_mismatch" ? "wrong_spec" : "damage");
    const vendor = vendors.find((v) => v.id === primaryMachine.vendor_id);
    const contract = contracts.find((c) => c.id === primaryMachine.contract_id);
    const issue: Issue = {
      id: uid("is_"), machine_id: primaryMachine.id, zone_id: primaryMachine.zone_id, kind: issueKind,
      note: translation, voice_log_id: voiceLog.id, reported_by: fmId, reported_by_name: fmName, status: "open", created_at: now,
    };
    const equipLine = contract?.doc_text.split("\n").find((l) => l.startsWith("Equipment:")) ?? `Equipment: ${primaryMachine.label}`;
    const facts = {
      machine: `${primaryMachine.id} (${primaryMachine.label})`, contract: contract?.id, contracted_equipment: equipLine,
      problem: ISSUE_LABEL[issueKind], foreman_note: translation, reported: `${fmtDateTime(now)} by ${fmName}`,
      request: "Replace or repair the machine, and confirm. Hire charges are on hold until resolved.",
    };
    const email: Email = {
      id: uid("em_"), kind: "complaint", machine_id: primaryMachine.id, decision_key: `issue:${issue.id}`, to: vendor?.email ?? "",
      subject: `${ISSUE_LABEL[issueKind]} — ${primaryMachine.id} (${contract?.id ?? "hire agreement"})`,
      body: [
        `Dear ${vendor?.name ?? "hire desk"},`, "",
        `Our foreman (${fmName}) reported an update on ${primaryMachine.id} (${primaryMachine.label}) on ${fmtDateTime(now)}: ${ISSUE_LABEL[issueKind].toLowerCase()}.`,
        `Site report: "${translation}"`,
        `${contract?.id ?? "The hire agreement"} states: ${equipLine.replace("Equipment: ", "")}.`, "",
        facts.request, "", `Plant Desk, Sample Site (sent via Trana AI)`,
      ].join("\n"),
      attachment_name: `${primaryMachine.id}-foreman-report.txt`,
      attachment_csv: `machine,${primaryMachine.id}\nissue,${ISSUE_LABEL[issueKind]}\nforeman,${fmName}\nreported,${now}\nnote,"${translation.replace(/"/g, "'")}"\n`,
      status: "draft", trigger: "issue", drafted_by: "template", created_at: now,
    };
    issue.complaint_email_id = email.id;
    await store.insert("issues", issue);
    await store.insert("emails", email);
    const run = await queueRun("draft_email", { email_id: email.id, kind: "complaint", facts }, `run_${email.id}`);
    after(() => executeRun(run.id));
  }

  // Create one Recommendation per mentioned machine (or one site recommendation if none named).
  const recTargets = allMachineIds.length ? allMachineIds : [null];
  const createdRecs: Recommendation[] = [];
  for (const [idx, mId] of recTargets.entries()) {
    const mach = mId ? machines.find((m) => m.id === mId) : null;
    const upd = mId ? aiUpdates.find((u) => u.machine_id === mId) : undefined;
    const mClauses = mId
      ? matchedClauses.filter((c) => c.doc_title.includes(mId.replace("-", "")) || c.doc_title.includes(mId))
      : matchedClauses;
    const usedClauses = mClauses.length ? mClauses : matchedClauses.slice(0, 2);
    const fallbackRec = idx === 0 && analysis?.recommendation
      ? analysis.recommendation
      : inferredType === "spec_mismatch"
        ? `Pause payment on ${mach ? `${mach.label} (${mach.id})` : "machine"} and request replacement citing ${usedClauses[0] ? `${usedClauses[0].doc_title} clause ${usedClauses[0].clause}` : "hire specification"}.`
        : upd?.state === "offhire" || (upd?.idle_days && upd.idle_days >= 2)
          ? `Return ${mach ? `${mach.label} (${mach.id})` : "machine"} if not needed in the next zone (${usedClauses[0] ? `${usedClauses[0].doc_title} clause ${usedClauses[0].clause}` : "notice clause"}).`
          : `Review ${mach ? `${mach.label} (${mach.id})` : "site update"} against ${usedClauses[0] ? `${usedClauses[0].doc_title} clause ${usedClauses[0].clause}` : "contract clauses"}.`;

    const rec: Recommendation = {
      id: uid("rec_"),
      machine_id: mId,
      zone_id: mach?.zone_id ?? zoneId,
      foreman_id: fmId,
      foreman_name: fmName,
      voice_log_id: voiceLog.id,
      foreman_input: transcript,
      extracted_points: upd
        ? [{ key: "Machine", value: mach ? `${mach.label} (${mach.id})` : upd.machine_id }, { key: "Status", value: upd.note }, ...(upd.idle_days != null ? [{ key: "Idle days", value: `${upd.idle_days} days` }] : [])]
        : extractedPoints,
      compared_clauses: usedClauses,
      comparison_summary: (idx === 0 && analysis?.comparison_summary) || `Compared foreman update on ${mId ?? "site"} against ${usedClauses.length} signed clause(s).`,
      recommendation: upd?.recommendation || fallbackRec,
      action: upd?.action ?? analysis?.action ?? (inferredType === "spec_mismatch" ? "replace_spec" : inferredType === "issue_report" || b.form?.stopped_working ? "hold_payment" : inferredType === "offhire_confirmation" ? "offhire" : "review"),
      confidence: voiceLog.confidence,
      model: analysis?.model ?? "rules-fallback",
      created_at: now,
    };
    await store.insert("recommendations", rec);
    createdRecs.push(rec);
  }

  const mainRec = createdRecs[0];
  await pushToKaya("foreman_recommendation", {
    recommendation_id: mainRec.id,
    machine_ids: allMachineIds,
    completed_zones: completedZones,
    foreman: fmName,
    recommendations: createdRecs.map((r) => ({ machine_id: r.machine_id, action: r.action, recommendation: r.recommendation })),
    extracted_points: extractedPoints,
    clauses: matchedClauses.map((c) => `${c.doc_title} cl.${c.clause}`),
    confidence: mainRec.confidence,
  });

  await store.insert("mcp_calls", {
    id: uid("mcp_"),
    caller: `Foreman App (${fmName})`,
    tool: "foreman_clause_compare",
    args: { machines: allMachineIds, completed_zones: completedZones, clauses: matchedClauses.length },
    response: { data: { recommendation: mainRec.recommendation, action: mainRec.action }, confidence: mainRec.confidence, citations: matchedClauses },
    ms: 0,
    note: translation.slice(0, 160),
    created_at: now,
  });

  const fallbackHiParts = allMachineIds.map((id) => {
    const u = aiUpdates.find((x) => x.machine_id === id);
    if (u?.idle_days) return `${id} ${u.idle_days} din idle`;
    return `${id} off`;
  });
  if (completedZones.length) fallbackHiParts.push(`${completedZones.map((z) => z.replace("zone-", "Zone ").toUpperCase()).join(", ")} complete`);
  const fallbackHi = `Samajh gaya. ${fallbackHiParts.length ? `${fallbackHiParts.join(", ")}. ` : ""}Koi photo bhejni hai?`;
  const fallbackEn = `Got it. ${fallbackHiParts.length ? `${fallbackHiParts.join(", ")}. ` : ""}Want to send a photo?`;

  const ensurePhotoQuestion = (text: string, q: string) => (text.includes("?") ? text : `${text.replace(/[.]+$/, "")}. ${q}`);

  return {
    voice_log: voiceLog,
    recommendation: mainRec,
    recommendations: createdRecs,
    machine_ids: allMachineIds,
    completed_zones: completedZones,
    ask_photo: analysis?.ask_photo ?? true,
    reply_hi: analysis?.reply_hi ? ensurePhotoQuestion(analysis.reply_hi, "Koi photo bhejni hai?") : fallbackHi,
    reply_en: analysis?.reply_en ? ensurePhotoQuestion(analysis.reply_en, "Want to send a photo?") : fallbackEn,
  };
}
