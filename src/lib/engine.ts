/**
 * Trana AI decision engine.
 * The numbers are deterministic arithmetic over evidence (sensor logs, contract clauses,
 * schedule rows, invoices) so every figure can be traced to a citation. LLMs are used
 * upstream (document/photo understanding) and downstream (drafting), never to invent numbers.
 */
import { simHoursOn } from "./sim";
import type { Store } from "./store";
import {
  Citation, Contract, ContractKey, Invoice, Machine, MachineSource, ScheduleActivity, Status, Tables, TYPE_LABEL,
} from "./types";
import { DAY, fmtDate, fmtDateTime, inr, inrRange, istDate, istMidnight, ms, round1 } from "./util";

export const CONFIDENCE_THRESHOLD = 0.8;
const LIVE_FRESH_MS = 3 * 60_000;
const LIVE_STALE_MS = 15 * 60_000;
const HORIZON_DAYS = 60;

export type World = { [K in Exclude<keyof Tables, "users" | "blobs">]: Tables[K][] };

export async function loadWorld(s: Store): Promise<World> {
  const [sites, zones, vendors, machines, contracts, schedule, invoices, usage_daily, tag_state, events, photos, actions, emails] =
    await Promise.all([
      s.all("sites"), s.all("zones"), s.all("vendors"), s.all("machines"), s.all("contracts"), s.all("schedule"),
      s.all("invoices"), s.all("usage_daily"), s.all("tag_state"), s.all("events"), s.all("photos"), s.all("actions"),
      s.all("emails"),
    ]);
  const [packets, llm_calls, mcp_calls, agent_runs, issues, voice_logs, documents, clauses] = await Promise.all([
    s.all("packets", { latest: 40 }), s.all("llm_calls", { latest: 200 }), s.all("mcp_calls", { latest: 60 }),
    s.all("agent_runs", { latest: 30 }), s.all("issues"), s.all("voice_logs", { latest: 500 }), s.all("documents"), s.all("clauses"),
  ]);
  return {
    sites, zones, vendors, machines, contracts, schedule, invoices, usage_daily, tag_state, events,
    photos: photos.map((p) => ({ ...p, data_url: "" })), actions, emails, packets, llm_calls, mcp_calls, agent_runs,
    issues, voice_logs, documents, clauses,
  };
}

export interface Range { low: number; high: number }

export interface Decision {
  key: string;
  type: "issue" | "offhire" | "move" | "keep" | "dispute" | "review";
  machine_id?: string;
  invoice_id?: string;
  source: MachineSource;
  title: string;
  summary: string;
  savings: Range | null;
  confidence: number;
  needs_review: boolean;
  urgency_days: number;
  citations: Citation[];
  facts: Record<string, unknown>;
  status: "open" | "drafted" | "approved" | "dismissed" | "done" | "credit_received";
}

export interface AuditFinding {
  kind: "days" | "hours" | "meter" | "unmatched" | "hold";
  text: string;
  amount: number;
  confidence: number;
  citations: Citation[];
}

export interface AuditLine {
  line_no: number;
  machine_id: string | null;
  raw_ref: string;
  billed: { from: string; to: string; days: number; hours?: number; meter_start?: number; meter_end?: number; amount: number };
  sensor_hours: number | null;
  sensor_coverage: number | null;
  hour_cap: number | null;
  photo: { id: string; reading: number | null; low: number | null; high: number | null; confidence: number; at: string; synthetic: boolean; status: string } | null;
  gps_exit: string | null;
  offhire_at: string | null;
  findings: AuditFinding[];
}

export interface InvoiceAudit {
  invoice_id: string;
  number: string;
  vendor_id: string;
  is_sample: boolean;
  lines: AuditLine[];
  disputed_total: number;
  confidence: number;
}

export interface MachineView extends Machine {
  status: Status;
  vendor_name: string;
  zone_name: string;
  live: { last_seen: string; stale: boolean; bat?: number; rssi?: number; gw?: string; dev_sim: boolean; on_site: boolean; lat?: number; lon?: number } | null;
  idle_since: string | null;
  idle_days: number;
  day_rate: number;
  idle_burn: number;
  rehire_cost: number;
  break_even_days: number;
  next_cycle_start: string;
  notice_deadline: string;
  next_need: { activity_id: string; name: string; p10: string; p50: string; p90: string; zone_id: string } | null;
  burn_forecast: Range | null;
  daily: { date: string; hours: number }[];
  hours_today: number;
  overbilled: boolean;
  decision: Decision | null;
  open_issue: Tables["issues"] | null;
  contract_conf: number;
}

