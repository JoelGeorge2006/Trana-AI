import { after } from "next/server";
import { executeRun, ingestPacket, type RawPacket } from "@/lib/actions";
import { bad, gatewayFor } from "@/lib/auth";

export const maxDuration = 120;

/** Gateway → backend. Body: one packet or an array of packets (buffered while Wi-Fi was down). */
export async function POST(req: Request) {
  const gw = gatewayFor(req);
  if (!gw) return bad("Invalid or missing gateway token", 401);
  let body: unknown;
  try { body = await req.json(); } catch { return bad("Body must be JSON"); }
  const packets = (Array.isArray(body) ? body : [body]) as RawPacket[];
  if (packets.length > 500) return bad("Max 500 packets per request");
  const results = [];
  for (const p of packets) {
    if (!p || typeof p.id !== "string" || typeof p.seq !== "number") { results.push({ ack: false, error: "id (string) and seq (number) are required" }); continue; }
    try {
      const r = await ingestPacket(p, gw);
      if (r.run_id) after(() => executeRun(r.run_id!));
      results.push(r);
    } catch (e) {
      results.push({ ack: false, seq: p.seq, error: (e as Error).message });
    }
  }
  return Response.json(Array.isArray(body) ? results : results[0]);
}
