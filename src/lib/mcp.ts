/**
 * Minimal, spec-compliant MCP server over Streamable HTTP (stateless, JSON responses).
 * Implements initialize, ping, tools/list, tools/call. Every tool returns
 * { data, confidence, citations, needs_review, generated_at, site_time }.
 */
import { snapshot } from "./actions";
import { CONFIDENCE_THRESHOLD, type Decision, type Snapshot } from "./engine";
import { getStore } from "./store";
import { TYPE_LABEL, type Citation, type MachineType } from "./types";
import { fmtDate, uid } from "./util";
import { searchClauses } from "./clauses";

export const MCP_PROTOCOL = "2025-06-18";
const SUPPORTED = ["2025-06-18", "2025-03-26", "2025-11-25"];

const TYPES = Object.keys(TYPE_LABEL) as MachineType[];

export const TOOLS = [
  {
    name: "get_actions",
    title: "Off-hire / move / dispute queue",
    description:
      "Prioritised actions for rented site equipment: off-hire, move-instead-of-renting, invoice disputes and items needing human review. Each item has a ₹ savings range, confidence (0–1) and citations to contract clauses, schedule rows, sensor logs and invoice lines.",
    inputSchema: {
      type: "object",
      properties: {
        types: { type: "array", items: { type: "string", enum: ["offhire", "move", "dispute", "review"] }, description: "Filter by action type" },
        include_simulated: { type: "boolean", description: "Include the clearly-labelled simulated sample-site machines (default true)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_machine",
    title: "Machine evidence",
    description: "Status, working hours, idle time, zone, contract terms (with clause quotes), schedule links and invoices for one rented machine.",
    inputSchema: { type: "object", properties: { machine_id: { type: "string", description: "Fleet ID, e.g. SL-07" } }, required: ["machine_id"], additionalProperties: false },
  },
  {
    name: "audit_invoice",
    title: "Invoice audit",
    description: "Line-by-line check of a rental invoice against GPS exit times, sensor working hours, hour-meter photos and contract caps. Returns discrepancies and a dispute draft (not sent).",
    inputSchema: { type: "object", properties: { invoice_id: { type: "string", description: "e.g. INV-881" } }, required: ["invoice_id"], additionalProperties: false },
  },
  {
    name: "find_idle_equipment",
    title: "Idle equipment finder",
    description: "Before raising a new rental PO: is a same-type machine already on hire and idle somewhere on site? Returns candidates to move, or confirms renting is justified.",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: TYPES, description: "Equipment type" },
        zone: { type: "string", description: "Zone that needs it (zone-a … zone-d), optional" },
      },
      required: ["type"],
      additionalProperties: false,
    },
  },
  {
    name: "search_clauses",
    title: "Contract clause search",
    description: "Search the uploaded contracts, spec sheets and invoices for clauses. Returns document, clause number, page and verbatim text. Use it to ground every recommendation.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to look for, e.g. 'notice period off-hire' or 'hour cap extra hours'" },
        machine_id: { type: "string", description: "Optional fleet ID to prefer that machine's contract" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_foreman_recommendations",
    title: "Foreman voice & form inputs compared against clauses",
    description: "Returns foreman voice logs and form inputs, the extracted structured data points, matched signed agreement clauses, and the AI recommendations generated from comparing both.",
    inputSchema: {
      type: "object",
      properties: {
        machine_id: { type: "string", description: "Optional machine ID, e.g. SL-07" },
        limit: { type: "number", description: "Max items to return (default 6)" },
      },
      additionalProperties: false,
    },
  },
] as const;

const envelope = (snap: Snapshot, data: unknown, confidence: number, citations: Citation[], extra: Record<string, unknown> = {}) => ({
  data,
  confidence: Math.round(confidence * 100) / 100,
  needs_review: confidence < CONFIDENCE_THRESHOLD,
  citations,
  generated_at: snap.generated_at,
  site_time: new Date(snap.site_now).toISOString(),
  source_note: "Sample-site records are synthetic and flagged is_sample/simulated; live-tag data comes from hardware packets.",
  ...extra,
});

const slimDecision = (d: Decision) => ({
  key: d.key, type: d.type, title: d.title, summary: d.summary, machine_id: d.machine_id, invoice_id: d.invoice_id,
  savings_inr: d.savings, confidence: d.confidence, needs_review: d.needs_review, status: d.status, data_source: d.source, citations: d.citations,
});

