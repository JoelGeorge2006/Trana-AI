import { approveEmail } from "@/lib/actions";
import { bad, requirePin } from "@/lib/auth";
import { getStore } from "@/lib/store";

/** { action: "approve", subject?, body? } | { action: "discard" } */
export async function POST(req: Request, ctx: RouteContext<"/api/emails/[id]">) {
  const deny = requirePin(req);
  if (deny) return deny;
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { action?: string; subject?: string; body?: string };
  try {
    if (b.action === "approve") return Response.json(await approveEmail(id, { subject: b.subject, body: b.body }));
    if (b.action === "discard") { await getStore().remove("emails", id); return Response.json({ ok: true }); }
    return bad("action must be approve or discard");
  } catch (e) {
    return bad((e as Error).message, 500);
  }
}

export async function GET(_req: Request, ctx: RouteContext<"/api/emails/[id]">) {
  const { id } = await ctx.params;
  const e = await getStore().get("emails", id);
  if (!e) return new Response("Not found", { status: 404 });
  return new Response(e.attachment_csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="${e.attachment_name}"` } });
}
