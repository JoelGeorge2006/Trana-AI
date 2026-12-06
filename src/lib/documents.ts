import { pushToKaya } from "./kaya";
import { analyzeClausesForRecommendation, llmConfigured, splitClauses, type DocInput } from "./llm";
import { foremanForZone } from "./foremen";
import { getStore } from "./store";
import type { DocClause, DocRecord, Recommendation } from "./types";
import { uid } from "./util";

const IMPORTANT_TOPICS = new Set(["notice", "rates", "running_hours", "transport", "specification", "minimum_hire", "payment"]);

export function heuristicKeyPoints(clauses: DocClause[]): { label: string; value: string; clause: string }[] {
  const out: { label: string; value: string; clause: string }[] = [];
  for (const c of clauses) {
    if (!IMPORTANT_TOPICS.has(c.topic) && out.length >= 3) continue;
    const clean = c.text.replace(/^\d+\.\d+\s+/, "").trim();
    const label = c.heading || c.topic.replace(/_/g, " ");
    out.push({ label, value: clean.length > 90 ? `${clean.slice(0, 87)}...` : clean, clause: c.number });
    if (out.length >= 4) break;
  }
  return out;
}

function splitClausesFallback(text: string): { number: string; heading: string; text: string; page: number | null; topic: string }[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows: { number: string; heading: string; text: string; page: number | null; topic: string }[] = [];
  let heading = "General terms";
  for (const line of lines) {
    const h = /^(?:#+\s*|\d+\)\s*)(.*)$/.exec(line);
    if (h && !/^\d+\.\d+/.test(line)) { heading = h[1].trim(); continue; }
    const m = /^(\d+(?:\.\d+)?)[.):]?\s+(.*)$/.exec(line);
    const body = m ? m[2].trim() : line;
    const num = m ? m[1] : `${rows.length + 1}`;
    const topic = /notice|off-?hire|return/i.test(body) ? "notice"
      : /hour|meter|cap/i.test(body) ? "running_hours"
        : /rate|rent|₹|rs|fee/i.test(body) ? "rates"
          : /delivery|pickup|mob|transport/i.test(body) ? "transport"
            : /spec|height|kva|model/i.test(body) ? "specification"
              : "other";
    rows.push({ number: num, heading, text: `${num} ${body}`, page: 1, topic });
  }
  return rows;
}

