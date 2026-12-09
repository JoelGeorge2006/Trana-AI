import { compute, type World } from "@/lib/engine";
import { buildSeed } from "@/lib/seed";

/** A fixed moment so every run computes the same site. */
export const ANCHOR = Date.UTC(2026, 11, 9, 6, 0, 0);

const TABLES = [
  "voice_logs", "issues", "documents", "clauses", "recommendations", "sites", "zones", "vendors", "machines", "contracts", "schedule",
  "invoices", "usage_daily", "tag_state", "packets", "events", "photos", "actions", "emails", "llm_calls", "mcp_calls", "agent_runs",
] as const;

/** The sample site as the engine sees it, built from the seed with no database and no model. */
export function sampleWorld(anchor = ANCHOR): World {
  const seed = buildSeed(anchor) as Record<string, unknown[]>;
  const w = {} as Record<string, unknown[]>;
  for (const t of TABLES) w[t] = structuredClone(seed[t] ?? []);
  return w as unknown as World;
}

export const run = (w: World, at = ANCHOR) => compute(w, at);
