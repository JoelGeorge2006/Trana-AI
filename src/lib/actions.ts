import { compute, loadWorld, type MachineView, type Snapshot } from "./engine";
import { draftEmail, extractContract, extractInvoice, extractSchedule, llmConfigured, readHourMeter, type DocInput } from "./llm";
import { ensureSeeded, getStore } from "./store";
import type { AgentRun, Email, Invoice, MachineType, ScheduleActivity } from "./types";
import { DAY, fmtDate, fmtDateTime, inr, inrRange, inPolygon, istDate, ms, uid } from "./util";

export async function snapshot(): Promise<Snapshot> {
  const s = await ensureSeeded();
  return compute(await loadWorld(s), Date.now(), { storeKind: s.kind, llmConfigured: llmConfigured() });
}

const nowIso = () => new Date().toISOString();

// ------------------------------------------------------------------ ingest (gateway → backend)
export interface RawPacket {
  id: string; st?: number; wsec?: number; lat?: number; lon?: number; fix?: number; btn?: number; seq: number;
  bat?: number; rssi?: number; gw?: string;
}

export async function ingestPacket(p: RawPacket, gwFromToken: string) {
  const store = await ensureSeeded();
  const machines = await store.all("machines");
  const m = machines.find((x) => x.tag_id === p.id);
  const at = nowIso();
  const gw = p.gw === "DEV-SIM" ? "DEV-SIM" : gwFromToken;
  const inserted = await store.insert("packets", {
    id: `${p.id}:${p.seq}`, tag_id: p.id, machine_id: m?.id ?? null, st: p.st ?? 0, wsec: p.wsec ?? 0, lat: p.lat, lon: p.lon,
    fix: p.fix ?? 0, btn: p.btn ?? 0, seq: p.seq, bat: p.bat, rssi: p.rssi, gw, received_at: at,
  });
  if (!inserted) return { ack: true, seq: p.seq, duplicate: true };
  if (!m) return { ack: true, seq: p.seq, warning: `Unknown tag ${p.id} — packet stored, not linked to any machine.` };

  const [site, zones, prev] = await Promise.all([store.get("sites", "site-1"), store.all("zones"), store.get("tag_state", m.id)]);
  const st = p.st ?? 0;
  const hasFix = (p.fix ?? 0) === 1 && p.lat != null && p.lon != null;
  const onSite = hasFix && site ? inPolygon(p.lat!, p.lon!, site.site_polygon) : prev?.on_site ?? true;
  const zone = hasFix ? zones.find((z) => inPolygon(p.lat!, p.lon!, z.polygon))?.id : prev?.zone_id;

  await store.upsert("tag_state", {
    id: m.id, tag_id: p.id, first_seen: prev?.first_seen ?? at, last_seen: at, st,
    last_worked_at: st === 1 ? at : prev?.last_worked_at, lat: hasFix ? p.lat : prev?.lat, lon: hasFix ? p.lon : prev?.lon,
    fix: p.fix ?? 0, zone_id: zone, on_site: onSite, bat: p.bat, rssi: p.rssi, gw, last_seq: p.seq,
  });
  if (zone && zone !== m.zone_id) await store.update("machines", m.id, { zone_id: zone });
  if (prev && prev.st !== st) await store.insert("events", { id: uid("ev_"), machine_id: m.id, kind: "state_change", at, data: { st, wsec: p.wsec } });
  if (prev && prev.on_site && !onSite) await store.insert("events", { id: uid("ev_"), machine_id: m.id, kind: "left_site", at, data: { lat: p.lat, lon: p.lon, note: gw === "DEV-SIM" ? "GPS exit (DEV-SIM replay)" : "GPS fix left site polygon" } });
  if (prev && !prev.on_site && onSite) await store.insert("events", { id: uid("ev_"), machine_id: m.id, kind: "returned_site", at, data: {} });

  // wsec = cumulative working seconds today (tag resets at midnight IST); keep the max per day.
  if (p.wsec != null) {
    const date = istDate(Date.now());
    const uidDay = `${m.id}:${date}`;
    const cur = await store.get("usage_daily", uidDay);
    const hours = Math.round((p.wsec / 3600) * 100) / 100;
    if (!cur || hours > cur.hours) await store.upsert("usage_daily", { id: uidDay, machine_id: m.id, date, hours, source: "tag" });
  }

  let email: Email | null = null;
  if (p.btn === 1) {
    await store.insert("events", { id: uid("ev_"), machine_id: m.id, kind: "button", at, data: { seq: p.seq, gw } });
    email = await createOffhireDraft(m.id, { trigger: "button", seq: p.seq, gw });
  }
  return { ack: true, seq: p.seq, machine_id: m.id, email_id: email?.id, run_id: email ? `run_${email.id}` : undefined };
}

