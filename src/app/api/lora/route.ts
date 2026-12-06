import { bad, gatewayFor } from "@/lib/auth";
import { processForemanInput } from "@/lib/foreman";
import { loraForm, parseLoraLine } from "@/lib/lora";
import { ensureSeeded } from "@/lib/store";

export const maxDuration = 120;

/**
 * LoRa base station → backend.
 * The bridge on the PM laptop reads lines from the LoRa receiver (USB serial) and posts them here.
 * Auth: Authorization: Bearer <secret> (GATEWAY_TOKENS="GW-01:<secret>").
 * Body: { line: "TR1|...", rssi?: number, snr?: number } or an array of these.
 * Reply: one result per line. "ack" is the client_id to send back over LoRa (optional).
 */
export async function POST(req: Request) {
  const gw = gatewayFor(req);
  if (!gw) return bad("Invalid or missing gateway token", 401);
  let body: unknown;
  try { body = await req.json(); } catch { return bad("Body must be JSON"); }
  const items = (Array.isArray(body) ? body : [body]) as { line?: string; rssi?: number; snr?: number }[];
  if (items.length > 100) return bad("Max 100 lines per request");
  const store = await ensureSeeded();
  const results = [];
  for (const it of items) {
    const r = typeof it?.line === "string" ? parseLoraLine(it.line) : null;
    if (!r) { results.push({ ok: false, error: "Not a Trana LoRa line (TR1|client_id|foreman|lang|machine|kind|text)" }); continue; }
    const user = await store.get("users", r.foreman_uid);
    if (!user) { results.push({ ok: false, ack: r.client_id, error: `Unknown foreman ${r.foreman_uid}` }); continue; }
    try {
      const out = await processForemanInput({
        text: r.text,
        lang: r.lang,
        channel: "lora",
        client_id: r.client_id,
        foreman_id: user.id,
        foreman_name: user.name,
        zone_id: user.zone_id ?? undefined,
        form: loraForm(r),
      });
      results.push({
        ok: true, ack: r.client_id, gateway: gw, rssi: it.rssi ?? null, snr: it.snr ?? null,
        duplicate: "duplicate" in out ? true : false,
        voice_log_id: out.voice_log.id, recommendation: out.recommendation?.recommendation ?? null,
      });
    } catch (e) {
      results.push({ ok: false, ack: r.client_id, error: (e as Error).message });
    }
  }
  return Response.json(Array.isArray(body) ? results : results[0]);
}