export interface Snapshot {
  generated_at: string;
  real_now: number;
  site_now: number;
  time_offset_ms: number;
  store_kind: string;
  site: Tables["sites"];
  totals: {
    daily_burn: { live: number; sim: number };
    leak_per_sec: { live: number; sim: number };
    idle_burn: { live: number; sim: number };
    verified_savings: { live: number; sim: number };
    at_stake: Range;
    counts: Record<Status, number>;
  };
  machines: MachineView[];
  decisions: Decision[];
  audits: InvoiceAudit[];
  zones: Tables["zones"][];
  vendors: Tables["vendors"][];
  contracts: Contract[];
  schedule: ScheduleActivity[];
  invoices: Invoice[];
  emails: Tables["emails"][];
  events: Tables["events"][];
  photos: Tables["photos"][];
  packets: Tables["packets"][];
  mcp_calls: Tables["mcp_calls"][];
  llm: { calls: Tables["llm_calls"][]; total_usd: number; by_model: Record<string, { n: number; usd: number; avg_ms: number }> };
  agent_runs: Tables["agent_runs"][];
  llm_configured: boolean;
  issues: Tables["issues"][];
  voice_logs: Tables["voice_logs"][];
  documents: Tables["documents"][];
  clauses: Tables["clauses"][];
}

// -------------------------------------------------------------- helpers
function terms(c: Contract | undefined) {
  const get = (k: ContractKey) => c?.fields.find((f) => f.key === k);
  const v = (k: ContractKey, d: number) => {
    const f = get(k);
    return f && f.value != null ? f.value : d;
  };
  const cite = (k: ContractKey): Citation | null => {
    const f = get(k);
    return f && c ? { kind: "contract", doc_id: c.id, locator: `clause ${f.clause}`, quote: f.quote } : null;
  };
  const used: ContractKey[] = ["rate_per_cycle", "cycle_days", "notice_days", "mob_demob"];
  const conf = Math.min(...used.map((k) => (get(k)?.value != null ? get(k)!.confidence : 0.3)));
  return {
    rate: v("rate_per_cycle", 0), cycle: Math.max(1, v("cycle_days", 28)), min: v("min_hire_days", 0),
    notice: v("notice_days", 0), mob: v("mob_demob", 0),
    cap: get("hour_cap")?.value ?? null, ehr: get("extra_hour_rate")?.value ?? null, cite, conf,
  };
}

/** Number of hire-period starts in [a, b) for a hire that began at `start`. */
function cycleStartsIn(start: number, cycleDays: number, a: number, b: number) {
  if (b <= a) return 0;
  const P = cycleDays * DAY;
  const first = Math.max(0, Math.ceil((a - start) / P));
  const last = Math.ceil((b - start) / P) - 1;
  return Math.max(0, last - first + 1);
}
function nextCycleStart(start: number, cycleDays: number, t: number) {
  const P = cycleDays * DAY;
  return start + Math.max(1, Math.ceil((t - start) / P)) * P;
}
const r2 = (x: number) => Math.round(x * 100) / 100;

