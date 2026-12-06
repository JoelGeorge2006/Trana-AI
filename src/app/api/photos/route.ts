import { after } from "next/server";
import { executeRun, queueRun } from "@/lib/actions";
import { bad, requirePin } from "@/lib/auth";
import { getStore } from "@/lib/store";
import { uid } from "@/lib/util";

export const maxDuration = 120;

/** Foreman uploads an hour-meter photo (client downsizes to ≤1600px JPEG). Body: { machine_id, data_url, synthetic? } */
export async function POST(req: Request) {
  const deny = requirePin(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => null)) as { machine_id?: string; data_url?: string; synthetic?: boolean } | null;
  if (!b?.machine_id || !b.data_url) return bad("machine_id and data_url required");
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(b.data_url)) return bad("data_url must be a JPEG, PNG or WebP data URL");
  if (b.data_url.length > 4_000_000) return bad("Image too large (max ~3 MB after resize)");
  const store = getStore();
  if (!(await store.get("machines", b.machine_id))) return bad("Unknown machine");
  const id = uid("ph_");
  await store.insert("photos", { id, machine_id: b.machine_id, created_at: new Date().toISOString(), data_url: b.data_url, synthetic: !!b.synthetic, status: "pending" });
  const run = await queueRun("read_photo", { photo_id: id }, `run_${id}`);
  after(() => executeRun(run.id));
  return Response.json({ id, run_id: run.id });
}
