import { after } from "next/server";
import { createDisputeDraft, createOffhireDraft, executeRun, markCreditReceived, setDecisionStatus } from "@/lib/actions";
import { bad, requirePin } from "@/lib/auth";

export const maxDuration = 120;

/** { op: "offhire", machine_id, key } | { op: "dispute", invoice_id } | { op: "dismiss"|"approve", key, note? } | { op: "credit", invoice_id } */
export async function POST(req: Request) {
  const deny = requirePin(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => ({}))) as { op?: string; machine_id?: string; invoice_id?: string; key?: string; note?: string };
  try {
    switch (b.op) {
      case "offhire": {
        if (!b.machine_id) return bad("machine_id required");
        const e = await createOffhireDraft(b.machine_id, { trigger: "agent", decisionKey: b.key });
        after(() => executeRun(`run_${e.id}`));
        return Response.json(e);
      }
      case "dispute": {
        if (!b.invoice_id) return bad("invoice_id required");
        const e = await createDisputeDraft(b.invoice_id);
        after(() => executeRun(`run_${e.id}`));
        return Response.json(e);
      }
      case "credit":
        if (!b.invoice_id) return bad("invoice_id required");
        await markCreditReceived(b.invoice_id);
        return Response.json({ ok: true });
      case "dismiss":
      case "approve":
        if (!b.key) return bad("key required");
        await setDecisionStatus(b.key, b.op === "dismiss" ? "dismissed" : "approved", b.note);
        return Response.json({ ok: true });
      default:
        return bad("unknown op");
    }
  } catch (e) {
    return bad((e as Error).message, 500);
  }
}