// ------------------------------------------------------------------ off-hire draft
function usageCsv(v: MachineView) {
  return [
    "machine,date_ist,working_hours,source",
    ...v.daily.map((d) => `${v.id},${d.date},${d.hours},${v.source === "live_tag" ? `tag ${v.tag_id}` : "simulated sample log"}`),
    "",
    `# idle_since,${v.idle_since ?? ""}`,
    `# last_packet,${v.live?.last_seen ?? ""}`,
    `# last_gps,${v.live?.lat ?? ""} ${v.live?.lon ?? ""},zone ${v.zone_id}`,
  ].join("\n");
}

export async function createOffhireDraft(machineId: string, o: { trigger: Email["trigger"]; seq?: number; gw?: string; decisionKey?: string }) {
  const store = getStore();
  const snap = await snapshot();
  const v = snap.machines.find((x) => x.id === machineId);
  if (!v) throw new Error(`Unknown machine ${machineId}`);
  const vendor = snap.vendors.find((x) => x.id === v.vendor_id)!;
  const contract = snap.contracts.find((c) => c.id === v.contract_id);
  const notice = contract?.fields.find((f) => f.key === "notice_days");
  const d = v.decision;
  let caution: string | undefined;
  if (d?.type === "keep") caution = `Agent caution: ${d.summary}`;
  else if (d?.type === "move") caution = `Agent caution: ${d.summary} Consider moving instead of off-hiring.`;
  else if (!d && v.status === "working") caution = "Agent caution: the tag reports this machine is WORKING right now.";
  else if (d?.needs_review) caution = `Agent caution: confidence ${d.confidence} is below threshold — confirm before sending.`;

  const effective = new Date(snap.site_now + (notice?.value ?? 0) * DAY).toISOString();
  const facts = {
    machine: `${v.id} (${v.label})`, vendor: vendor.name, contract: contract?.id, hire_start: fmtDate(v.on_hire_from),
    notice_clause: notice ? `clause ${notice.clause}: "${notice.quote}"` : "not found",
    notice_given: fmtDateTime(snap.site_now), off_hire_effective: fmtDate(effective),
    collection_request: `Please collect from ${v.zone_name}`,
    idle_since: v.idle_since ? fmtDateTime(v.idle_since) : "n/a",
    working_hours_last_14_days: v.daily.reduce((s, x) => s + x.hours, 0).toFixed(1),
    trigger: o.trigger === "button" ? `Foreman FM-01 pressed the off-hire button on tag ${v.tag_id} (seq ${o.seq}, gateway ${o.gw})` : "Approved from Trana AI dashboard",
    attachment: `${v.id}-usage-log.csv`,
  };
  const body = [
    `Dear ${vendor.name} hire desk,`,
    ``,
    `Please treat this email as written notice of off-hire for ${v.id} (${v.label}) under ${contract?.id ?? "our hire agreement"}, clause ${notice?.clause ?? "6.1"}.`,
    ``,
    `Notice given: ${facts.notice_given}. With the ${notice?.value ?? "?"}-day notice period, off-hire is effective ${facts.off_hire_effective}. ${facts.collection_request}.`,
    ``,
    `Our tag log shows the machine idle since ${facts.idle_since} (${facts.working_hours_last_14_days} working hours in the last 14 days). The usage log is attached.`,
    ``,
    `Please confirm collection date.`,
    ``,
    `Plant Desk, Sample Site (sent via Trana AI)`,
  ].join("\n");
  const email: Email = {
    id: uid("em_"), kind: "offhire", machine_id: v.id, decision_key: o.decisionKey ?? (d?.type === "offhire" ? d.key : `offhire:${v.id}:manual`),
    to: vendor.email, subject: `Off-hire notice — ${v.id} (${contract?.id ?? ""})`, body,
    attachment_name: `${v.id}-usage-log.csv`, attachment_csv: usageCsv(v), status: "draft", trigger: o.trigger, seq: o.seq, gw: o.gw,
    ack: o.trigger === "button" ? true : undefined, drafted_by: "template", caution, created_at: nowIso(),
    savings_low: d?.type === "offhire" ? d.savings?.low : undefined,
  };
  await store.insert("emails", email);
  await queueRun("draft_email", { email_id: email.id, kind: "offhire", facts }, `run_${email.id}`);
  return email;
}

