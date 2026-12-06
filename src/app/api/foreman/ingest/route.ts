import { processForemanInput, type ForemanIngestBody } from "@/lib/foreman";

export const maxDuration = 60;

/**
 * Common ingestion endpoint for the foreman companion app:
 * takes multilingual voice + optional form inputs, extracts structured data points,
 * compares against signed document clauses with Gemini, and stores recommendations.
 */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as ForemanIngestBody | null;
  if (!b || (!b.text?.trim() && !b.audio_b64 && !b.form?.note?.trim() && !b.form?.spec_change?.trim() && !b.form?.stopped_working)) {
    return Response.json({ error: "Voice text, audio, or form input is required." }, { status: 400 });
  }
  const result = await processForemanInput(b);
  return Response.json(result);
}
