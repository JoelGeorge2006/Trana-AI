"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, CloudUpload, FileText, Search, Sparkles, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { inr } from "@/lib/util";
import { useSnapshot } from "./client";
import { Shell } from "./Header";

interface Hit { document: string; clause: string; page: number | null; heading: string; text: string; machine_id: string | null }

interface UploadQueueItem {
  localId: string;
  name: string;
  size: number;
  progress: number;
  state: "uploading" | "done" | "error";
  error?: string;
}

const IMPORTANT_TOPICS = new Set(["notice", "rates", "running_hours", "transport", "specification", "minimum_hire", "payment"]);

function formatBytes(bytes?: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  const kb = Math.round(bytes / 1024);
  return kb < 1024 ? `${kb} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

async function readFile(f: File): Promise<{ text?: string; pdf_base64?: string }> {
  if (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")) {
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { pdf_base64: btoa(bin) };
  }
  return { text: await f.text() };
}

export function DocumentsPage() {
  const { snap, refresh } = useSnapshot();
  const [title, setTitle] = useState("");
  const [machine, setMachine] = useState("");
  const [dragging, setDragging] = useState(false);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [docSearch, setDocSearch] = useState("");
  const [clauseQuery, setClauseQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [docId, setDocId] = useState<string | null>(null);
  const [feeding, setFeeding] = useState(false);
  const [feedMsg, setFeedMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const q = clauseQuery.trim();
    const t = setTimeout(async () => {
      if (q.length < 2) { setHits(null); return; }
      const r = await fetch(`/api/documents?q=${encodeURIComponent(q)}`);
      if (r.ok) setHits((await r.json()).clauses ?? []);
    }, 220);
    return () => clearTimeout(t);
  }, [clauseQuery]);

  const startUpload = async (chosen: File) => {
    const localId = `up-${Date.now()}`;
    const docTitle = title.trim() || chosen.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
    setQueue((prev) => [{ localId, name: chosen.name, size: chosen.size, progress: 35, state: "uploading" }, ...prev.slice(0, 3)]);
    setFeedMsg(null);
    try {
      const payload = await readFile(chosen);
      setQueue((prev) => prev.map((x) => (x.localId === localId ? { ...x, progress: 72 } : x)));
      const r = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: docTitle,
          kind: "contract",
          machine_id: machine || undefined,
          file_name: chosen.name,
          file_bytes: chosen.size,
          ...payload,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Upload failed");
      setQueue((prev) => prev.map((x) => (x.localId === localId ? { ...x, progress: 100, state: "done" } : x)));
      setTitle("");
      setMachine("");
      if (j.id) setDocId(j.id);
      setFeedMsg("Uploaded. Extracting key clauses and feeding them into Gemini recommendations…");
      refresh();
    } catch (err) {
      setQueue((prev) => prev.map((x) => (x.localId === localId ? { ...x, progress: 100, state: "error", error: (err as Error).message } : x)));
    }
  };

  const removeDoc = async (id: string) => {
    await fetch(`/api/documents?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (docId === id) setDocId(null);
    refresh();
  };

  const feedToGemini = async (id: string) => {
    setFeeding(true);
    setFeedMsg(null);
    try {
      const r = await fetch("/api/documents/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc_id: id }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Analysis failed");
      setFeedMsg(`Important clauses fed into Gemini (${j.recommendation?.model ?? "gemini-3.8-flash"}) — recommendation ready.`);
      refresh();
    } catch (e) {
      setFeedMsg((e as Error).message);
    } finally {
      setFeeding(false);
    }
  };

  const allDocs = useMemo(
    () => [...(snap?.documents ?? [])].sort((a, b) => Number(a.is_sample) - Number(b.is_sample) || b.created_at.localeCompare(a.created_at)),
    [snap?.documents],
  );

  const visibleDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return allDocs;
    return allDocs.filter((d) => d.title.toLowerCase().includes(q) || d.file_name.toLowerCase().includes(q) || (d.machine_id ?? "").toLowerCase().includes(q));
  }, [allDocs, docSearch]);

  const cur = visibleDocs.find((d) => d.id === docId) ?? visibleDocs[0];
  const allDocClauses = useMemo(() => (snap?.clauses ?? []).filter((c) => c.doc_id === cur?.id), [snap?.clauses, cur?.id]);
  const sortedClauses = useMemo(
    () => [
      ...allDocClauses.filter((c) => IMPORTANT_TOPICS.has(c.topic)),
      ...allDocClauses.filter((c) => !IMPORTANT_TOPICS.has(c.topic)),
    ],
    [allDocClauses],
  );

  const linkedContract = cur?.machine_id ? snap?.contracts.find((c) => c.machine_id === cur.machine_id) : undefined;
  const contractTerms = linkedContract?.fields.filter((f) => f.value != null) ?? [];
  const docKeyPoints = cur?.key_points ?? [];
  const matchingRecs = useMemo(
    () => (snap?.recommendations ?? []).filter((r) => cur && r.compared_clauses.some((c) => c.doc_title === cur.title)),
    [snap?.recommendations, cur],
  );

  return (
    <Shell snap={snap}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight">Documents</h1>
          <p className="text-[13px] text-zinc-500">Upload rental files, search documents, and extract key clauses into Gemini recommendations.</p>
        </div>

        {/* Search for a document */}
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            value={docSearch}
            onChange={(e) => setDocSearch(e.target.value)}
            placeholder="Search documents by name or machine…"
            className="h-10 w-full rounded-full bg-white pr-4 pl-10 text-[13px] text-ink shadow-[var(--shadow-border)] outline-none placeholder:text-zinc-500 focus-visible:ring-2 focus-visible:ring-ink/20"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[380px_minmax(0,1fr)] xl:items-start">
        {/* Upload files card — adapted cleanly from reference design to Trana warm cream/amber theme */}
        <section className="card rounded-[24px] p-5">
          <div className="flex items-center gap-3 border-b border-black/[0.06] pb-4">
            <div className="grid size-10 shrink-0 place-items-center rounded-full bg-brand/20 text-[#92400e] ring-1 ring-brand/40">
              <CloudUpload className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-[15.5px] font-semibold tracking-tight text-ink">Upload files</h2>
              <p className="text-[12px] text-zinc-500">Select and upload contracts or specs to extract clauses</p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (optional)"
              className="h-9 rounded-xl bg-zinc-100 px-3 text-[12.5px] text-ink outline-none placeholder:text-zinc-500 focus-visible:ring-2 focus-visible:ring-ink/20"
            />
            <select
              value={machine}
              onChange={(e) => setMachine(e.target.value)}
              className="h-9 rounded-xl bg-zinc-100 px-2.5 text-[12.5px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-ink/20"
            >
              <option value="">All machines</option>
              {snap?.machines.map((m) => <option key={m.id} value={m.id}>{m.id} · {m.label}</option>)}
            </select>
          </div>

          {/* Drag & drop dashed zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void startUpload(f);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              "mt-3 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-colors",
              dragging ? "border-brand bg-[#fffbeb]" : "border-zinc-300 bg-zinc-50/70 hover:border-brand hover:bg-[#fffbeb]/60",
            )}
          >
            <CloudUpload className="mb-2 size-7 text-zinc-600" />
            <p className="text-[13.5px] font-medium text-ink">Choose a file or drag &amp; drop it here.</p>
            <p className="mt-0.5 text-[11.5px] text-zinc-500">PDF, TXT, CSV, or MD formats, up to 4 MB.</p>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
              className="press mt-3.5 rounded-full bg-white px-4 py-1.5 text-[12.5px] font-medium text-ink shadow-[var(--shadow-border)] hover:bg-brand/15"
            >
              Browse File
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,.csv,text/*,application/pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void startUpload(f);
                e.target.value = "";
              }}
            />
          </div>

          <div className="mt-4 mb-2 flex items-center justify-between text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
            <span>Files ({visibleDocs.length})</span>
            {visibleDocs.length > 5 && <span className="font-normal normal-case text-zinc-400">Scroll for more</span>}
          </div>

          {/* Stacked file progress / uploaded items (capped at ~5-6 visible items, scrollable) */}
          <ul className="scroll-contain max-h-[410px] space-y-2 overflow-y-auto p-0.5 pr-1">
            {queue.map((item) => (
              <li key={item.localId} className="rounded-2xl bg-white p-3 shadow-[0_0_0_1px_oklch(0_0_0/0.06)]">
                <div className="flex items-center gap-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#fff7ed] text-[10px] font-bold text-[#c2410c] ring-1 ring-[#fed7aa]">
                    <FileText className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink">{item.name}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
                      <span>{formatBytes(item.size)}</span>
                      <span>•</span>
                      {item.state === "uploading" && <span className="font-medium text-[#b45309]">Uploading &amp; extracting…</span>}
                      {item.state === "done" && (
                        <span className="inline-flex items-center gap-1 font-medium text-green-700">
                          <CheckCircle2 className="size-3.5" /> Completed
                        </span>
                      )}
                      {item.state === "error" && <span className="text-red-600">{item.error}</span>}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQueue((prev) => prev.filter((x) => x.localId !== item.localId))}
                    className="rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-ink"
                    aria-label="Dismiss"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                {item.state === "uploading" && (
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
                    <div className="h-full rounded-full bg-brand transition-all duration-300" style={{ width: `${item.progress}%` }} />
                  </div>
                )}
              </li>
            ))}

            {visibleDocs.map((d) => {
              const selected = cur?.id === d.id && !hits;
              return (
                <li
                  key={d.id}
                  onClick={() => { setDocId(d.id); setClauseQuery(""); }}
                  className={cn(
                    "press cursor-pointer rounded-2xl bg-white p-3 shadow-[0_0_0_1px_oklch(0_0_0/0.06)] transition-shadow hover:bg-zinc-50/80",
                    selected && "bg-[#fffbeb]/60 ring-2 ring-brand",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#fef2f2] text-[10px] font-bold text-[#b91c1c] ring-1 ring-[#fecaca]">
                      {d.file_name.toLowerCase().endsWith(".pdf") ? "PDF" : "DOC"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-ink">{d.title}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                        {d.file_bytes ? <span>{formatBytes(d.file_bytes)} •</span> : null}
                        {d.machine_id ? <span className="font-mono font-medium text-zinc-700">{d.machine_id} •</span> : null}
                        <span>{d.clause_count} clauses</span>
                        <span>•</span>
                        {d.status === "processing" ? (
                          <span className="font-medium text-[#b45309]">Extracting…</span>
                        ) : d.status === "failed" ? (
                          <span className="text-red-600">Failed</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-green-700">
                            <CheckCircle2 className="size-3" /> {d.fed_to_gemini ? "Fed to Gemini" : "Ready"}
                          </span>
                        )}
                      </p>
                    </div>
                    {!d.is_sample && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); void removeDoc(d.id); }}
                        className="rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-600"
                        aria-label="Delete document"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                  {d.status === "processing" && (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100">
                      <div className="h-full w-2/3 animate-pulse rounded-full bg-brand" />
                    </div>
                  )}
                </li>
              );
            })}
            {!visibleDocs.length && (
              <li className="py-6 text-center text-[12.5px] text-zinc-500">No documents match &ldquo;{docSearch}&rdquo;.</li>
            )}
          </ul>
        </section>

        {/* Right pane: Important clause extraction + Search + Feed into Gemini model */}
        <section className="card rounded-[24px] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] pb-4">
            <div className="min-w-0">
              <h2 className="truncate text-[17px] font-semibold tracking-tight text-ink">
                {hits ? `Clause search matches (${hits.length})` : (cur?.title ?? "Select a document")}
              </h2>
              <p className="mt-0.5 text-[12px] text-zinc-500">
                {hits
                  ? `Showing matching clauses for "${clauseQuery}"`
                  : cur
                    ? `${allDocClauses.length} clauses extracted · ${matchingRecs.length > 0 || cur.fed_to_gemini ? "Linked to Gemini recommendations" : "Ready to compare with foreman inputs"}`
                    : "Choose a file on the left to inspect clauses."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  value={clauseQuery}
                  onChange={(e) => setClauseQuery(e.target.value)}
                  placeholder="Search inside clauses…"
                  className="h-9 w-52 rounded-full bg-zinc-100 pr-3 pl-8 text-[12.5px] text-ink outline-none placeholder:text-zinc-500 focus-visible:ring-2 focus-visible:ring-ink/20"
                />
              </div>
              {cur && cur.status === "ready" && (
                <button
                  type="button"
                  disabled={feeding}
                  onClick={() => void feedToGemini(cur.id)}
                  className="press inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-4 text-[12.5px] font-semibold text-ink shadow-[var(--shadow-border)] disabled:opacity-50"
                >
                  <Sparkles className="size-3.5" />
                  {feeding ? "Feeding Gemini…" : "Feed clauses to Gemini"}
                </button>
              )}
            </div>
          </div>

          {feedMsg && (
            <p className="mt-3 rounded-xl bg-[#fffbeb] px-3.5 py-2 text-[12.5px] font-medium text-[#92400e] ring-1 ring-brand/40">
              {feedMsg}
            </p>
          )}

          {/* Extracted Important Data Points + Live Gemini Recommendation box */}
          {!hits && cur && (
            <div className="mt-4 space-y-4">
              {(docKeyPoints.length > 0 || contractTerms.length > 0) && (
                <div>
                  <p className="mb-2 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">Extracted key terms</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {docKeyPoints.length > 0
                      ? docKeyPoints.slice(0, 4).map((kp, i) => (
                        <div key={i} className="rounded-xl bg-[#fffbeb] p-3 ring-1 ring-brand/35">
                          <p className="text-[10.5px] font-semibold text-[#b45309]">{kp.label} · Cl. {kp.clause}</p>
                          <p className="mt-0.5 text-[12.5px] leading-snug font-medium text-ink">{kp.value}</p>
                        </div>
                      ))
                      : contractTerms.slice(0, 4).map((f) => (
                        <div key={f.key} className="rounded-xl bg-[#fffbeb] p-3 ring-1 ring-brand/35">
                          <p className="text-[10.5px] text-zinc-500 capitalize">{f.key.replace(/_/g, " ")}</p>
                          <p className="num mt-0.5 text-[14px] font-semibold text-ink">{f.unit === "INR" ? inr(f.value!) : `${f.value} ${f.unit}`}</p>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {matchingRecs.length > 0 && (
                <div className="rounded-2xl bg-zinc-50 p-4 ring-1 ring-black/[0.06]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#b45309]">
                      <Sparkles className="size-3.5" />
                      Gemini recommendation generated from these clauses
                    </span>
                    <Link href="/chat" className="text-[12px] font-medium text-ink underline-offset-2 hover:underline">
                      View in Chat →
                    </Link>
                  </div>
                  <p className="mt-1.5 text-[13.5px] leading-snug font-medium text-ink">{matchingRecs[0].recommendation}</p>
                  <p className="mt-1 text-[12px] text-zinc-600">{matchingRecs[0].comparison_summary}</p>
                </div>
              )}

              {cur.status === "failed" && <p className="text-[13px] text-red-600">Could not read this document: {cur.error}</p>}
              {cur.status === "processing" && <p className="text-[13px] text-amber-700">Extracting important clauses and sending to Gemini…</p>}
            </div>
          )}

          {/* Clauses list */}
          <div className="mt-4">
            {!hits && cur && <p className="mb-2 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">Important extracted clauses</p>}
            {hits ? (
              <ul className="scroll-contain max-h-[500px] space-y-2 overflow-y-auto pr-1">
                {hits.map((h, i) => (
                  <li key={i} className="rounded-xl bg-zinc-50 px-3.5 py-2.5 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]">
                    <p className="text-[11.5px] font-semibold text-[#b45309]">{h.document} · Clause {h.clause}</p>
                    <p className="mt-0.5 text-[13px] leading-snug text-zinc-800">{h.text}</p>
                  </li>
                ))}
                {!hits.length && <li className="py-10 text-center text-[13px] text-zinc-500">No matching clauses found.</li>}
              </ul>
            ) : (
              <ul className="scroll-contain max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {sortedClauses.map((c) => {
                  const keyTopic = IMPORTANT_TOPICS.has(c.topic);
                  return (
                    <li
                      key={c.id}
                      className={cn(
                        "rounded-xl px-3.5 py-2.5 shadow-[0_0_0_1px_oklch(0_0_0/0.04)]",
                        keyTopic ? "bg-[#fffbeb]/60 ring-1 ring-brand/25" : "bg-zinc-50",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11.5px] font-semibold text-[#b45309]">Clause {c.number} · {c.topic.replace(/_/g, " ")}</p>
                        {keyTopic && <span className="rounded-full bg-brand/30 px-2 py-0.5 text-[10px] font-semibold text-ink">Key clause</span>}
                      </div>
                      <p className="mt-0.5 text-[13px] leading-snug text-zinc-800">{c.text.replace(/^\d+\.\d+\s+/, "")}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </Shell>
  );
}
