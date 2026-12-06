import { feedDocumentToGemini } from "@/lib/documents";
import { requireSession } from "@/lib/session";

export const maxDuration = 120;

/** Feed a document's important extracted clauses + foreman voice logs into Gemini to create/update a recommendation. */
export async function POST(req: Request) {
  const s = requireSession(req, ["admin"]);
  if (s instanceof Response) return s;
  const b = (await req.json().catch(() => null)) as { doc_id?: string } | null;
  if (!b?.doc_id) return Response.json({ error: "doc_id required" }, { status: 400 });
  try {
    const out = await feedDocumentToGemini(b.doc_id);
    return Response.json({ ok: true, ...out });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