// -------------------------------------------------------------- compute
export function compute(w: World, realNow = Date.now(), opts: { storeKind?: string; llmConfigured?: boolean } = {}): Snapshot {
  const site = w.sites[0];
  const offset = site?.time_offset_ms ?? 0;
  const now = realNow + offset;
  const zoneName = (id?: string) => w.zones.find((z) => z.id === id)?.name ?? id ?? "Unknown zone";
  const vendorName = (id: string) => w.vendors.find((v) => v.id === id)?.name ?? id;
  const contractOf = (m: Machine) => w.contracts.find((c) => c.id === m.contract_id);
  const actionOf = (key: string) => w.actions.find((a) => a.id === key);

  const usageByMachine = new Map<string, Map<string, number>>();
  for (const u of w.usage_daily) {
    if (!usageByMachine.has(u.machine_id)) usageByMachine.set(u.machine_id, new Map());
    usageByMachine.get(u.machine_id)!.set(u.date, u.hours);
  }
  const hoursOn = (m: Machine, date: string) =>
    m.source === "simulated" ? simHoursOn(m, date) : usageByMachine.get(m.id)?.get(date) ?? 0;
  const hoursBetween = (m: Machine, a: number, b: number) => {
    let total = 0, covered = 0, days = 0;
    for (let t = istMidnight(a); t < b; t += DAY) {
      const d = istDate(t);
      days++;
      if (m.source === "simulated") { total += simHoursOn(m, d); covered++; }
      else {
        const h = usageByMachine.get(m.id)?.get(d);
        if (h != null) { total += h; covered++; }
      }
    }
    return { hours: round1(total), coverage: days ? covered / days : 0 };
  };

  const leftSite = (id: string) => w.events.filter((e) => e.machine_id === id && e.kind === "left_site").sort((a, b) => ms(b.at) - ms(a.at))[0];

  // ---- pass 1: base machine state
  const views: MachineView[] = w.machines.map((m) => {
    const c = contractOf(m);
    const T = terms(c);
    const hireStart = ms(m.on_hire_from);
    const dayRate = T.rate / T.cycle;
    let status: Status;
    let idleSince: number | null = null;
    let live: MachineView["live"] = null;

    if (m.offhired_at && ms(m.offhired_at) <= now) status = "offhired";
    else if (m.source === "simulated") {
      if (m.sim!.working) status = "working";
      else { status = "idle"; idleSince = ms(m.sim!.last_worked_at); }
    } else {
      const ts = w.tag_state.find((t) => t.id === m.id);
      if (!ts) status = "no_signal";
      else {
        const age = realNow - ms(ts.last_seen);
        live = {
          last_seen: ts.last_seen, stale: age > LIVE_STALE_MS, bat: ts.bat, rssi: ts.rssi, gw: ts.gw,
          dev_sim: ts.gw === "DEV-SIM", on_site: ts.on_site, lat: ts.lat, lon: ts.lon,
        };
        if (ts.st === 1 && age < LIVE_FRESH_MS) status = "working";
        else {
          status = "idle";
          idleSince = ms(ts.st === 1 ? ts.last_seen : ts.last_worked_at ?? ts.first_seen);
        }
      }
    }
    const idleDays = idleSince != null ? Math.max(0, (now - idleSince) / DAY) : 0;
    const idleBurn = idleDays * dayRate;
    const rehire = T.mob;
    if (status === "idle" && idleBurn > rehire) status = "red";

    const ncs = nextCycleStart(hireStart, T.cycle, now);
    const daily: { date: string; hours: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = istDate(now - i * DAY);
      daily.push({ date: d, hours: round1(hoursOn(m, d)) });
    }
    return {
      ...m, status, vendor_name: vendorName(m.vendor_id), zone_name: zoneName(m.zone_id), live,
      idle_since: idleSince != null ? new Date(idleSince).toISOString() : null, idle_days: round1(idleDays),
      day_rate: dayRate, idle_burn: Math.round(idleBurn), rehire_cost: rehire,
      break_even_days: dayRate ? round1(rehire / dayRate) : 0,
      next_cycle_start: new Date(ncs).toISOString(), notice_deadline: new Date(ncs - T.notice * DAY).toISOString(),
      next_need: null, burn_forecast: null, daily, hours_today: daily[daily.length - 1].hours, overbilled: false,
      decision: null, contract_conf: T.conf, open_issue: w.issues.find((i) => i.machine_id === m.id && i.status === "open") ?? null,
    };
  });
  const V = (id: string) => views.find((v) => v.id === id);

  // ---- pass 2: schedule allocation (who covers each unfilled slot?)
  const allocated = new Map<string, ScheduleActivity>(); // machine -> activity
  const idleOf = (type: string) =>
    views.filter((v) => v.type === type && (v.status === "idle" || v.status === "red"));
  const shortfalls = w.schedule
    .filter((a) => ms(a.end) > now && a.assigned.length < a.qty)
    .sort((a, b) => ms(a.start) - ms(b.start));
  for (const a of shortfalls) {
    const free = idleOf(a.equipment_type).filter((v) => !allocated.has(v.id) && !w.schedule.some((x) => x.assigned.includes(v.id) && ms(x.end) > now));
    free.sort((x, y) => (x.zone_id === a.zone_id ? -1 : 0) - (y.zone_id === a.zone_id ? -1 : 0) || y.idle_days - x.idle_days);
    for (let k = 0; k < a.qty - a.assigned.length && k < free.length; k++) allocated.set(free[k].id, a);
  }

  const decisions: Decision[] = [];
  const pushDecision = (d: Omit<Decision, "status">) => {
    const a = actionOf(d.key);
    const drafted = !a && w.emails.some((e) => e.decision_key === d.key && e.status === "draft");
    const full: Decision = { ...d, status: a ? a.status : drafted ? "drafted" : "open" };
    decisions.push(full);
    return full;
  };

  // ---- pass 3a: foreman issue reports come first and put the machine on hold
  const KIND_LABEL: Record<string, string> = { wrong_spec: "wrong specification", damage: "damage", not_working: "not working", other: "issue" };
  for (const i of w.issues.filter((x) => x.status === "open")) {
    const v = V(i.machine_id);
    pushDecision({
      key: `issue:${i.id}`, type: "issue", machine_id: i.machine_id, source: v?.source ?? "simulated",
      title: `${i.machine_id}: ${KIND_LABEL[i.kind]} reported by ${i.reported_by_name}`,
      summary: `${i.note || "Reported by voice."} Off-hire suggestions and invoice payment for ${i.machine_id} are on hold until the site office resolves this.`,
      savings: null, confidence: 0.95, needs_review: false, urgency_days: -1,
      citations: [{ kind: "event", doc_id: i.id, locator: `foreman report ${fmtDateTime(i.created_at)}`, quote: i.note }],
      facts: { issue_id: i.id, kind: i.kind, voice_log_id: i.voice_log_id, photo_blob_id: i.photo_blob_id, complaint_email_id: i.complaint_email_id },
    });
    if (v) v.decision = decisions[decisions.length - 1];
  }

  // ---- pass 3: per-machine decisions
  for (const v of views) {
    const m = w.machines.find((x) => x.id === v.id)!;
    const c = contractOf(m);
    const T = terms(c);
    if (v.status === "offhired" || v.status === "working") continue;
    if (v.open_issue) continue; // on hold while a foreman issue is open
    const sensorConf = v.status === "no_signal" ? 0.3 : m.source === "simulated" ? 0.92 : v.live?.stale ? 0.6 : 0.97;
    const sensorCite: Citation =
      m.source === "simulated"
        ? { kind: "usage", doc_id: m.id, locator: "simulated sample-site log", quote: v.idle_since ? `No working hours since ${fmtDateTime(v.idle_since)}` : "" }
        : { kind: "packet", doc_id: m.tag_id ?? m.id, locator: v.live ? `last packet ${fmtDateTime(v.live.last_seen)} via ${v.live.gw}` : "no packets received", quote: v.idle_since ? `Vibration below working threshold since ${fmtDateTime(v.idle_since)}` : "" };

    if (v.status === "no_signal") {
      pushDecision({
        key: `review:nosignal:${m.id}`, type: "review", machine_id: m.id, source: m.source,
        title: `${m.id}: no data from tag ${m.tag_id}`, summary: `Tag ${m.tag_id} has not sent any data. Trana AI does not estimate usage without data. Check that the tag has power and that the gateway is online.`,
        savings: null, confidence: 0.3, needs_review: true, urgency_days: 99, citations: [sensorCite], facts: {},
      });
      continue;
    }

    // what is the next need for this machine?
    const own = w.schedule.filter((a) => a.assigned.includes(m.id) && ms(a.end) > now).sort((a, b) => ms(a.start) - ms(b.start))[0];
    const need = own ?? allocated.get(m.id) ?? null;
    if (need) {
      const p50 = Math.max(now, ms(need.start));
      v.next_need = {
        activity_id: need.id, name: need.name, zone_id: need.zone_id,
        p10: new Date(Math.max(now, p50 - need.float_days * DAY)).toISOString(), p50: new Date(p50).toISOString(),
        p90: new Date(Math.max(now, p50 + need.slip_days * DAY)).toISOString(),
      };
    }
    const schedConf = need ? 0.95 : 0.85;
    const conf = r2(Math.min(T.conf, sensorConf, schedConf));
    const schedCite: Citation = need
      ? { kind: "schedule", doc_id: "programme.csv", locator: need.source_row, quote: `${need.id} ${need.name} · ${TYPE_LABEL[need.equipment_type]} ×${need.qty} · ${fmtDate(need.start)}–${fmtDate(need.end)} (float ${need.float_days} d, slip ≤${need.slip_days} d)` }
      : { kind: "schedule", doc_id: "programme.csv", locator: "all rows", quote: `No ${TYPE_LABEL[m.type].toLowerCase()} activity needs this machine in the next ${HORIZON_DAYS} days` };
    const cites = [sensorCite, T.cite("rate_per_cycle"), T.cite("cycle_days"), T.cite("notice_days"), T.cite("mob_demob"), schedCite].filter(Boolean) as Citation[];

    const hireStart = ms(m.on_hire_from);
    const E = now + T.notice * DAY;
    const tLow = need ? ms(v.next_need!.p10) : now + (HORIZON_DAYS / 2) * DAY;
    const tHigh = need ? ms(v.next_need!.p90) : now + HORIZON_DAYS * DAY;
    const rehire = need ? T.mob : 0;
    const savingsAt = (t: number) => T.rate * cycleStartsIn(hireStart, T.cycle, E, t) - rehire;
    const sLow = savingsAt(tLow), sHigh = savingsAt(tHigh);
    v.burn_forecast = {
      low: T.rate * cycleStartsIn(hireStart, T.cycle, now, tLow) + v.idle_burn,
      high: T.rate * cycleStartsIn(hireStart, T.cycle, now, tHigh) + v.idle_burn,
    };
    const deadline = ms(v.notice_deadline);
    const urgency = (deadline - now) / DAY;

    // MOVE: allocated to an unassigned activity in another zone, starting soon
    const alloc = allocated.get(m.id);
    if (alloc && !own && alloc.zone_id !== m.zone_id && ms(alloc.start) - now < 7 * DAY) {
      const durLow = Math.max(1, (ms(alloc.end) - ms(alloc.start)) / DAY - alloc.float_days);
      const durHigh = (ms(alloc.end) - ms(alloc.start)) / DAY + alloc.slip_days;
      const hire = (d: number) => Math.ceil(d / T.cycle) * T.rate + T.mob;
      pushDecision({
        key: `move:${m.id}:${alloc.id}`, type: "move", machine_id: m.id, source: m.source,
        title: `Move ${m.id} to ${zoneName(alloc.zone_id).split(" · ")[0]}. Do not rent.`,
        summary: `${alloc.name} needs a ${TYPE_LABEL[m.type].toLowerCase()} from ${fmtDate(alloc.start)}. No machine is assigned to it. ${m.id} in ${zoneName(m.zone_id)} has been idle for ${v.idle_days} days. A new hire would cost ${inrRange(hire(durLow), hire(durHigh))} (estimate from the ${c?.id} rates).`,
        savings: { low: hire(durLow), high: hire(durHigh) }, confidence: conf, needs_review: conf < CONFIDENCE_THRESHOLD,
        urgency_days: (ms(alloc.start) - now) / DAY,
        citations: [sensorCite, { kind: "schedule", doc_id: "programme.csv", locator: alloc.source_row, quote: `${alloc.id} ${alloc.name} · qty ${alloc.qty} · assigned: none` }, T.cite("rate_per_cycle"), T.cite("mob_demob")].filter(Boolean) as Citation[],
        facts: { from_zone: m.zone_id, to_zone: alloc.zone_id, activity: alloc.id, idle_days: v.idle_days },
      });
      v.decision = decisions[decisions.length - 1];
      continue;
    }

    const needSoon = need && (tLow - now) / DAY <= v.break_even_days + T.notice;
    if (v.idle_days >= 2 && !needSoon && sHigh > 0) {
      const today = urgency <= 1;
      const missed = urgency < 0;
      const ncsLabel = fmtDate(v.next_cycle_start);
      const why = need
        ? `No work needs it until ${v.next_need!.name}, between ${fmtDate(v.next_need!.p10)} and ${fmtDate(v.next_need!.p90)}.`
        : `No activity in the programme needs it. The saving assumes it stays unused for ${HORIZON_DAYS / 2}–${HORIZON_DAYS} days.`;
      pushDecision({
        key: `offhire:${m.id}:${istDate(ms(v.next_cycle_start))}`, type: "offhire", machine_id: m.id, source: m.source,
        title: `Off-hire ${m.id} ${today ? "today" : `by ${fmtDate(v.notice_deadline)}`}`,
        summary: `${m.id} has been idle for ${v.idle_days} days. ${missed ? `The notice deadline for the hire period that starts ${ncsLabel} has passed, so that period is charged. Off-hire now to stop the periods after it.` : `The next hire period starts ${ncsLabel}. The contract needs ${T.notice} day${T.notice === 1 ? "" : "s"} of notice (clause 6.1).`} ${why} Off-hiring saves ${inrRange(sLow, sHigh)}${need ? `, after the ${inr(rehire)} re-hire charge (clause 7.1)` : ""}.`,
        savings: { low: Math.max(0, sLow), high: sHigh }, confidence: conf, needs_review: conf < CONFIDENCE_THRESHOLD,
        urgency_days: urgency, citations: cites,
        facts: { idle_days: v.idle_days, next_cycle_start: v.next_cycle_start, notice_deadline: v.notice_deadline, day_rate: v.day_rate, rehire_cost: rehire, next_need: v.next_need },
      });
      v.decision = decisions[decisions.length - 1];
    } else if (v.idle_days > 0.5) {
      v.decision = {
        key: `keep:${m.id}`, type: "keep", machine_id: m.id, source: m.source, status: "open",
        title: `Keep ${m.id}`,
        summary: need
          ? `${need.name} needs it between ${fmtDate(v.next_need!.p10)} and ${fmtDate(v.next_need!.p90)}. Break-even is ${v.break_even_days} days: that much idle rent equals the ${inr(T.mob)} re-hire charge (clause 7.1). Keeping it costs less than returning and re-hiring it.`
          : `It has been idle for ${v.idle_days} days. Trana AI recommends off-hire only after 2 idle days.`,
        savings: null, confidence: conf, needs_review: conf < CONFIDENCE_THRESHOLD, urgency_days: 99, citations: cites, facts: {},
      };
    }
  }

  // ---- invoice audits
  const audits: InvoiceAudit[] = w.invoices.map((inv) => {
    const lines: AuditLine[] = inv.lines.map((l) => {
      const m = l.machine_id ? w.machines.find((x) => x.id === l.machine_id) : undefined;
      const findings: AuditFinding[] = [];
      const invCite: Citation = { kind: "invoice", doc_id: inv.id, locator: `line ${l.line_no}`, quote: `${l.raw_ref} · ${fmtDate(l.billed_from)}–${fmtDate(l.billed_to)} · ${l.billed_days} d${l.billed_hours != null ? ` · ${l.billed_hours} h` : ""} · ${inr(l.amount)}` };
      const base: AuditLine = {
        line_no: l.line_no, machine_id: l.machine_id, raw_ref: l.raw_ref,
        billed: { from: l.billed_from, to: l.billed_to, days: l.billed_days, hours: l.billed_hours, meter_start: l.meter_start, meter_end: l.meter_end, amount: l.amount },
        sensor_hours: null, sensor_coverage: null, hour_cap: null, photo: null, gps_exit: null, offhire_at: null, findings,
      };
      if (!m) {
        findings.push({ kind: "unmatched", text: `“${l.raw_ref}” is not a machine on this site. Trana AI does not guess a match. A person must confirm if this machine was ever here.`, amount: 0, confidence: 0.4, citations: [invCite] });
        return base;
      }
      const T = terms(contractOf(m));
      const ls = leftSite(m.id);
      const offEv = w.events.filter((e) => e.machine_id === m.id && e.kind === "offhire").sort((a, b) => ms(b.at) - ms(a.at))[0];
      base.gps_exit = ls?.at ?? null;
      base.offhire_at = m.offhired_at ?? offEv?.at ?? null;
      const end = ls ? ms(ls.at) : m.offhired_at ? ms(m.offhired_at) : null;
      if (end && ms(l.billed_to) > end + DAY / 2) {
        const extra = Math.ceil((ms(l.billed_to) - end) / DAY - 0.25);
        const dayRate = T.rate / T.cycle;
        findings.push({
          kind: "days",
          text: `The invoice bills until ${fmtDate(l.billed_to)}. ${m.id} left the site on ${fmtDateTime(end)}${ls ? " (GPS exit)" : ""}. ${extra} day${extra > 1 ? "s are" : " is"} billed after the machine left.`,
          amount: Math.round(extra * dayRate), confidence: m.source === "simulated" ? 0.9 : 0.95,
          citations: [invCite, ...(ls ? [{ kind: "event", doc_id: m.tag_id ?? m.id, locator: `left_site ${fmtDateTime(ls.at)}`, quote: String(ls.data?.note ?? "GPS fix left site polygon") } as Citation] : []), T.cite("rate_per_cycle"), T.cite("notice_days")].filter(Boolean) as Citation[],
        });
      }
      const H = hoursBetween(m, ms(l.billed_from), ms(l.billed_to));
      base.sensor_hours = H.hours;
      base.sensor_coverage = r2(H.coverage);
      base.hour_cap = T.cap;
      const photo = w.photos.filter((p) => p.machine_id === m.id && (p.status === "read" || p.status === "needs_review")).sort((a, b) => ms(b.created_at) - ms(a.created_at))[0];
      if (photo) base.photo = { id: photo.id, reading: photo.reading ?? null, low: photo.reading_low ?? null, high: photo.reading_high ?? null, confidence: photo.confidence ?? 0, at: photo.created_at, synthetic: photo.synthetic, status: photo.status };

      if (l.billed_hours != null && T.cap != null && T.ehr != null) {
        const billedExtra = Math.max(0, l.billed_hours - T.cap);
        const sensorExtra = Math.max(0, H.hours - T.cap);
        const disputed = round1(billedExtra - sensorExtra);
        if (disputed > 2) {
          const conf = H.coverage < 0.9 ? 0.6 : m.source === "simulated" ? 0.88 : 0.93;
          findings.push({
            kind: "hours",
            text: `The contract includes ${T.cap} running hours per hire period. The invoice bills ${billedExtra} extra hours. The sensor logged ${round1(sensorExtra)} extra hours (${H.hours} h in total, data on ${Math.round(H.coverage * 100)}% of days). Dispute the difference: ${disputed} h × ${inr(T.ehr)}.`,
            amount: Math.round(disputed * T.ehr), confidence: conf,
            citations: [invCite, { kind: m.source === "simulated" ? "usage" : "packet", doc_id: m.tag_id ?? m.id, locator: `${fmtDate(l.billed_from)}–${fmtDate(l.billed_to)} working-hour log`, quote: `${H.hours} h` }, T.cite("hour_cap"), T.cite("extra_hour_rate")].filter(Boolean) as Citation[],
          });
        }
      }
      if (photo && photo.reading != null && l.meter_end != null && photo.status === "read" && (photo.confidence ?? 0) >= CONFIDENCE_THRESHOLD) {
        const hi = photo.reading_high ?? photo.reading;
        if (ms(photo.created_at) >= ms(l.billed_to) && hi < l.meter_end - 1) {
          findings.push({
            kind: "meter",
            text: `The hour-meter photo from ${fmtDate(photo.created_at)} shows ${photo.reading}${photo.reading_high != null && photo.reading_low != null && photo.reading_high !== photo.reading_low ? ` (${photo.reading_low}–${photo.reading_high})` : ""} hours. The photo was taken after the invoice period. The invoice says the meter read ${l.meter_end}. A meter cannot go backwards, so the invoice reading is too high.`,
            amount: T.ehr ? Math.round((l.meter_end - hi) * T.ehr) : 0,
            confidence: r2(Math.min(0.97, photo.confidence ?? 0)),
            citations: [invCite, { kind: "photo", doc_id: photo.id, locator: `photo ${fmtDateTime(photo.created_at)}${photo.synthetic ? " (synthetic test image)" : ""}`, quote: `reading ${photo.reading} (${photo.model})` }],
          });
        }
      }
      const held = w.issues.find((i) => i.machine_id === m.id && i.status === "open");
      if (held) findings.push({ kind: "hold", text: `Payment on hold: ${held.reported_by_name} reported ${KIND_LABEL[held.kind]} on ${fmtDate(held.created_at)}.`, amount: 0, confidence: 0.95, citations: [invCite, { kind: "event", doc_id: held.id, locator: "foreman report", quote: held.note }] });
      return base;
    });
    // A meter finding and an hours finding describe the same overcharge; count the larger once.
    let total = 0;
    for (const l of lines) {
      const hours = l.findings.filter((f) => f.kind === "hours" || f.kind === "meter").reduce((a, f) => Math.max(a, f.amount), 0);
      total += hours + l.findings.filter((f) => f.kind === "days").reduce((a, f) => a + f.amount, 0);
    }
    const all = lines.flatMap((l) => l.findings);
    return {
      invoice_id: inv.id, number: inv.number, vendor_id: inv.vendor_id, is_sample: inv.is_sample, lines,
      disputed_total: total, confidence: all.length ? r2(Math.min(...all.filter((f) => f.kind !== "unmatched").map((f) => f.confidence).concat(1))) : 1,
    };
  });

  for (const a of audits) {
    const money = a.lines.flatMap((l) => l.findings).filter((f) => f.kind !== "unmatched");
    for (const l of a.lines) if (l.machine_id && l.findings.some((f) => f.amount > 0)) { const v = V(l.machine_id); if (v) { v.overbilled = true; if (v.status !== "offhired") v.status = v.status === "working" ? v.status : "red"; } }
    if (money.length) {
      const src = a.lines.some((l) => l.machine_id && w.machines.find((m) => m.id === l.machine_id)?.source === "live_tag") ? "live_tag" : "simulated";
      pushDecision({
        key: `dispute:${a.invoice_id}`, type: "dispute", invoice_id: a.invoice_id, source: src,
        machine_id: a.lines.find((l) => l.findings.length)?.machine_id ?? undefined,
        title: `Dispute ${a.number} — ${inr(a.disputed_total)}`,
        summary: money.map((f) => f.text).join(" "),
        savings: { low: a.disputed_total, high: a.disputed_total }, confidence: a.confidence,
        needs_review: a.confidence < CONFIDENCE_THRESHOLD, urgency_days: 7,
        citations: money.flatMap((f) => f.citations), facts: { lines: a.lines.filter((l) => l.findings.length).map((l) => l.line_no) },
      });
    }
    for (const l of a.lines) for (const f of l.findings.filter((x) => x.kind === "unmatched")) {
      pushDecision({
        key: `review:unmatched:${a.invoice_id}:${l.line_no}`, type: "review", invoice_id: a.invoice_id, source: "simulated",
        title: `${a.number} line ${l.line_no}: “${l.raw_ref}” unmatched`, summary: f.text, savings: { low: 0, high: l.billed.amount },
        confidence: f.confidence, needs_review: true, urgency_days: 10, citations: f.citations, facts: {},
      });
    }
  }
  for (const p of w.photos.filter((p) => p.status === "needs_review" || p.status === "failed")) {
    pushDecision({
      key: `review:photo:${p.id}`, type: "review", machine_id: p.machine_id, source: w.machines.find((m) => m.id === p.machine_id)?.source ?? "simulated",
      title: `Check the hour-meter photo for ${p.machine_id}`,
      summary: p.status === "failed" ? `Trana AI could not read the photo. Reason: ${p.notes ?? "model unavailable"}` : `The reading is ${p.reading ?? "unknown"} with confidence ${p.confidence ?? 0}. That is below ${CONFIDENCE_THRESHOLD}, so a person must confirm it. ${p.notes ?? ""}`,
      savings: null, confidence: p.confidence ?? 0, needs_review: true, urgency_days: 5,
      citations: [{ kind: "photo", doc_id: p.id, locator: fmtDateTime(p.created_at), quote: p.notes }], facts: {},
    });
  }
  for (const c of w.contracts) for (const f of c.fields.filter((f) => f.confidence < CONFIDENCE_THRESHOLD)) {
    pushDecision({
      key: `review:clause:${c.id}:${f.key}`, type: "review", machine_id: c.machine_id, source: w.machines.find((m) => m.id === c.machine_id)?.source ?? "simulated",
      title: `${c.id}: confirm the ${f.key.replace(/_/g, " ")}`,
      summary: `Claude read ${f.value ?? "no value"} ${f.unit} from clause ${f.clause || "(not found)"} with confidence ${f.confidence}.${f.verified_quote === false ? " The quoted text does not appear word for word in the document." : ""} Decisions that use this term wait for a person to confirm it.`,
      savings: null, confidence: f.confidence, needs_review: true, urgency_days: 6,
      citations: [{ kind: "contract", doc_id: c.id, locator: `clause ${f.clause}`, quote: f.quote }], facts: {},
    });
  }

  // ---- totals
  const zero = () => ({ live: 0, sim: 0 });
  const daily_burn = zero(), leak = zero(), idle_burn = zero(), verified = zero();
  const counts: Record<Status, number> = { working: 0, idle: 0, red: 0, offhired: 0, no_signal: 0 };
  for (const v of views) {
    counts[v.status]++;
    const k = v.source === "live_tag" ? "live" : "sim";
    if (v.status === "offhired") continue;
    daily_burn[k] += v.day_rate;
    if (v.status === "idle" || v.status === "red") { leak[k] += v.day_rate / 86400; idle_burn[k] += v.idle_burn; }
  }
  for (const a of w.actions) if (a.verified_savings) verified[a.source === "live_tag" ? "live" : "sim"] += a.verified_savings;
  const open = decisions.filter((d) => d.status === "open" && d.savings);
  const at_stake = { low: open.reduce((s, d) => s + Math.max(0, d.savings!.low), 0), high: open.reduce((s, d) => s + d.savings!.high, 0) };

  // ---- llm summary
  const by_model: Snapshot["llm"]["by_model"] = {};
  for (const c of w.llm_calls) {
    const b = (by_model[c.model] ??= { n: 0, usd: 0, avg_ms: 0 });
    b.avg_ms = (b.avg_ms * b.n + c.ms) / (b.n + 1);
    b.n++;
    b.usd += c.cost_usd;
  }

  const order: Record<Decision["type"], number> = { issue: -1, offhire: 0, dispute: 1, move: 2, review: 3, keep: 4 };
  decisions.sort((a, b) => (a.type === "issue" ? -1 : 0) - (b.type === "issue" ? -1 : 0) || (a.needs_review === b.needs_review ? 0 : a.needs_review ? 1 : -1) || (b.savings?.high ?? 0) / Math.max(0.5, b.urgency_days + 1) - (a.savings?.high ?? 0) / Math.max(0.5, a.urgency_days + 1) || order[a.type] - order[b.type]);

  return {
    generated_at: new Date(realNow).toISOString(), real_now: realNow, site_now: now, time_offset_ms: offset,
    store_kind: opts.storeKind ?? "memory", site,
    totals: { daily_burn, leak_per_sec: leak, idle_burn, verified_savings: verified, at_stake, counts },
    machines: views, decisions, audits, zones: w.zones, vendors: w.vendors, contracts: w.contracts,
    schedule: w.schedule, invoices: w.invoices, emails: [...w.emails].sort((a, b) => ms(b.created_at) - ms(a.created_at)),
    events: [...w.events].sort((a, b) => ms(b.at) - ms(a.at)).slice(0, 40), photos: w.photos, packets: [...w.packets].reverse(),
    mcp_calls: [...w.mcp_calls].reverse(),
    llm: { calls: [...w.llm_calls].reverse().slice(0, 30), total_usd: w.llm_calls.reduce((s, c) => s + c.cost_usd, 0), by_model },
    agent_runs: [...w.agent_runs].reverse(), llm_configured: !!opts.llmConfigured,
    issues: [...w.issues].sort((a, b) => ms(b.created_at) - ms(a.created_at)),
    voice_logs: [...w.voice_logs].sort((a, b) => ms(b.created_at) - ms(a.created_at)),
    documents: w.documents, clauses: w.clauses,
  };
}
