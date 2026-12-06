import { llmConfigured, translateSpeech } from "@/lib/llm";
import { sessionFrom } from "@/lib/session";

export const maxDuration = 20;

/** Body: { text, to: "en" | "hi" } → { translation } */
export async function POST(req: Request) {
  if (!sessionFrom(req)) return Response.json({ error: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { text?: string; to?: "en" | "hi" } | null;
  const text = (b?.text ?? "").trim().slice(0, 400);
  if (!text) return Response.json({ translation: "" });
  if (!llmConfigured()) return Response.json({ error: "Live translation needs GEMINI_API_KEY." }, { status: 503 });
  try {
    return Response.json(await translateSpeech(text, b?.to === "hi" ? "hi" : "en"));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
