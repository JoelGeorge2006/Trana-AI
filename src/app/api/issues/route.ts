import { after, connection } from "next/server";
import { executeRun, queueRun } from "@/lib/actions";
import { requireSession } from "@/lib/session";
import { getStore } from "@/lib/store";
import { ISSUE_LABEL, saveBlob } from "@/lib/voice";
import type { Email, Issue } from "@/lib/types";
import { fmtDateTime, uid } from "@/lib/util";

export const maxDuration = 120;

/**
 * Foreman reports a wrong specification or a problem with a machine.
 * Body: { machine_id, kind, note?, voice_log_id?, photo_data_url? }
 * Effects: top of the action queue, off-hire and payment on hold, vendor complaint drafted for the PM.
 */
export async function POST(req: Request) {
  const s = requireSession(req);
  if (s instanceof Response) return s;
  const b = (await req.json().catch(() => null)) as { machine_id?: string; kind?: Issue["kind"]; note?: string; voice_log_id?: string; photo_data_url?: string } | null;
  const store = getStore();
  const m = b?.machine_id ? await store.get("machines", b.machine_id) : null;
  if (!m || !b?.kind || !ISSUE_LABEL[b.kind]) return Response.json({ error: "machine_id and a valid kind are required" }, { status: 400 });
  if (b.photo_data_url && b.photo_data_url.length > 4_000_000) return Response.json({ error: "Photo too large" }, { status: 413 });
  const now = new Date().toISOString();
  const issue: Issue = {
    id: uid("is_"), machine_id: m.id, zone_id: m.zone_id, kind: b.kind, note: (b.note ?? "").slice(0, 1000), voice_log_id: b.voice_log_id,
    photo_blob_id: b.photo_data_url ? await saveBlob(b.photo_data_url) : undefined, reported_by: s.uid, reported_by_name: s.name, status: "open", created_at: now,
  };

  // Vendor complaint, citing the equipment line of the hire agreement.
  const [vendor, contract] = await Promise.all([store.get("vendors", m.vendor_id), store.get("contracts", m.contract_id)]);
  const equipLine = contract?.doc_text.split("\n").find((l) => l.startsWith("Equipment:")) ?? `Equipment: ${m.label}`;
  const facts = {
    machine: `${m.id} (${m.label})`, contract: contract?.id, contracted_equipment: equipLine, problem: ISSUE_LABEL[b.kind],
    foreman_note: issue.note || "(voice note attached)", reported: `${fmtDateTime(now)} by ${s.name}`, request: "Replace or repair the machine, and confirm. Hire charges for this machine are on hold until it is fixed.",
  };
  const email: Email = {
    id: uid("em_"), kind: "complaint", machine_id: m.id, decision_key: `issue:${issue.id}`, to: vendor?.email ?? "",
    subject: `${ISSUE_LABEL[b.kind]} — ${m.id} (${contract?.id ?? "hire agreement"})`,
    body: [
      `Dear ${vendor?.name ?? "hire desk"},`, ``,
      `Our foreman reported a problem with ${m.id} (${m.label}) on ${fmtDateTime(now)}: ${ISSUE_LABEL[b.kind].toLowerCase()}.`,
      issue.note ? `Note from site: "${issue.note}"` : `The foreman's voice note is attached.`,
      `${contract?.id ?? "The hire agreement"} lists: ${equipLine.replace("Equipment: ", "")}.`, ``,
      facts.request, ``, `Plant Desk, Sample Site (sent via Trana AI)`,
    ].join("\n"),
    attachment_name: `${m.id}-issue-report.txt`, attachment_csv: `machine,${m.id}\nproblem,${ISSUE_LABEL[b.kind]}\nreported,${now}\nby,${s.name}\nnote,"${issue.note.replace(/"/g, "'")}"\n`,
    status: "draft", trigger: "issue", drafted_by: "template", created_at: now,
  };
  issue.complaint_email_id = email.id;
  await store.insert("issues", issue);
  await store.insert("emails", email);
  await store.insert("events", { id: uid("ev_"), machine_id: m.id, kind: "button", at: now, data: { issue: issue.id, kind: b.kind } });
  const run = await queueRun("draft_email", { email_id: email.id, kind: "complaint", facts }, `run_${email.id}`);
  after(() => executeRun(run.id));
  return Response.json(issue);
}

export async function GET(req: Request) {
  await connection();
  const s = requireSession(req);
  if (s instanceof Response) return s;
  const all = await getStore().all("issues");
  return Response.json(all.sort((a, b) => b.created_at.localeCompare(a.created_at)));
}
