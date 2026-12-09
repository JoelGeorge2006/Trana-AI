import { timingSafeEqual } from "node:crypto";
import { handleRpc } from "@/lib/mcp";

/** Write access (approve_action) needs Authorization: Bearer <MCP_WRITE_TOKEN>. Read tools stay open. */
function writeAccess(req: Request) {
  const token = process.env.MCP_WRITE_TOKEN ?? "";
  if (!token) return { canWrite: false, writeConfigured: false };
  const got = Buffer.from((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(token);
  return { canWrite: got.length === want.length && timingSafeEqual(got, want), writeConfigured: true };
}

export const maxDuration = 120;

/** MCP Streamable HTTP endpoint (stateless; JSON responses). */
export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const caller = req.headers.get("x-mcp-caller")?.slice(0, 60) || req.headers.get("user-agent")?.slice(0, 60) || "external";
  const note = req.headers.get("x-mcp-note")?.slice(0, 300) || undefined;
  const out = await handleRpc(body, caller, note ? decodeURIComponent(note) : undefined, writeAccess(req));
  if (out === null) return new Response(null, { status: 202 });
  return Response.json(out, { headers: { "Cache-Control": "no-store" } });
}

export function GET() {
  return new Response("This MCP server does not offer a server-to-client SSE stream. POST JSON-RPC messages to this URL.", { status: 405, headers: { Allow: "POST" } });
}

export function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