export async function createDisputeDraft(invoiceId: string) {
  const store = getStore();
  const snap = await snapshot();
  const a = snap.audits.find((x) => x.invoice_id === invoiceId);
  if (!a || a.disputed_total <= 0) throw new Error("No disputable findings on this invoice");
  const vendor = snap.vendors.find((x) => x.id === a.vendor_id)!;
  const lines = a.lines.filter((l) => l.findings.some((f) => f.kind !== "unmatched"));
  const facts = {
    invoice: a.number, vendor: vendor.name, total_disputed: inr(a.disputed_total),
    lines: lines.map((l) => ({ line: l.line_no, asset: l.raw_ref, findings: l.findings.filter((f) => f.kind !== "unmatched").map((f) => ({ finding: f.text, amount: inr(f.amount), evidence: f.citations.map((c) => `${c.doc_id} ${c.locator}${c.quote ? `: ${c.quote}` : ""}`) })) })),
    request: "Issue a credit note for the disputed amount or provide your own evidence within 7 days.",
    attachment: `${a.number}-evidence.csv`,
  };
  const csv = [
    "invoice,line,asset,billed_from,billed_to,billed_days,billed_hours,meter_end_claimed,sensor_hours,photo_reading,gps_exit,finding,amount_inr",
    ...lines.flatMap((l) => l.findings.filter((f) => f.kind !== "unmatched").map((f) =>
      [a.number, l.line_no, l.raw_ref, istDate(l.billed.from), istDate(l.billed.to), l.billed.days, l.billed.hours ?? "", l.billed.meter_end ?? "", l.sensor_hours ?? "", l.photo?.reading ?? "", l.gps_exit ?? "", `"${f.text.replace(/"/g, "'")}"`, f.amount].join(","))),
  ].join("\n");
  const body = [
    `Dear ${vendor.name} accounts team,`,
    ``,
    `We dispute ${inr(a.disputed_total)} on invoice ${a.number}:`,
    ...lines.flatMap((l) => l.findings.filter((f) => f.kind !== "unmatched").map((f) => `- Line ${l.line_no} (${l.raw_ref}): ${f.text} Disputed: ${inr(f.amount)}.`)),
    ``,
    facts.request,
    `Evidence log attached.`,
    ``,
    `Plant Desk, Sample Site (sent via Trana AI)`,
  ].join("\n");
  const email: Email = {
    id: uid("em_"), kind: "dispute", machine_id: lines[0]?.machine_id ?? "", invoice_id: invoiceId, decision_key: `dispute:${invoiceId}`,
    to: vendor.email, subject: `Invoice ${a.number} — dispute of ${inr(a.disputed_total)}`, body, attachment_name: facts.attachment,
    attachment_csv: csv, status: "draft", trigger: "user", drafted_by: "template", created_at: nowIso(), savings_low: a.disputed_total,
  };
  await store.insert("emails", email);
  await queueRun("draft_email", { email_id: email.id, kind: "dispute", facts }, `run_${email.id}`);
  return email;
}

// ------------------------------------------------------------------ approve / send
export async function approveEmail(id: string, edits?: { subject?: string; body?: string }) {
  const store = getStore();
  const e = await store.get("emails", id);
  if (!e) throw new Error("Email not found");
  if (e.status === "sent" || e.status === "approved") return e;
  const subject = edits?.subject ?? e.subject;
  const body = edits?.body ?? e.body;
  let status: Email["status"] = "approved";
  let provider_id: string | undefined;
  let error: string | undefined;
  if (process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM, to: [process.env.DEMO_INBOX || e.to], subject, text: body,
        attachments: [{ filename: e.attachment_name, content: Buffer.from(e.attachment_csv).toString("base64") }],
      }),
    });
    const j = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (res.ok) { status = "sent"; provider_id = j.id; } else { status = "failed"; error = j.message ?? `HTTP ${res.status}`; }
  }
  const patch: Partial<Email> = { subject, body, status, provider_id, error, sent_at: status === "failed" ? undefined : nowIso() };
  await store.update("emails", id, patch);
  if (status === "failed") return { ...e, ...patch };

  const site = await store.get("sites", "site-1");
  const siteNow = Date.now() + (site?.time_offset_ms ?? 0);
  const m = await store.get("machines", e.machine_id);
  if (e.kind === "offhire" && m) {
    await store.update("machines", m.id, { offhired_at: new Date(siteNow).toISOString() });
    await store.insert("events", { id: uid("ev_"), machine_id: m.id, kind: "offhire", at: new Date(siteNow).toISOString(), data: { email_id: id } });
    await store.upsert("actions", {
      id: e.decision_key ?? `offhire:${m.id}`, status: "done", at: nowIso(), machine_id: m.id, source: m.source,
      verified_savings: e.savings_low ?? 0, note: "Off-hire notice approved; savings = low end of range (cycles avoided under contract)",
    });
  }
  if (e.kind === "dispute") {
    await store.upsert("actions", { id: e.decision_key ?? `dispute:${e.invoice_id}`, status: "approved", at: nowIso(), machine_id: e.machine_id, source: m?.source ?? "simulated", note: "Dispute sent; counted as saved only when a credit note arrives" });
  }
  return { ...e, ...patch };
}

