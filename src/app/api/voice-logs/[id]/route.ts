import { connection } from "next/server";
import { requireSession } from "@/lib/session";
import { getStore } from "@/lib/store";

export async function GET(req: Request, ctx: RouteContext<"/api/voice-logs/[id]">) {
  await connection();
  const s = requireSession(req);
  if (s instanceof Response) return s;
  const { id } = await ctx.params;
  const l = await getStore().get("voice_logs", id);
  return l ? Response.json(l) : Response.json({ error: "Not found" }, { status: 404 });
}
