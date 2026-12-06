import { requireSession } from "@/lib/session";
import { getStore } from "@/lib/store";

/** { action: "resolve" } — site office closes the issue; the hold lifts. */
export async function POST(req: Request, ctx: RouteContext<"/api/issues/[id]">) {
  const s = requireSession(req, ["admin"]);
  if (s instanceof Response) return s;
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { action?: string };
  if (b.action !== "resolve") return Response.json({ error: "action must be resolve" }, { status: 400 });
  await getStore().update("issues", id, { status: "resolved", resolved_at: new Date().toISOString() });
  return Response.json({ ok: true });
}
