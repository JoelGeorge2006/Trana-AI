import { after } from "next/server";
import { executeRun, queueRun } from "@/lib/actions";
import { bad, requirePin } from "@/lib/auth";
import { getStore } from "@/lib/store";

export const maxDuration = 120;

/**
 * Document understanding jobs (Gemini). Body:
 *  { kind: "contract", contract_id, text? | pdf_base64? }   — re-extract a contract (omit text to re-read the stored one)
 *  { kind: "invoice", text? | pdf_base64?, vendor_id?, file_name? }
 *  { kind: "schedule", text? | pdf_base64?, file_name? }
 */
export async function POST(req: Request) {
  const deny = requirePin(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => null)) as Record<string, string> | null;
  if (!b?.kind) return bad("kind required");
  if (b.pdf_base64 && b.pdf_base64.length > 4_000_000) return bad("PDF too large for this MVP (max ~3 MB)");
  let run;
  if (b.kind === "contract") {
    if (!b.contract_id || !(await getStore().get("contracts", b.contract_id))) return bad("valid contract_id required");
    run = await queueRun("extract_contract", { contract_id: b.contract_id, text: b.text, pdf_base64: b.pdf_base64 });
  } else if (b.kind === "invoice" || b.kind === "schedule") {
    if (!b.text && !b.pdf_base64) return bad("text or pdf_base64 required");
    run = await queueRun(b.kind === "invoice" ? "extract_invoice" : "extract_schedule", { text: b.text, pdf_base64: b.pdf_base64, vendor_id: b.vendor_id, file_name: b.file_name });
  } else return bad("kind must be contract, invoice or schedule");
  after(() => executeRun(run.id));
  return Response.json({ run_id: run.id });
}
