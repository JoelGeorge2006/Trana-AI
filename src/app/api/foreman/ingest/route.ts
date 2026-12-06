import { processForemanInput, type ForemanIngestBody } from "@/lib/foreman";
import { sessionFrom } from "@/lib/session";

export const maxDuration = 120;

/**
 * Common ingestion endpoint for the foreman phone app.
 * Takes speech text, audio, a scanned form or a photo, plus optional form fields.
 * Gemini extracts data points, compares them with signed document clauses,
 * and stores a recommendation for the project manager.
 * Needs a signed-in foreman or admin (Bearer token or session cookie).
 */
export async function POST(req: Request) {
  const session = sessionFrom(req);
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as ForemanIngestBody | null;
  if (!b || (!b.text?.trim() && !b.audio_b64 && !b.image_b64 && !b.form?.note?.trim() && !b.form?.spec_change?.trim() && !b.form?.stopped_working)) {
    return Response.json({ error: "Speech, audio, a photo, or form input is required." }, { status: 400 });
  }
  if (b.image_b64 && b.image_b64.length > 4_000_000) return Response.json({ error: "Photo is too large (max about 3 MB)." }, { status: 413 });
  if (session.role === "foreman") {
    b.foreman_id = session.uid;
    b.foreman_name = session.name;
    b.zone_id = b.zone_id ?? session.zone_id;
  }
  const result = await processForemanInput(b);
  return Response.json(result);
}
