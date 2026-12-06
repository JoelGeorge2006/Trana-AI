import { after, connection } from "next/server";
import { executeRun, queueRun } from "@/lib/actions";
import { searchClauses } from "@/lib/clauses";
import { processAndFeedDocument } from "@/lib/documents";
import { requireSession } from "@/lib/session";
import { getStore } from "@/lib/store";
import type { DocRecord } from "@/lib/types";
import { uid } from "@/lib/util";

export const maxDuration = 120;

/** Upload: { title, kind?, machine_id?, file_name?, file_bytes?, text? | pdf_base64? } */
export async function POST(req: Request) {
  const s = requireSession(req, ["admin"]);
  if (s instanceof Response) return s;
  const b = (await req.json().catch(() => null)) as { title?: string; kind?: DocRecord["kind"]; machine_id?: string; file_name?: string; file_bytes?: number; text?: string; pdf_base64?: string } | null;
  if (!b?.title || (!b.text && !b.pdf_base64)) return Response.json({ error: "title and text or pdf_base64 are required" }, { status: 400 });
  if ((b.pdf_base64?.length ?? 0) > 6_000_000) return Response.json({ error: "PDF too large for this MVP (about 4 MB)" }, { status: 413 });
  const store = getStore();
  const doc: DocRecord = {
    id: uid("doc_"),
    title: b.title.slice(0, 160),
    kind: b.kind ?? "other",
    file_name: b.file_name ?? "upload",
    file_bytes: b.file_bytes,
    uploaded_by: s.name,
    status: "processing",
    clause_count: 0,
    fed_to_gemini: false,
    is_sample: false,
    machine_id: b.machine_id || undefined,
    created_at: new Date().toISOString(),
  };
  await store.insert("documents", doc);
  const input = b.text ? { text: b.text } : { pdf_base64: b.pdf_base64! };
  after(() => processAndFeedDocument(doc, input));

  const m = b.machine_id ? await store.get("machines", b.machine_id) : null;
  if (m && doc.kind === "contract") {
    const run = await queueRun("extract_contract", { contract_id: m.contract_id, text: b.text, pdf_base64: b.pdf_base64 });
    after(() => executeRun(run.id));
  }
  return Response.json(doc);
}

/** List documents and their clauses; ?q= searches clauses, ?doc_q= searches document names/titles. */
export async function GET(req: Request) {
  await connection();
  const s = requireSession(req);
  if (s instanceof Response) return s;
  const q = new URL(req.url).searchParams;
  const store = getStore();
  const [documents, clauses] = await Promise.all([store.all("documents"), store.all("clauses")]);
  const docQuery = (q.get("doc_q") ?? "").trim().toLowerCase();
  const filteredDocs = documents
    .filter((d) => !docQuery || d.title.toLowerCase().includes(docQuery) || d.file_name.toLowerCase().includes(docQuery) || (d.machine_id ?? "").toLowerCase().includes(docQuery))
    .sort((a, b) => Number(a.is_sample) - Number(b.is_sample) || b.created_at.localeCompare(a.created_at));
  const query = q.get("q");
  return Response.json({
    documents: filteredDocs,
    clauses: query ? await searchClauses(query, q.get("machine_id") ?? undefined, 20) : clauses.filter((c) => !q.get("doc_id") || c.doc_id === q.get("doc_id")),
  });
}

/** Delete an uploaded document (and its clauses). */
export async function DELETE(req: Request) {
  const s = requireSession(req, ["admin"]);
  if (s instanceof Response) return s;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  const store = getStore();
  const doc = await store.get("documents", id);
  if (!doc) return Response.json({ error: "Document not found" }, { status: 404 });
  await store.remove("documents", id);
  const allClauses = await store.all("clauses");
  for (const c of allClauses) if (c.doc_id === id) await store.remove("clauses", c.id);
  return Response.json({ ok: true, id });
}
