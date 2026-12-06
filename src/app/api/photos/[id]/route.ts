import { sessionFrom } from "@/lib/session";
import { getStore } from "@/lib/store";

export async function GET(req: Request, ctx: RouteContext<"/api/photos/[id]">) {
  if (!sessionFrom(req)) return new Response("Sign in first", { status: 401 });
  const { id } = await ctx.params;
  const p = await getStore().get("photos", id);
  const m = p && /^data:(image\/[a-z]+);base64,(.+)$/.exec(p.data_url);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(m[2], "base64"), { headers: { "Content-Type": m[1], "Cache-Control": "private, max-age=3600" } });
}
