import { approveEmail, createDisputeDraft, createOffhireDraft, setDecisionStatus } from "@/lib/actions";
import { pushToKaya } from "@/lib/kaya";
import { sessionFrom } from "@/lib/session";
import { ensureSeeded } from "@/lib/store";
import type { Email } from "@/lib/types";
import { uid } from "@/lib/util";

export const maxDuration = 120;

/**
 * Executes / proceeds with a foreman-vs-clause Recommendation from the UI.
 * Body: { id: string }
 */
export async function POST(req: Request) {
  const s = sessionFrom(req);
  if (!s && process.env.NODE_ENV === "production") {
    return Response.json({ error: "Sign in first" }, { status: 401 });
  }
  const b = (await req.json().catch(() => null)) as { id?: string } | null;
  if (!b?.id) return Response.json({ error: "id required" }, { status: 400 });

  const store = await ensureSeeded();
  const rec = await store.get("recommendations", b.id);
  if (!rec) return Response.json({ error: "Recommendation not found" }, { status: 404 });

  const now = new Date().toISOString();
  let message = "Proceeded.";

  try {
    if (rec.action === "offhire" && rec.machine_id) {
      const draft = await createOffhireDraft(rec.machine_id, { trigger: "agent", decisionKey: `offhire:${rec.machine_id}` });
      const sent = await approveEmail(draft.id);
      message = `Off-hire notice ${sent.status} for ${rec.machine_id}.`;
    } else if (rec.action === "move" && rec.machine_id) {
      await setDecisionStatus(`move:${rec.machine_id}`, "approved", `Approved from recommendation ${rec.id}`);
      message = `Move approved for ${rec.machine_id}.`;
    } else if (rec.action === "dispute" && rec.machine_id) {
      const invs = await store.all("invoices");
      const inv = invs.find((i) => i.lines.some((l) => l.machine_id === rec.machine_id));
      if (inv) {
        const draft = await createDisputeDraft(inv.id);
        const sent = await approveEmail(draft.id);
        message = `Dispute ${sent.status} for ${inv.number}.`;
      } else {
        message = `Dispute flagged for ${rec.machine_id}.`;
      }
    } else if ((rec.action === "hold_payment" || rec.action === "replace_spec") && rec.machine_id) {
      const [m, vendors] = await Promise.all([store.get("machines", rec.machine_id), store.all("vendors")]);
      const vendor = m ? vendors.find((v) => v.id === m.vendor_id) : undefined;
      const email: Email = {
        id: uid("em_"),
        kind: "complaint",
        machine_id: rec.machine_id,
        decision_key: `rec:${rec.id}`,
        to: vendor?.email ?? "",
        subject: `${rec.action === "replace_spec" ? "Specification mismatch" : "Payment hold"} — ${rec.machine_id}`,
        body: [
          `Dear ${vendor?.name ?? "hire desk"},`, "",
          rec.recommendation,
          rec.comparison_summary,
          `Clauses cited: ${rec.compared_clauses.map((c) => `${c.doc_title} cl. ${c.clause}`).join(", ") || "hire agreement"}.`, "",
          `Plant Desk, Sample Site (sent via Trana AI)`,
        ].join("\n"),
        attachment_name: `${rec.machine_id}-recommendation.txt`,
        attachment_csv: `machine,${rec.machine_id}\naction,${rec.action}\nforeman,"${rec.foreman_input.replace(/"/g, "'")}"\n`,
        status: "draft",
        trigger: "agent",
        drafted_by: "template",
        created_at: now,
      };
      await store.insert("emails", email);
      const sent = await approveEmail(email.id);
      message = `${rec.action === "replace_spec" ? "Replacement request" : "Hold notice"} ${sent.status} for ${rec.machine_id}.`;
    } else {
      if (rec.machine_id) {
        await store.insert("events", { id: uid("ev_"), machine_id: rec.machine_id, kind: "button", at: now, data: { recommendation_id: rec.id, action: rec.action } });
      }
      message = `Confirmed ${rec.action} for ${rec.machine_id ?? "site"}.`;
    }

    await store.update("recommendations", rec.id, { status: "done", acted_at: now });
    await pushToKaya("recommendation_proceeded", {
      recommendation_id: rec.id,
      machine_id: rec.machine_id,
      action: rec.action,
      message,
    });

    return Response.json({ ok: true, status: "done", message });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
