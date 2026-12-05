"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fmtDateTime } from "@/lib/util";
import { api, usePin, useSnapshot } from "./client";
import { Shell } from "./Header";

async function readFile(f: File): Promise<{ text?: string; pdf_base64?: string }> {
  if (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")) {
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { pdf_base64: btoa(bin) };
  }
  return { text: await f.text() };
}

export function DocsPage() {
  const { snap, refresh } = useSnapshot();
  const pin = usePin();
  const [kind, setKind] = useState<"contract" | "invoice" | "schedule">("invoice");
  const [contractId, setContractId] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const submit = async () => {
    setMsg("Sending to Claude…");
    try {
      const doc = file ? await readFile(file) : { text };
      if (!doc.text && !doc.pdf_base64) throw new Error("Paste text or choose a file");
      await api("/api/docs", { kind, contract_id: contractId || undefined, file_name: file?.name, ...doc });
      setMsg("Queued. Watch the agent runs below.");
      setText(""); setFile(null);
      refresh();
    } catch (e) { setMsg((e as Error).message); }
  };
  const runs = snap?.agent_runs.filter((r) => r.kind.startsWith("extract_")) ?? [];

  return (
    <Shell snap={snap}>
      <main className="mx-auto w-full max-w-3xl space-y-4 py-2">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight">Documents</h1>
          <p className="text-sm text-gray-500">Upload real rental agreements, vendor invoices or programme exports (PDF, CSV or text). Claude Sonnet 5.5 extracts every field with a clause/row citation and a confidence score; anything under 0.80 goes to human review, and invoice lines that don&apos;t match a fleet ID are flagged, not guessed.</p>
        </div>
        {!pin && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">Unlock with the site PIN to upload.</p>}
        <div className="space-y-3 card rounded-[22px] p-5">
          <div className="flex flex-wrap gap-2">
            {(["invoice", "contract", "schedule"] as const).map((k) => (
              <Button key={k} size="sm" variant={kind === k ? "default" : "outline"} onClick={() => setKind(k)} className="capitalize">{k === "schedule" ? "Programme / schedule" : k}</Button>
            ))}
          </div>
          {kind === "contract" && (
            <select className="h-9 w-full rounded-full bg-white px-3 shadow-[var(--shadow-border)] text-sm" value={contractId} onChange={(e) => setContractId(e.target.value)}>
              <option value="">Which machine&apos;s contract does this replace?</option>
              {snap?.contracts.map((c) => <option key={c.id} value={c.id}>{c.machine_id} · {c.id}{c.is_sample ? " (sample)" : ""}</option>)}
            </select>
          )}
          <input type="file" accept=".pdf,.csv,.txt,.md,text/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block text-sm" />
          <Textarea placeholder="…or paste the document text" className="min-h-40 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} disabled={!!file} />
          <Button disabled={!pin || (kind === "contract" && !contractId)} onClick={submit}>Extract with Claude</Button>
          {msg && <p className="text-sm text-gray-600">{msg}</p>}
        </div>
        <section className="space-y-1">
          <h2 className="text-sm font-semibold">Extraction runs</h2>
          {runs.length === 0 && <p className="text-xs text-gray-400">None yet.</p>}
          {runs.map((r) => (
            <div key={r.id} className="card rounded-2xl px-3 py-2 text-xs">
              <div className="flex gap-2"><b className={r.status === "done" ? "text-green-700" : r.status === "failed" ? "text-red-600" : "text-amber-700"}>{r.status}</b><span className="font-mono">{r.kind}</span><span className="ml-auto text-gray-400">{fmtDateTime(r.updated_at)}</span></div>
              <div className="text-gray-600">{r.steps.map((s) => s.msg).join(" → ")}</div>
            </div>
          ))}
        </section>
      </main>
    </Shell>
  );
}
