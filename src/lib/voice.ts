import { getStore } from "./store";
import { transcribeAudio } from "./llm";
import type { Issue, VoiceLog } from "./types";
import { uid } from "./util";

/** Transcribes a stored voice log with Gemini and fills in text, translation and type. */
export async function processVoiceLog(id: string, hint?: { type?: string; machine_id?: string }) {
  const store = getStore();
  const log = await store.get("voice_logs", id);
  if (!log?.audio_blob_id) return;
  const blob = await store.get("blobs", log.audio_blob_id);
  if (!blob) return;
  try {
    const fleet = (await store.all("machines")).map((m) => m.id);
    const r = await transcribeAudio(blob.data, blob.mime.split(";")[0], fleet, hint);
    await store.update("voice_logs", id, {
      status: "done", transcript: r.transcript, translation_en: r.translation_en, summary: r.summary, language: r.language,
      confidence: Math.round(r.confidence * 100) / 100, type: (hint?.type as VoiceLog["type"]) ?? r.type, machine_id: log.machine_id ?? r.machine_id, model: r.model,
    });
  } catch (e) {
    await store.update("voice_logs", id, { status: "failed", error: (e as Error).message });
  }
}

export async function saveBlob(dataUrlOrB64: string, mime?: string) {
  const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrlOrB64);
  const id = uid("blob_");
  await getStore().insert("blobs", { id, mime: m ? m[1] : mime ?? "application/octet-stream", data: m ? m[2] : dataUrlOrB64, created_at: new Date().toISOString() });
  return id;
}

export const ISSUE_LABEL: Record<Issue["kind"], string> = { wrong_spec: "Wrong specification", damage: "Damage", not_working: "Not working", other: "Other issue" };
