import { after, connection } from "next/server";
import { executeRun, queueRun } from "@/lib/actions";
import { searchClauses } from "@/lib/clauses";
import { splitClauses } from "@/lib/llm";
import { requireSession } from "@/lib/session";
import { getStore } from "@/lib/store";
import type { DocRecord } from "@/lib/types";
import { uid } from "@/lib/util";

export const maxDuration = 60;

async function process(doc: DocRecord, input: { text?: string; pdf_base64?: string }) {
  const store = getStore();
  try {
    const r = await splitClauses(input.text ? { text: input.text } : { pdf_base64: input.pdf_base64! }, doc.title);
    for (const [i, c] of r.clauses.entries()) {
      await store.insert("clauses", { id: `cl-${doc.id}-${i}`, doc_id: doc.id, doc_title: doc.title, number: c.number, heading: c.heading, text: c.text, page: c.page, topic: c.topic, machine_id: doc.machine_id });
    }
    await store.update("documents", doc.id, { status: "ready", clause_count: r.clauses.length, kind: doc.kind === "other" ? (r.kind as DocRecord["kind"]) : doc.kind, model: r.model });
  } catch (e) {
    await store.update("documents", doc.id, { status: "failed", error: (e as Error).message });
  }
}

/** Upload: { title, kind?, machine_id?, file_name?, text? | pdf_base64? } */
export async function POST(req: Request) {
  const s = requireSession(req, ["admin"]);
  if (s instanceof Response) return s;
  const b = (await req.json().catch(() => null)) as { title?: string; kind?: DocRecord["kind"]; machine_id?: string; file_name?: string; text?: string; pdf_base64?: string } | null;
  if (!b?.title || (!b.text && !b.pdf_base64)) return Response.json({ error: "title and text or pdf_base64 are required" }, { status: 400 });
  if ((b.pdf_base64?.length ?? 0) > 6_000_000) return Response.json({ error: "PDF too large for this MVP (about 4 MB)" }, { status: 413 });
  const store = getStore();
  const doc: DocRecord = {
    id: uid("doc_"), title: b.title.slice(0, 160), kind: b.kind ?? "other", file_name: b.file_name ?? "upload", uploaded_by: s.name,
    status: "processing", clause_count: 0, is_sample: false, machine_id: b.machine_id || undefined, created_at: new Date().toISOString(),
  };
  await store.insert("documents", doc);
  after(() => process(doc, b));
  // A contract linked to a machine also updates that machine's contract terms.
  const m = b.machine_id ? await store.get("machines", b.machine_id) : null;
  if (m && doc.kind === "contract") {
    const run = await queueRun("extract_contract", { contract_id: m.contract_id, text: b.text, pdf_base64: b.pdf_base64 });
    after(() => executeRun(run.id));
  }
  return Response.json(doc);
}

/** List documents and their clauses; ?q= searches clauses. */
export async function GET(req: Request) {
  await connection();
  const s = requireSession(req);
  if (s instanceof Response) return s;
  const q = new URL(req.url).searchParams;
  const store = getStore();
  const [documents, clauses] = await Promise.all([store.all("documents"), store.all("clauses")]);
  const query = q.get("q");
  return Response.json({
    documents: documents.sort((a, b) => b.created_at.localeCompare(a.created_at)),
    clauses: query ? await searchClauses(query, q.get("machine_id") ?? undefined, 20) : clauses.filter((c) => !q.get("doc_id") || c.doc_id === q.get("doc_id")),
  });
}
