import { after } from "next/server";
import { executeRun, queueRun } from "@/lib/actions";
import { foremanForZone } from "@/lib/foremen";
import { pushToKaya } from "@/lib/kaya";
import { bad } from "@/lib/auth";
import { sessionFrom } from "@/lib/session";
import { ensureSeeded } from "@/lib/store";
import { uid } from "@/lib/util";

export const maxDuration = 120;

/**
 * Foreman mobile photo + optional QR confirmation endpoint.
 * Body: { machine_id, data_url, scanned_qr?, zone_id?, foreman_id?, foreman_name?, synthetic? }
 */
export async function POST(req: Request) {
  const session = sessionFrom(req);
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as {
    machine_id?: string;
    data_url?: string;
    scanned_qr?: boolean;
    zone_id?: string;
    foreman_id?: string;
    foreman_name?: string;
    synthetic?: boolean;
  } | null;
  if (!b?.machine_id || !b.data_url) return bad("machine_id and data_url required");
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(b.data_url)) return bad("data_url must be a JPEG, PNG or WebP data URL");
  if (b.data_url.length > 4_000_000) return bad("Image too large (max ~3 MB after resize)");

  const store = await ensureSeeded();
  const machine = await store.get("machines", b.machine_id);
  if (!machine) return bad("Unknown machine");

  const now = new Date().toISOString();
  const fm = foremanForZone(b.zone_id ?? machine.zone_id);
  const fmName = b.foreman_name ?? fm.name;
  const fmId = b.foreman_id ?? fm.id;

  const photoId = uid("ph_");
  await store.insert("photos", {
    id: photoId,
    machine_id: machine.id,
    created_at: now,
    data_url: b.data_url,
    synthetic: !!b.synthetic,
    status: "pending",
  });

  const note = b.scanned_qr
    ? `Scanned QR and snapped hour-meter photo for ${machine.label} (${machine.id}).`
    : `Snapped hour-meter photo for ${machine.label} (${machine.id}).`;

  await store.insert("voice_logs", {
    id: uid("vl_"),
    foreman_id: fmId,
    foreman_name: fmName,
    zone_id: machine.zone_id,
    machine_id: machine.id,
    type: "voice_note",
    status: "done",
    transcript: note,
    translation_en: note,
    summary: note,
    language: "hi",
    confidence: 0.96,
    extracted_points: [
      { key: "Machine", value: `${machine.label} (${machine.id})` },
      { key: "QR verified", value: b.scanned_qr ? "Yes" : "Selected" },
      { key: "Photo ID", value: photoId },
    ],
    audio_blob_id: null,
    model: "foreman-camera",
    created_at: now,
  });

  const run = await queueRun("read_photo", { photo_id: photoId }, `run_${photoId}`);
  after(() => executeRun(run.id));

  await store.insert("mcp_calls", {
    id: uid("mcp_"),
    caller: `Foreman App (${fmName})`,
    tool: "foreman_qr_photo",
    args: { machine_id: machine.id, photo_id: photoId, scanned_qr: !!b.scanned_qr },
    response: { data: { recommendation: `Hour-meter photo queued for project manager (${machine.id}).` }, confidence: 0.96, citations: [] },
    ms: 0,
    note,
    created_at: now,
  });

  await pushToKaya("foreman_qr_photo", {
    machine_id: machine.id,
    photo_id: photoId,
    scanned_qr: !!b.scanned_qr,
    foreman: fmName,
  });

  return Response.json({
    ok: true,
    photo_id: photoId,
    run_id: run.id,
    machine_id: machine.id,
    reply_hi: b.scanned_qr
      ? "Photo aur QR mil gaye. Data project manager ko bhej diya."
      : "Photo mil gayi. Data project manager ko bhej diya.",
    reply_en: b.scanned_qr
      ? "Photo and QR received. Data sent to the project manager."
      : "Photo received. Data sent to the project manager.",
  });
}
