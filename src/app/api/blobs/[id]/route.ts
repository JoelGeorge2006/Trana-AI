import { getStore } from "@/lib/store";
import { sessionFrom } from "@/lib/session";

/** Audio clips and issue photos. Signed-in users only. */
export async function GET(req: Request, ctx: RouteContext<"/api/blobs/[id]">) {
  if (!sessionFrom(req)) return new Response("Sign in first", { status: 401 });
  const { id } = await ctx.params;
  const b = await getStore().get("blobs", id);
  if (!b) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(b.data, "base64"), { headers: { "Content-Type": b.mime, "Cache-Control": "private, max-age=3600" } });
}
