import { getStore } from "./store";
import type { DocClause } from "./types";

const SYN: Record<string, string[]> = {
  notice: ["notice", "off-hire", "offhire", "terminate"], offhire: ["off-hire", "notice", "collection"],
  rate: ["rate", "pay", "charge", "rent", "hire"], cost: ["rate", "charge", "pay"], price: ["rate", "charge"],
  hours: ["hour", "hours", "running"], cap: ["hour", "includes", "excess"], overtime: ["excess", "hour"],
  transport: ["mobilisation", "demobilisation", "delivery", "collection"], delivery: ["mobilisation", "delivery"],
  minimum: ["minimum"], period: ["period", "days"], spec: ["equipment", "specification", "class", "kva"], specification: ["equipment", "specification"],
  invoice: ["invoice", "arrears", "advance"], damage: ["damage", "liability"],
};

/** Keyword search over stored clauses. Returns the best matches with their source. */
export async function searchClauses(query: string, machineId?: string, limit = 8) {
  const all = await getStore().all("clauses");
  const words = query.toLowerCase().split(/[^a-z0-9-]+/).filter((w) => w.length > 2);
  const terms = new Set(words.flatMap((w) => [w, ...(SYN[w] ?? [])]));
  const scored = all
    .filter((c) => !machineId || !c.machine_id || c.machine_id === machineId)
    .map((c) => {
      const t = `${c.heading} ${c.text}`.toLowerCase();
      let score = 0;
      for (const w of terms) if (t.includes(w)) score += words.includes(w) ? 2 : 1;
      if (machineId && c.machine_id === machineId) score += 2;
      return { c, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map(({ c }) => cite(c));
}

export const cite = (c: DocClause) => ({ document: c.doc_title, clause: c.number, page: c.page, heading: c.heading, text: c.text, machine_id: c.machine_id ?? null });
