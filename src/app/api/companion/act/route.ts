import { approveEmail, createDisputeDraft, createOffhireDraft, setDecisionStatus } from "@/lib/actions";
import { foremanForZone, SITE_MANAGER_NAME } from "@/lib/foremen";
import { bad, requirePin } from "@/lib/auth";
import { inr } from "@/lib/util";

export const maxDuration = 120;

/**
 * The foreman's spoken "haan" (or a tap on Confirm) is the human approval.
 * Body: { op: "offhire" | "move" | "dispute", machine_id?, invoice_id?, key, role }
 */
export async function POST(req: Request) {
  const deny = requirePin(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => null)) as { op?: string; machine_id?: string; invoice_id?: string; key?: string; role?: string } | null;
  const who = b?.role === "pm" ? SITE_MANAGER_NAME : foremanForZone().name;
  try {
    if (b?.op === "offhire" && b.machine_id) {
      const draft = await createOffhireDraft(b.machine_id, { trigger: "app", decisionKey: b.key });
      const e = await approveEmail(draft.id);
      const sent = e.status === "sent";
      return Response.json({
        ok: e.status !== "failed",
        hi: e.status === "failed" ? `Email nahi gaya: ${e.error}.` : `Ho gaya. ${b.machine_id} ka off-hire notice ${sent ? "bhej diya" : "approve ho gaya"}. Usage log saath mein hai.${sent ? "" : " (Mail service abhi set nahi hai.)"}`,
        en: e.status === "failed" ? `The email failed: ${e.error}.` : `Done. The off-hire notice for ${b.machine_id} is ${sent ? "sent" : "approved"}, with the usage log attached.${sent ? "" : " (No mail service is set up yet.)"}`,
        email_id: e.id, email_status: e.status, by: who,
      });
    }
    if (b?.op === "move" && b.key) {
      await setDecisionStatus(b.key, "approved", `Move approved by voice in the companion app (${who})`);
      return Response.json({ ok: true, hi: `Theek hai. ${b.machine_id} ko shift karne ka order note ho gaya.`, en: `OK. The move for ${b.machine_id} is approved.` });
    }
    if (b?.op === "dispute" && b.invoice_id) {
      const draft = await createDisputeDraft(b.invoice_id);
      const e = await approveEmail(draft.id);
      return Response.json({ ok: e.status !== "failed", hi: `Dispute ${e.status === "sent" ? "bhej diya" : "approve ho gaya"}: ${inr(draft.savings_low ?? 0)}.`, en: `Dispute ${e.status === "sent" ? "sent" : "approved"}: ${inr(draft.savings_low ?? 0)}.`, email_id: e.id, email_status: e.status });
    }
    return bad("Unknown action");
  } catch (e) {
    return bad((e as Error).message, 500);
  }
}
