import { connection } from "next/server";
import { kayaStatus, pushToKaya } from "@/lib/kaya";
import { requireSession } from "@/lib/session";
import { ensureSeeded } from "@/lib/store";

export async function GET(req: Request) {
  await connection();
  const s = requireSession(req);
  if (s instanceof Response) return s;
  return Response.json(kayaStatus());
}

/** Syncs the latest foreman recommendations & open actions through the Kaya API pipeline. */
export async function POST(req: Request) {
  const s = requireSession(req, ["admin"]);
  if (s instanceof Response) return s;
  const store = await ensureSeeded();
  const [recs, actions] = await Promise.all([
    store.all("recommendations", { latest: 5 }),
    store.all("actions"),
  ]);
  const origin = process.env.PUBLIC_BASE_URL || new URL(req.url).origin;
  const result = await pushToKaya("trana_recommendations_sync", {
    recommendations: recs.map((r) => ({
      id: r.id,
      machine_id: r.machine_id,
      action: r.action,
      recommendation: r.recommendation,
      confidence: r.confidence,
      clauses: r.compared_clauses.map((c) => `${c.doc_title} cl.${c.clause}`),
    })),
    open_actions: actions.length,
  }, origin);
  return Response.json(result);
}
