import { snapshot } from "@/lib/actions";
import { HELP, disputeReply, findInvoice, findMachine, machineReply, ruleIntent, summaryReply, type Pending, type Reply } from "@/lib/companion";
import { llmConfigured, parseRequest } from "@/lib/llm";
import { sessionFrom } from "@/lib/session";

export const maxDuration = 30;

/** Body: { text, lang, role, zone?, machine_id?, pending? } → Reply */
export async function POST(req: Request) {
  if (!sessionFrom(req)) return Response.json({ error: "Sign in first." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { text?: string; role?: string; zone?: string; machine_id?: string; pending?: Pending } | null;
  const text = (b?.text ?? "").trim().slice(0, 500);
  if (!text) return Response.json(HELP);
  const snap = await snapshot();
  const fleet = snap.machines.map((m) => m.id);
  const invoices = snap.invoices.map((i) => i.id);
  let mid = findMachine(text, fleet);
  let intent = ruleIntent(text, !!b?.pending, !!mid);
  let parsedBy = "rules";
  let invoice = findInvoice(text, invoices);

  if (!intent && llmConfigured()) {
    try {
      const { data, model } = await parseRequest(text, fleet, invoices);
      intent = data.intent === "unknown" ? null : data.intent;
      if (data.machine_id && fleet.includes(data.machine_id)) mid = data.machine_id;
      if (data.invoice_id && invoices.includes(data.invoice_id)) invoice = data.invoice_id;
      parsedBy = model;
    } catch { /* fall through to help */ }
  }

  let reply: Reply;
  switch (intent) {
    case "confirm":
      reply = { intent: "confirm", hi: "Theek hai, kar raha hoon…", en: "OK, doing it now…", pending: b?.pending, parsed_by: parsedBy };
      break;
    case "cancel":
      reply = { intent: "cancel", hi: "Theek hai, abhi nahi.", en: "OK, not now.", parsed_by: parsedBy };
      break;
    case "status": {
      const id = mid ?? b?.machine_id;
      reply = id ? machineReply(snap, id) : { intent: "status", hi: "Kaunsi machine? Naam boliye, jaise SL-07.", en: "Which machine? Say its name, like SL-07.", parsed_by: parsedBy };
      break;
    }
    case "summary":
      reply = summaryReply(snap, b?.role === "foreman" ? b?.zone : undefined);
      break;
    case "dispute":
      reply = disputeReply(snap, invoice);
      break;
    default:
      reply = HELP;
  }
  return Response.json({ ...reply, parsed_by: reply.parsed_by === "rules" ? parsedBy : reply.parsed_by });
}
