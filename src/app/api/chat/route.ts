import type { Content } from "@google/genai";
import { callTool, TOOLS } from "@/lib/mcp";
import { llmConfigured, runAgent, type AgentTool } from "@/lib/llm";
import { requireSession } from "@/lib/session";
import { getStore } from "@/lib/store";
import { uid } from "@/lib/util";

export const maxDuration = 60;

const SYSTEM = `You are Trana AI's rental-decision advisor for a construction site. You answer the site office (project manager), the same way Kaya AI's Amber procurement agent would use Trana AI.

Rules:
- Get every fact from the tools. Never invent a machine, vendor, number, date or clause.
- Before you recommend anything, call search_clauses and cite the clause: document title, clause number and page.
- If no clause supports a point, say "No clause found" for that point.
- Give rental decisions: which machines to off-hire, keep or move; which hire period or invoice to accept, pay or dispute.
- Format the answer as three short lists: "Recommend", "Do not", "Needs a person" (use the tools' needs_review flags and any confidence below 0.80).
- Short sentences. Indian rupee amounts as given by the tools. Quote each item's confidence.`;

/** Body: { messages: [{ role: "user" | "model", text }] } */
export async function POST(req: Request) {
  const s = requireSession(req, ["admin"]);
  if (s instanceof Response) return s;
  const b = (await req.json().catch(() => null)) as { messages?: { role: "user" | "model"; text: string }[] } | null;
  const msgs = (b?.messages ?? []).slice(-12);
  if (!msgs.length) return Response.json({ error: "messages required" }, { status: 400 });
  const store = getStore();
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
    const out = await runAgent(SYSTEM, history, tools);
    return Response.json(out);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
