"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { inr } from "@/lib/util";
import { useSnapshot } from "./client";
import { DocumentUploadPanel } from "./DocumentUploadPanel";
import { Shell } from "./Header";

interface Hit { document: string; clause: string; page: number | null; heading: string; text: string; machine_id: string | null }
const IMPORTANT_TOPICS = new Set(["notice", "rates", "running_hours", "transport", "specification", "minimum_hire", "payment"]);

export function DocumentsPage() {
  const { snap, refresh } = useSnapshot();
  const [docSearch, setDocSearch] = useState("");
  const [clauseQuery, setClauseQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [docId, setDocId] = useState<string | null>(null);
  const [feeding, setFeeding] = useState(false);
  const [feedMsg, setFeedMsg] = useState<string | null>(null);

  useEffect(() => {
    const q = clauseQuery.trim();
    const t = setTimeout(async () => {
      if (q.length < 2) { setHits(null); return; }
      const r = await fetch(`/api/documents?q=${encodeURIComponent(q)}`);
      if (r.ok) setHits((await r.json()).clauses ?? []);
    }, 220);
    return () => clearTimeout(t);
  }, [clauseQuery]);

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
      setFeedMsg("Important clauses fed into Trana Engine. Recommendation ready.");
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
          <p className="text-[13px] text-zinc-500">Upload rental files, search documents, and extract key clauses into Trana Engine recommendations.</p>
        </div>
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
        <DocumentUploadPanel
          snap={snap}
          visibleDocs={visibleDocs}
          selectedId={cur?.id}
          hasClauseHits={!!hits}
          docSearch={docSearch}
          onSelectDoc={(id) => { setDocId(id); setClauseQuery(""); }}
          onStatusMsg={setFeedMsg}
          onRefresh={refresh}
        />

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
                    ? `${allDocClauses.length} clauses extracted · ${matchingRecs.length > 0 || cur.fed_to_gemini ? "Linked to Trana Engine recommendations" : "Ready to compare with foreman inputs"}`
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
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/trana-mark.png" alt="" className="size-4" />
                  {feeding ? "Feeding Trana Engine…" : "Feed clauses to Trana Engine"}
                </button>
              )}
            </div>
          </div>

          {feedMsg && (
            <p className="mt-3 rounded-xl bg-[#fffbeb] px-3.5 py-2 text-[12.5px] font-medium text-[#92400e] ring-1 ring-brand/40">
              {feedMsg}
            </p>
          )}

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
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/brand/trana-mark.png" alt="" className="size-3.5" />
                      Trana Engine recommendation generated from these clauses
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
              {cur.status === "processing" && <p className="text-[13px] text-amber-700">Extracting important clauses and sending to Trana Engine…</p>}
            </div>
          )}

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
