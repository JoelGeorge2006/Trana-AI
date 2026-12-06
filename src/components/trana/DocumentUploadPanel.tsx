"use client";
import { useRef, useState } from "react";
import { CheckCircle2, CloudUpload, FileText, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DocRecord } from "@/lib/types";
import type { Snapshot } from "./client";

interface UploadQueueItem {
  localId: string;
  name: string;
  size: number;
  progress: number;
  state: "uploading" | "done" | "error";
  error?: string;
}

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

export function DocumentUploadPanel({
  snap,
  visibleDocs,
  selectedId,
  hasClauseHits,
  docSearch,
  onSelectDoc,
  onStatusMsg,
  onRefresh,
}: {
  snap?: Snapshot | null;
  visibleDocs: DocRecord[];
  selectedId?: string;
  hasClauseHits: boolean;
  docSearch: string;
  onSelectDoc: (id: string) => void;
  onStatusMsg: (msg: string | null) => void;
  onRefresh: () => void;
}) {
  const [title, setTitle] = useState("");
  const [machine, setMachine] = useState("");
  const [dragging, setDragging] = useState(false);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const startUpload = async (chosen: File) => {
    const localId = `up-${Date.now()}`;
    const docTitle = title.trim() || chosen.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
    setQueue((prev) => [{ localId, name: chosen.name, size: chosen.size, progress: 35, state: "uploading" }, ...prev.slice(0, 3)]);
    onStatusMsg(null);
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
      if (j.id) onSelectDoc(j.id);
      onStatusMsg("Uploaded. Extracting key clauses and feeding them into Gemini recommendations…");
      onRefresh();
    } catch (err) {
      setQueue((prev) => prev.map((x) => (x.localId === localId ? { ...x, progress: 100, state: "error", error: (err as Error).message } : x)));
    }
  };

  const removeDoc = async (id: string) => {
    try {
      const r = await fetch(`/api/documents?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        onStatusMsg((j as { error?: string }).error ?? "Could not delete document.");
        return;
      }
      onRefresh();
    } catch (e) {
      onStatusMsg((e as Error).message);
    }
  };

  return (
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
                  {item.state === "done" && <span className="inline-flex items-center gap-1 font-medium text-green-700"><CheckCircle2 className="size-3.5" /> Completed</span>}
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
          const selected = selectedId === d.id && !hasClauseHits;
          return (
            <li
              key={d.id}
              onClick={() => onSelectDoc(d.id)}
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
  );
}