export async function feedDocumentToGemini(docId: string): Promise<{ doc: DocRecord; recommendation: Recommendation; key_points: { label: string; value: string; clause: string }[] }> {
  const store = getStore();
  const doc = await store.get("documents", docId);
  if (!doc) throw new Error("Document not found");
  const [allClauses, voiceLogs, machines, existingRecs] = await Promise.all([
    store.all("clauses"),
    store.all("voice_logs"),
    store.all("machines"),
    store.all("recommendations"),
  ]);
  const docClauses = allClauses.filter((c) => c.doc_id === doc.id);
  const orderedClauses = [
    ...docClauses.filter((c) => IMPORTANT_TOPICS.has(c.topic)),
    ...docClauses.filter((c) => !IMPORTANT_TOPICS.has(c.topic)),
  ];
  const sortedLogs = [...voiceLogs].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const relevantLogs = doc.machine_id
    ? [...sortedLogs.filter((l) => l.machine_id === doc.machine_id), ...sortedLogs.filter((l) => l.machine_id !== doc.machine_id)].slice(0, 10)
    : sortedLogs.slice(0, 10);

  let analysis: Awaited<ReturnType<typeof analyzeClausesForRecommendation>> | null = null;
  if (llmConfigured() && orderedClauses.length > 0) {
    analysis = await analyzeClausesForRecommendation({
      docTitle: doc.title,
      machineId: doc.machine_id,
      clauses: orderedClauses,
      voiceLogs: relevantLogs,
      machines: machines.map((m) => ({ id: m.id, label: m.label, zone_id: m.zone_id })),
    }).catch(() => null);
  }

  const keyPoints = analysis?.key_points?.length ? analysis.key_points : heuristicKeyPoints(orderedClauses);
  const targetMachineId = analysis?.machine_id ?? doc.machine_id ?? relevantLogs[0]?.machine_id ?? null;
  const targetMachine = targetMachineId ? machines.find((m) => m.id === targetMachineId) : null;
  const zoneId = targetMachine?.zone_id ?? relevantLogs[0]?.zone_id ?? "zone-a";
  const matchedVoice = relevantLogs.find((l) => l.machine_id === targetMachineId) ?? relevantLogs[0];
  const fmFallback = foremanForZone(zoneId);
  const topClause = orderedClauses[0];
  const compared = analysis?.compared_clauses?.length
    ? analysis.compared_clauses
    : topClause
      ? [{ doc_title: doc.title, clause: topClause.number, page: topClause.page, quote: topClause.text.replace(/^\d+\.\d+\s+/, "") }]
      : [];

  const rec: Recommendation = {
    id: uid("rec_"),
    machine_id: targetMachineId,
    zone_id: zoneId,
    foreman_id: matchedVoice?.foreman_id ?? fmFallback.id,
    foreman_name: analysis?.foreman_name || matchedVoice?.foreman_name || fmFallback.name,
    voice_log_id: matchedVoice?.id,
    foreman_input: analysis?.foreman_input || matchedVoice?.translation_en || matchedVoice?.transcript || `Checked terms from ${doc.title}.`,
    extracted_points: keyPoints.map((kp) => ({ key: kp.label, value: `${kp.value} (Cl. ${kp.clause})` })),
    compared_clauses: compared,
    comparison_summary: analysis?.comparison_summary || `Extracted ${keyPoints.length} key clauses from ${doc.title} and compared against site voice logs.`,
    recommendation: analysis?.recommendation || `Apply extracted terms from ${doc.title}${targetMachine ? ` for ${targetMachine.label} (${targetMachine.id})` : ""} (${topClause ? `Clause ${topClause.number}` : "contract clauses"}).`,
    action: analysis?.action ?? "review",
    confidence: analysis?.confidence ?? 0.9,
    model: analysis?.model ?? "rules-fallback",
    created_at: new Date().toISOString(),
  };

  // Replace previous auto-generated recommendation for this exact doc title if not acted on yet, else insert fresh.
  const duplicate = existingRecs.find((r) => r.status !== "done" && r.compared_clauses.some((c) => c.doc_title === doc.title) && r.id.startsWith("rec_"));
  if (!duplicate) await store.insert("recommendations", rec);
  else await store.upsert("recommendations", { ...rec, id: duplicate.id });

  await store.update("documents", doc.id, { key_points: keyPoints, fed_to_gemini: true });
  await store.insert("mcp_calls", {
    id: uid("mcp_"),
    caller: "Document Clause Extractor",
    tool: "foreman_clause_compare",
    args: { document: doc.title, clauses: orderedClauses.length, machine_id: targetMachineId },
    response: { data: { recommendation: rec.recommendation, action: rec.action }, confidence: rec.confidence, citations: rec.compared_clauses },
    ms: 0,
    note: `Extracted ${keyPoints.length} key points from ${doc.title} and fed to ${rec.model}`,
    created_at: new Date().toISOString(),
  });
  await pushToKaya("document_clause_recommendation", {
    doc_id: doc.id,
    doc_title: doc.title,
    machine_id: targetMachineId,
    key_points: keyPoints,
    recommendation: rec.recommendation,
  });

  const updated = (await store.get("documents", doc.id)) ?? doc;
  return { doc: updated, recommendation: rec, key_points: keyPoints };
}

export async function processAndFeedDocument(doc: DocRecord, input: DocInput) {
  const store = getStore();
  try {
    let clausesList: { number: string; heading: string; text: string; page: number | null; topic: string }[] = [];
    let inferredKind = doc.kind;
    let usedModel = "parser";
    if (llmConfigured()) {
      try {
        const r = await splitClauses(input, doc.title);
        clausesList = r.clauses;
        if (doc.kind === "other") inferredKind = r.kind as DocRecord["kind"];
        usedModel = r.model;
      } catch {
        if ("text" in input) clausesList = splitClausesFallback(input.text);
      }
    } else if ("text" in input) {
      clausesList = splitClausesFallback(input.text);
    }

    for (const [i, c] of clausesList.entries()) {
      await store.insert("clauses", {
        id: `cl-${doc.id}-${i}`,
        doc_id: doc.id,
        doc_title: doc.title,
        number: c.number,
        heading: c.heading,
        text: c.text,
        page: c.page,
        topic: c.topic,
        machine_id: doc.machine_id,
      });
    }
    await store.update("documents", doc.id, {
      status: "ready",
      clause_count: clausesList.length,
      kind: inferredKind,
      model: usedModel,
    });
    await feedDocumentToGemini(doc.id);
  } catch (e) {
    await store.update("documents", doc.id, { status: "failed", error: (e as Error).message });
  }
}