export async function callTool(name: string, args: Record<string, unknown>) {
  const snap = await snapshot();
  switch (name) {
    case "get_actions": {
      const types = (args.types as string[] | undefined) ?? ["offhire", "move", "dispute", "review"];
      const sim = args.include_simulated !== false;
      const items = snap.decisions.filter((d) => d.status === "open" && types.includes(d.type) && (sim || d.source === "live_tag"));
      const conf = items.length ? Math.min(...items.filter((d) => !d.needs_review).map((d) => d.confidence), 1) : 1;
      return envelope(snap, { actions: items.map(slimDecision), at_stake_inr: snap.totals.at_stake }, conf, items.flatMap((d) => d.citations).slice(0, 40), {
        note: "Top-level confidence is the minimum over actionable items; items with needs_review=true must go to a human.",
      });
    }
    case "get_machine": {
      const id = String(args.machine_id ?? "").toUpperCase().replace(/^([A-Z]+)(\d)/, "$1-$2");
      const v = snap.machines.find((m) => m.id === id);
      if (!v) return envelope(snap, { error: `No machine ${args.machine_id} on hire at this site`, known: snap.machines.map((m) => m.id) }, 0, [], { needs_review: true });
      const c = snap.contracts.find((x) => x.id === v.contract_id);
      const voiceLogs = snap.voice_logs.filter((l) => l.machine_id === v.id).slice(-5);
      const recs = snap.recommendations.filter((r) => r.machine_id === v.id).slice(0, 3);
      const data = {
        id: v.id, label: v.label, type: v.type, data_source: v.source, status: v.status, zone: v.zone_name, vendor: v.vendor_name,
        on_hire_from: v.on_hire_from, offhired_at: v.offhired_at ?? null, idle_since: v.idle_since, idle_days: v.idle_days,
        day_rate_inr: Math.round(v.day_rate), idle_burn_inr: v.idle_burn, rehire_cost_inr: v.rehire_cost, break_even_days: v.break_even_days,
        next_cycle_start: v.next_cycle_start, notice_deadline: v.notice_deadline, next_need: v.next_need, idle_burn_forecast_inr: v.burn_forecast,
        foreman_voice_logs: voiceLogs.map((l) => ({ foreman: l.foreman_name, transcript: l.translation_en, type: l.type, at: l.created_at })),
        recommendations: recs.map((r) => ({ recommendation: r.recommendation, action: r.action, clauses: r.compared_clauses, confidence: r.confidence })),
        contract_terms: c?.fields.map((f) => ({ key: f.key, value: f.value, unit: f.unit, clause: f.clause, confidence: f.confidence, extracted_by: f.source })),
        decision: v.decision ? slimDecision(v.decision) : null,
      };
      const conf = v.decision?.confidence ?? (v.status === "no_signal" ? 0.3 : v.contract_conf);
      const cites: Citation[] = [...(v.decision?.citations ?? []), ...(c?.fields.map((f) => ({ kind: "contract" as const, doc_id: c.id, locator: `clause ${f.clause}`, quote: f.quote })) ?? [])];
      return envelope(snap, data, conf, cites);
    }
    case "audit_invoice": {
      const id = String(args.invoice_id ?? "").toUpperCase();
      const a = snap.audits.find((x) => x.invoice_id === id || x.number === id);
      if (!a) return envelope(snap, { error: `Invoice ${args.invoice_id} not found`, known: snap.audits.map((x) => x.number) }, 0, [], { needs_review: true });
      const findings = a.lines.flatMap((l) => l.findings.map((f) => ({ line: l.line_no, asset: l.raw_ref, ...f })));
      const draft = a.disputed_total > 0
        ? `Dispute of ₹${a.disputed_total.toLocaleString("en-IN")} on ${a.number}:\n` + findings.filter((f) => f.kind !== "unmatched").map((f) => `- Line ${f.line} (${f.asset}): ${f.text}`).join("\n")
        : null;
      return envelope(snap, {
        invoice: a.number, is_sample: a.is_sample, disputed_total_inr: a.disputed_total,
        lines: a.lines.map((l) => ({ line: l.line_no, machine_id: l.machine_id, raw_ref: l.raw_ref, billed: l.billed, hour_cap: l.hour_cap, photo_reading: l.photo, gps_exit: l.gps_exit, findings: l.findings.map((f) => ({ kind: f.kind, text: f.text, amount: f.amount, confidence: f.confidence })) })),
        dispute_draft: draft, unmatched_lines: findings.filter((f) => f.kind === "unmatched").map((f) => f.line),
      }, a.confidence, findings.flatMap((f) => f.citations));
    }
    case "find_idle_equipment": {
      const type = String(args.type) as MachineType;
      const zone = args.zone ? String(args.zone) : null;
      const idle = snap.machines
        .filter((m) => m.type === type && (m.status === "idle" || m.status === "red"))
        .sort((a, b) => b.idle_days - a.idle_days)
        .map((m) => ({
          machine_id: m.id, zone: m.zone_name, zone_id: m.zone_id, idle_days: m.idle_days, data_source: m.source,
          next_need: m.next_need ? `${m.next_need.name} ${fmtDate(m.next_need.p10)}–${fmtDate(m.next_need.p90)}` : null,
          free_until_next_need: !m.next_need || m.next_need.zone_id === zone,
        }));
      const pick = idle.find((m) => m.free_until_next_need) ?? null;
      const rec = pick
        ? `Don't rent. Move ${pick.machine_id} (${pick.zone}, idle ${pick.idle_days} d)${zone ? ` to ${snap.zones.find((z) => z.id === zone)?.name ?? zone}` : ""}.`
        : `No idle ${TYPE_LABEL[type]?.toLowerCase() ?? type} on site — renting is justified.`;
      const conf = pick ? (pick.data_source === "simulated" ? 0.9 : 0.95) : 0.9;
      const cites: Citation[] = idle.slice(0, 5).map((m) => ({ kind: m.data_source === "simulated" ? "usage" : "packet", doc_id: m.machine_id, locator: `idle ${m.idle_days} d`, quote: m.next_need ?? "no scheduled need" }));
      return envelope(snap, { recommendation: rec, candidates: idle }, conf, cites);
    }
    case "search_clauses": {
      const hits = await searchClauses(String(args.query ?? ""), args.machine_id ? String(args.machine_id) : undefined);
      return envelope(snap, { matches: hits, note: hits.length ? undefined : "No clause matches. Do not assume a term that is not written." }, hits.length ? 0.9 : 0.5,
        hits.map((h) => ({ kind: "contract" as const, doc_id: h.document, locator: `clause ${h.clause}${h.page ? `, page ${h.page}` : ""}`, quote: h.text })));
    }
    case "get_foreman_recommendations": {
      const mid = args.machine_id ? String(args.machine_id).toUpperCase().replace(/^([A-Z]+)(\d)/, "$1-$2") : null;
      const limit = Math.min(Math.max(Number(args.limit ?? 6), 1), 15);
      const list = snap.recommendations.filter((r) => !mid || r.machine_id === mid).slice(0, limit);
      const items = list.map((r) => {
        const vl = snap.voice_logs.find((v) => v.id === r.voice_log_id);
        return {
          id: r.id,
          foreman: r.foreman_name,
          machine_id: r.machine_id,
          voice_and_form_input: r.foreman_input,
          translation_en: vl?.translation_en ?? r.foreman_input,
          extracted_data_points: r.extracted_points,
          matched_clauses: r.compared_clauses,
          comparison_summary: r.comparison_summary,
          recommendation: r.recommendation,
          action: r.action,
          confidence: r.confidence,
          analyzed_by: r.model,
        };
      });
      const conf = items.length ? Math.min(...items.map((x) => x.confidence)) : 1;
      const cites: Citation[] = list.flatMap((r) => r.compared_clauses.map((c) => ({
        kind: "contract" as const,
        doc_id: c.doc_title,
        locator: `clause ${c.clause}${c.page ? `, page ${c.page}` : ""}`,
        quote: c.quote,
      })));
      return envelope(snap, {
        pipeline: "voice_and_form -> data_points -> clause_match -> ai_recommendation",
        count: items.length,
        recommendation: items[0]?.recommendation ?? "No active foreman recommendations.",
        items,
      }, conf, cites.slice(0, 20));
    }
    default:
      throw Object.assign(new Error(`Unknown tool ${name}`), { code: -32602 });
  }
}

