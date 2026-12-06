import { getStore } from "./store";
import { uid } from "./util";

/**
 * Kaya API connector.
 * Uses KAYA_API_URL and KAYA_API_KEY when present; runs in placeholder mode
 * when KAYA_API_KEY is unset so the pipeline can be wired up without a key.
 */
export function kayaStatus() {
  const endpoint = (process.env.KAYA_API_URL || "https://api.kaya.ai/v1").replace(/\/+$/, "");
  const key = process.env.KAYA_API_KEY?.trim() || "";
  return {
    configured: Boolean(key && !key.startsWith("replace-with")),
    endpoint,
    mode: key && !key.startsWith("replace-with") ? ("live" as const) : ("placeholder" as const),
  };
}

export async function pushToKaya(event: string, payload: Record<string, unknown>, baseOrigin?: string) {
  const st = kayaStatus();
  const body = {
    source: "trana-ai",
    event,
    mcp_endpoint: baseOrigin ? `${baseOrigin}/api/mcp` : "/api/mcp",
    sent_at: new Date().toISOString(),
    payload,
  };

  if (!st.configured) {
    return {
      ok: true,
      dispatched: false,
      mode: "placeholder" as const,
      endpoint: st.endpoint,
      message: "KAYA_API_KEY is not set; payload prepared locally for Kaya MCP (no external request sent).",
      body,
    };
  }

  const t0 = Date.now();
  try {
    const res = await fetch(`${st.endpoint}/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.KAYA_API_KEY}`,
      },
      body: JSON.stringify(body),
    });
    const text = await res.text().catch(() => "");
    await getStore().insert("mcp_calls", {
      id: uid("mcp_"),
      caller: "Kaya API Pipeline",
      tool: event,
      args: { endpoint: st.endpoint, status: res.status },
      response: { data: { status: res.status, ok: res.ok, body: text.slice(0, 300) }, confidence: res.ok ? 1 : 0.5 },
      ms: Date.now() - t0,
      note: `Pushed ${event} to ${st.endpoint}`,
      created_at: new Date().toISOString(),
    });
    return { ok: res.ok, dispatched: res.ok, mode: "live" as const, status: res.status, endpoint: st.endpoint, body: text.slice(0, 300) };
  } catch (e) {
    return { ok: false, dispatched: false, mode: "live" as const, endpoint: st.endpoint, message: (e as Error).message };
  }
}
