import { after, connection } from "next/server";
import { requireSession } from "@/lib/session";
import { getStore } from "@/lib/store";
import { processVoiceLog, saveBlob } from "@/lib/voice";
import type { LogType, VoiceLog } from "@/lib/types";
import { uid } from "@/lib/util";

export const maxDuration = 120;

/** Phone app uploads a recorded voice log. Body: { audio_b64, mime, machine_id?, type?, duration_s? } */
export async function POST(req: Request) {
  const s = requireSession(req);
  if (s instanceof Response) return s;
  const b = (await req.json().catch(() => null)) as { audio_b64?: string; mime?: string; machine_id?: string; type?: LogType; duration_s?: number } | null;
  if (!b?.audio_b64 || !b.mime) return Response.json({ error: "audio_b64 and mime are required" }, { status: 400 });
  if (b.audio_b64.length > 6_000_000) return Response.json({ error: "Clip too long (max about 4 minutes)" }, { status: 413 });
  const store = getStore();
  const machine = b.machine_id ? await store.get("machines", b.machine_id) : null;
  const blobId = await saveBlob(b.audio_b64, b.mime);
  const log: VoiceLog = {
    id: uid("vl_"), foreman_id: s.uid, foreman_name: s.name, zone_id: machine?.zone_id ?? s.zone_id ?? "unknown", machine_id: machine?.id ?? null,
    type: b.type ?? "voice_note", status: "processing", transcript: "", translation_en: "", summary: "", language: "", confidence: 0,
    audio_blob_id: blobId, audio_mime: b.mime, duration_s: b.duration_s, created_at: new Date().toISOString(),
  };
  await store.insert("voice_logs", log);
  after(() => processVoiceLog(log.id, { type: b.type, machine_id: machine?.id }));
  return Response.json(log);
}

/** Lists voice logs (no audio). Filters: zone, machine, type. */
export async function GET(req: Request) {
  await connection();
  const s = requireSession(req);
  if (s instanceof Response) return s;
  const q = new URL(req.url).searchParams;
  let logs = await getStore().all("voice_logs");
  if (s.role === "foreman") logs = logs.filter((l) => l.foreman_id === s.uid);
  for (const k of ["zone_id", "machine_id", "type"] as const) { const v = q.get(k); if (v) logs = logs.filter((l) => l[k] === v); }
  return Response.json(logs.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 300));
}