export async function markCreditReceived(invoiceId: string) {
  const store = getStore();
  const snap = await snapshot();
  const a = snap.audits.find((x) => x.invoice_id === invoiceId);
  if (!a) throw new Error("Invoice not found");
  const src = snap.machines.find((m) => a.lines.some((l) => l.machine_id === m.id && l.findings.length))?.source ?? "simulated";
  await store.upsert("actions", { id: `dispute:${invoiceId}`, status: "credit_received", at: nowIso(), verified_savings: a.disputed_total, source: src, note: "Credit note received" });
}

export async function setDecisionStatus(key: string, status: "dismissed" | "approved", note?: string) {
  const store = getStore();
  await store.upsert("actions", { id: key, status, at: nowIso(), note });
}

// ------------------------------------------------------------------ durable agent runs
export async function queueRun(kind: AgentRun["kind"], input: Record<string, unknown>, id = uid("run_")) {
  const store = getStore();
  const run: AgentRun = { id, kind, status: "pending", attempt: 0, input, steps: [{ at: nowIso(), msg: "queued" }], created_at: nowIso(), updated_at: nowIso() };
  await store.upsert("agent_runs", run);
  return run;
}

export async function executeRun(id: string) {
  const store = getStore();
  const run = await store.get("agent_runs", id);
  if (!run || run.status === "done" || run.status === "running") return run;
  const steps = [...run.steps, { at: nowIso(), msg: `attempt ${run.attempt + 1} started` }];
  await store.update("agent_runs", id, { status: "running", attempt: run.attempt + 1, steps, updated_at: nowIso() });
  const step = (msg: string) => steps.push({ at: nowIso(), msg });
  try {
    let result: unknown;
    const inp = run.input;
    switch (run.kind) {
      case "draft_email": {
        const e = await store.get("emails", String(inp.email_id));
        if (!e || e.status !== "draft") { step("email no longer a draft — skipped"); break; }
        const d = await draftEmail(inp.kind as "offhire" | "dispute" | "complaint", inp.facts as Record<string, unknown>);
        await store.update("emails", e.id, { subject: d.subject, body: d.body, drafted_by: d.model });
        step(`drafted by ${d.model}`);
        result = { model: d.model };
        break;
      }
      case "read_photo": {
        const p = await store.get("photos", String(inp.photo_id));
        if (!p) throw new Error("photo missing");
        const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(p.data_url);
        if (!m) throw new Error("unsupported image encoding");
        const r = await readHourMeter(m[2], m[1] as "image/jpeg");
        const ok = r.legible && r.reading != null && r.confidence >= 0.8;
        await store.update("photos", p.id, {
          status: ok ? "read" : "needs_review", reading: r.reading, reading_low: r.reading_low ?? r.reading,
          reading_high: r.reading_high ?? r.reading, confidence: Math.round(r.confidence * 100) / 100, model: r.model, notes: r.notes,
        });
        step(`read ${r.reading} (conf ${r.confidence}) by ${r.model}`);
        result = r;
        break;
      }
      case "extract_contract": {
        const c = await store.get("contracts", String(inp.contract_id));
        if (!c) throw new Error("contract missing");
        const doc: DocInput = inp.pdf_base64 ? { pdf_base64: String(inp.pdf_base64) } : { text: String(inp.text ?? c.doc_text) };
        const r = await extractContract(doc, c.title);
        await store.update("contracts", c.id, {
          fields: r.fields, extracted_by: r.model, extracted_at: nowIso(),
          seed_fields: c.extracted_by === "seed" ? c.fields : c.seed_fields,
          ...(inp.text ? { doc_text: String(inp.text), is_sample: false } : {}),
          ...(inp.pdf_base64 ? { doc_text: "(PDF uploaded — see original)", is_sample: false } : {}),
        });
        step(`extracted ${r.fields.filter((f) => f.value != null).length} fields by ${r.model}; ${r.notes}`);
        result = r;
        break;
      }
      case "extract_invoice": {
        const machines = await store.all("machines");
        const doc: DocInput = inp.pdf_base64 ? { pdf_base64: String(inp.pdf_base64) } : { text: String(inp.text) };
        const r = await extractInvoice(doc, machines.map((m) => m.id));
        const vendorId = String(inp.vendor_id ?? machines.find((m) => m.id === r.lines.find((l) => l.machine_id)?.machine_id)?.vendor_id ?? "V-A");
        const inv: Invoice = {
          id: `INV-U-${r.number.replace(/[^A-Za-z0-9-]/g, "") || uid()}`, number: r.number, vendor_id: vendorId, issued: r.issued ?? nowIso(),
          doc_text: "text" in doc ? doc.text : "(PDF uploaded)", is_sample: false, source: r.model,
          lines: r.lines.map((l) => ({
            line_no: l.line_no, machine_id: l.match_confidence >= 0.8 ? l.machine_id : null, raw_ref: l.raw_ref, description: l.description,
            billed_from: new Date(l.billed_from).toISOString(), billed_to: new Date(l.billed_to).toISOString(), billed_days: l.billed_days,
            billed_hours: l.billed_hours ?? undefined, meter_start: l.meter_start ?? undefined, meter_end: l.meter_end ?? undefined, amount: l.amount,
          })),
        };
        await store.upsert("invoices", inv);
        step(`extracted ${inv.lines.length} lines (${inv.lines.filter((l) => !l.machine_id).length} unmatched) by ${r.model}`);
        result = { invoice_id: inv.id };
        break;
      }
      case "extract_schedule": {
        const [zones, machines] = await Promise.all([store.all("zones"), store.all("machines")]);
        const doc: DocInput = inp.pdf_base64 ? { pdf_base64: String(inp.pdf_base64) } : { text: String(inp.text) };
        const r = await extractSchedule(doc, zones, machines.map((m) => m.id));
        let n = 0;
        for (const a of r.activities) {
          if (!a.equipment_type || !a.zone) continue;
          const act: ScheduleActivity = {
            id: a.activity_id || uid("ACT-"), name: a.name, zone_id: a.zone, equipment_type: a.equipment_type as MachineType, qty: a.qty || 1,
            start: new Date(a.start).toISOString(), end: new Date(a.end).toISOString(), float_days: a.float_days, slip_days: a.slip_days,
            assigned: a.assigned, source_row: `${String(inp.file_name ?? "upload")} ${a.source_row}`, is_sample: false, source: r.model,
          };
          await store.upsert("schedule", act);
          n++;
        }
        step(`imported ${n} activities by ${r.model}; ${r.notes}`);
        result = { imported: n };
        break;
      }
    }
    step("done");
    await store.update("agent_runs", id, { status: "done", steps, result, updated_at: nowIso(), error: undefined });
  } catch (e) {
    const msg = (e as Error).message;
    step(`failed: ${msg}`);
    await store.update("agent_runs", id, { status: "failed", steps, error: msg, updated_at: nowIso() });
    if (run.kind === "read_photo") await store.update("photos", String(run.input.photo_id), { status: "failed", notes: msg });
  }
  return store.get("agent_runs", id);
}

/** Resume work left behind by a crash/restart: pending, failed (<3 attempts), or stuck-running runs. */
export async function resumeRuns(limit = 5) {
  const store = getStore();
  const runs = await store.all("agent_runs", { latest: 100 });
  const todo = runs.filter(
    (r) => r.status === "pending" || (r.status === "failed" && r.attempt < 3 && llmConfigured()) || (r.status === "running" && Date.now() - ms(r.updated_at) > 5 * 60_000),
  );
  const out: string[] = [];
  for (const r of todo.slice(0, limit)) {
    if (r.status === "running") await store.update("agent_runs", r.id, { status: "pending" });
    await executeRun(r.id);
    out.push(r.id);
  }
  return out;
}

export { fmtDate, inrRange };
