import type { Content } from "@google/genai";
import { callTool, TOOLS } from "@/lib/mcp";
import { llmConfigured, runAgent, type AgentTool } from "@/lib/llm";
import { requireSession } from "@/lib/session";
import { getStore } from "@/lib/store";
import { uid } from "@/lib/util";

export const maxDuration = 120;

const SYSTEM = `You are Trana AI's rental advisor for a construction site. You work alongside Kaya's Amber MCP server.

Rules:
- Get every fact from the MCP tools. Never invent a machine, vendor, number, date, foreman or clause.
- Call get_foreman_recommendations first whenever asked about site updates, active recommendations, or what foremen reported; call search_clauses and cite the document title and clause number.
- Use simple, everyday English (never heavy commercial jargon). Refer to people by their full name (e.g. Ramesh Kumar, Suresh Verma) and machines by full name + ID (e.g. 10 m Scissor Lift (SL-07)).
- Give clear recommendations: which machines to return (off-hire), keep or move; which invoices to pay or dispute.
- Format the answer cleanly with three short headings: "Recommend", "Do not", "Needs a check" (include items where needs_review is true or confidence is under 0.80).
- Keep sentences short, cite Indian rupee amounts as returned by the tools, and mention confidence.`;

/** Body: { messages: [{ role: "user" | "model", text }] } */
export async function POST(req: Request) {
  const s = requireSession(req, ["admin"]);
  if (s instanceof Response) return s;
  const b = (await req.json().catch(() => null)) as { messages?: { role: "user" | "model"; text: string }[] } | null;
  const msgs = (b?.messages ?? []).slice(-12);
  if (!msgs.length) return Response.json({ error: "messages required" }, { status: 400 });
  const store = getStore();
  const recentRecs = (await store.all("recommendations", { latest: 10 })).reverse();
  const sysWithRecs = recentRecs.length
    ? `${SYSTEM}\n\nLatest foreman inputs compared against signed clauses (from the common server):\n${recentRecs.map((r) => `- [${r.machine_id ?? r.zone_id}] ${r.foreman_name}: "${r.foreman_input}" -> ${r.recommendation} (clauses: ${r.compared_clauses.map((c) => `${c.doc_title} cl.${c.clause}`).join(", ") || "none"}, conf ${r.confidence})`).join("\n")}`
    : SYSTEM;
  const log = async (tool: string, args: unknown, response: unknown, ms: number) =>
    store.insert("mcp_calls", { id: uid("mcp_"), caller: "Trana Chat (Gemini)", tool, args, response, ms, note: msgs[msgs.length - 1].text.slice(0, 200), created_at: new Date().toISOString() });

  const tools: AgentTool[] = TOOLS.map((t) => ({
    name: t.name, description: t.description, parameters: t.inputSchema as unknown as Record<string, unknown>,
    run: async (args) => { const t0 = Date.now(); const r = await callTool(t.name, args); await log(t.name, args, r, Date.now() - t0); return r; },
  }));

  if (!llmConfigured()) {
    // No model: answer from the rules engine only, and say so.
    const t0 = Date.now();
    const r = (await callTool("get_actions", {})) as { data: { actions: { title: string; summary: string; confidence: number; needs_review: boolean }[] } };
    await log("get_actions", {}, r, Date.now() - t0);
    const acts = r.data.actions;
    const text = ["GEMINI_API_KEY is not set, so this is the rules engine's answer without a language model.", "",
      "Recommend:", ...acts.filter((a) => !a.needs_review).slice(0, 5).map((a) => `- ${a.title} (confidence ${a.confidence})`),
      "", "Needs a person:", ...acts.filter((a) => a.needs_review).slice(0, 5).map((a) => `- ${a.title}`)].join("\n");
    return Response.json({ text, steps: [{ tool: "get_actions", args: {}, result: r, ms: Date.now() - t0 }], model: "rules-only" });
  }

  const history: Content[] = msgs.map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
  try {
    const out = await runAgent(sysWithRecs, history, tools);
    return Response.json(out);
  } catch (e) {
    // Graceful MCP-backed response if upstream Gemini endpoints are temporarily unavailable (e.g. 503 spike).
    const t0 = Date.now();
    const recRes = (await callTool("get_foreman_recommendations", { limit: 5 })) as {
      data?: { items?: { foreman: string; machine_id: string | null; recommendation: string; action: string; matched_clauses: { doc_title: string; clause: string }[]; confidence: number }[] };
    };
    const ms = Date.now() - t0;
    await log("get_foreman_recommendations", { limit: 5 }, recRes, ms);
    const items = recRes.data?.items ?? [];
    if (items.length) {
      const text = [
        "Gemini temporarily hit a high-demand spike; here is the verified output directly from Kaya MCP & matched clauses:",
        "",
        "Recommend:",
        ...items.filter((x) => x.action !== "keep").map((x) => `- ${x.foreman} (${x.machine_id ?? "Site"}): ${x.recommendation} (${x.matched_clauses.map((c) => `${c.doc_title} Cl. ${c.clause}`).join(", ") || "No clause"}; conf ${x.confidence})`),
        "",
        "Keep / monitor:",
        ...items.filter((x) => x.action === "keep").map((x) => `- ${x.foreman} (${x.machine_id ?? "Site"}): ${x.recommendation}`),
      ].join("\n");
      return Response.json({ text, steps: [{ tool: "get_foreman_recommendations", args: { limit: 5 }, result: recRes, ms }], model: "kaya-mcp-fallback" });
    }
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
