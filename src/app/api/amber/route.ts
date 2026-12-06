import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { requireSession } from "@/lib/session";

export const maxDuration = 120;

/**
 * Scripted stand-in for Kaya's Amber procurement agent. It is a REAL MCP client
 * (official SDK) talking to this deployment's /api/mcp over HTTP; only the
 * sequence of questions is scripted. Every call is logged to the MCP console.
 */
const SCRIPT: { note: string; tool: string; args: Record<string, unknown> }[] = [
  { note: "Matching foreman voice & form inputs against signed contract clauses to generate recommendations.", tool: "get_foreman_recommendations", args: { limit: 5 } },
  { note: "Site requested a scissor lift for Zone C (Level 3 MEP). Checking for idle units before raising a PO.", tool: "find_idle_equipment", args: { type: "scissor_lift", zone: "zone-c" } },
  { note: "Vendor invoice INV-881 is due. Auditing before approving payment.", tool: "audit_invoice", args: { invoice_id: "INV-881" } },
  { note: "Vendor invoice INV-902 (hour-capped DG set) is due. Auditing before approving payment.", tool: "audit_invoice", args: { invoice_id: "INV-902" } },
  { note: "Daily sweep: which rentals should stop today?", tool: "get_actions", args: { types: ["offhire", "move", "dispute"] } },
  { note: "Checking the 10 m Scissor Lift (SL-07) voice logs and clauses before the site meeting.", tool: "get_machine", args: { machine_id: "SL-07" } },
];

export async function POST(req: Request) {
  const s = requireSession(req, ["admin"]);
  if (s instanceof Response) return s;
  const base = process.env.PUBLIC_BASE_URL || new URL(req.url).origin;
  const url = new URL("/api/mcp", base);
  const transcript: { note: string; tool: string; ok: boolean; ms: number; confidence?: number; needs_review?: boolean; error?: string }[] = [];
  let tools: string[] = [];
  for (const [i, step] of SCRIPT.entries()) {
    const t0 = Date.now();
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { "x-mcp-caller": "Amber (scripted demo client)", "x-mcp-note": encodeURIComponent(step.note) } },
    });
    const client = new Client({ name: "amber-scripted-demo", version: "0.1.0" });
    try {
      await client.connect(transport);
      if (i === 0) tools = (await client.listTools()).tools.map((t) => t.name);
      const res = await client.callTool({ name: step.tool, arguments: step.args });
      const sc = res.structuredContent as { confidence?: number; needs_review?: boolean } | undefined;
      transcript.push({ note: step.note, tool: step.tool, ok: !res.isError, ms: Date.now() - t0, confidence: sc?.confidence, needs_review: sc?.needs_review });
    } catch (e) {
      transcript.push({ note: step.note, tool: step.tool, ok: false, ms: Date.now() - t0, error: (e as Error).message });
    } finally {
      await client.close().catch(() => {});
    }
  }
  return Response.json({ server: url.toString(), tools, transcript });
}