type RpcReq = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

async function handleOne(req: RpcReq, caller: string, note?: string) {
  const isNotification = req.id === undefined || req.id === null;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: req.id, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id: req.id ?? null, error: { code, message } });
  try {
    switch (req.method) {
      case "initialize": {
        const asked = String(req.params?.protocolVersion ?? MCP_PROTOCOL);
        return ok({
          protocolVersion: SUPPORTED.includes(asked) ? asked : MCP_PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "trana-ai", title: "Trana AI — rental equipment off-hire intelligence", version: "0.1.0" },
          instructions: "Call get_foreman_recommendations for foreman voice/form vs clause recommendations, get_actions for the decision queue, find_idle_equipment before raising a rental PO, audit_invoice before paying a rental invoice. Respect needs_review=true: hand those to a human.",
        });
      }
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: TOOLS });
      case "tools/call": {
        const name = String(req.params?.name ?? "");
        const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
        const t0 = Date.now();
        let response: unknown;
        let isError = false;
        try {
          response = await callTool(name, args);
        } catch (e) {
          if ((e as { code?: number }).code === -32602) return err(-32602, (e as Error).message);
          response = { error: (e as Error).message };
          isError = true;
        }
        await getStore().insert("mcp_calls", { id: uid("mcp_"), caller, tool: name, args, response, ms: Date.now() - t0, note, created_at: new Date().toISOString() });
        return ok({ content: [{ type: "text", text: JSON.stringify(response) }], structuredContent: response, isError });
      }
      default:
        if (req.method?.startsWith("notifications/")) return null;
        return isNotification ? null : err(-32601, `Method not found: ${req.method}`);
    }
  } catch (e) {
    return err(-32603, (e as Error).message);
  }
}

export async function handleRpc(body: unknown, caller: string, note?: string) {
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((b) => handleOne(b as RpcReq, caller, note)))).filter(Boolean);
    return out.length ? out : null;
  }
  return handleOne(body as RpcReq, caller, note);
}
