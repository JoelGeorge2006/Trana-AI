"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { fmtDateTime, inr } from "@/lib/util";
import type { Email } from "@/lib/types";
import { api, useSnapshot, type Snapshot } from "./client";
import { Shell } from "./Header";

const KIND: Record<Email["kind"], string> = { offhire: "Off-hire notice", dispute: "Invoice dispute", complaint: "Vendor complaint" };
const STATUS: Record<Email["status"], string> = { draft: "text-amber-700", approved: "text-sky-700", sent: "text-green-700", failed: "text-red-600" };
const TRIGGER: Record<Email["trigger"], string> = { button: "Foreman pressed the tag button", app: "Approved in the app or with one click", agent: "Agent recommendation", user: "Requested from the dashboard", issue: "Foreman issue report" };

function Detail({ snap, e, onChanged }: { snap: Snapshot; e: Email; onChanged: () => void }) {
  const [body, setBody] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const issue = snap.issues.find((i) => i.complaint_email_id === e.id);
  const act = async (action: "approve" | "discard") => {
    setMsg("Working…");
    try { await api(`/api/emails/${e.id}`, { action, body: body ?? undefined }); setMsg(null); onChanged(); } catch (err) { setMsg((err as Error).message); }
  };
  return (
    <section className="card pop rounded-[22px] p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-black/[0.06] pb-3">
        <h2 className="text-[16px] font-semibold tracking-tight">{e.subject}</h2>
        <span className={cn("text-[12px] font-semibold capitalize", STATUS[e.status])}>{e.status}</span>
      </div>
      <div className="space-y-3 text-[13px]">
        <p className="text-zinc-500">{KIND[e.kind]} · to {e.to} · {fmtDateTime(e.created_at)} · {TRIGGER[e.trigger]}{e.seq != null ? ` (sequence ${e.seq}, ${e.gw})` : ""} · drafted by {e.drafted_by}</p>
        {e.caution && <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-900 shadow-[0_0_0_1px_oklch(0.8_0.1_80/0.3)]">{e.caution}</p>}
        {issue?.photo_blob_id && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/blobs/${issue.photo_blob_id}`} alt="Photo from the foreman" className="max-h-56 rounded-xl object-cover shadow-[var(--shadow-border)]" />
        )}
        {e.status === "draft" ? (
          <textarea value={body ?? e.body} onChange={(x) => setBody(x.target.value)} className="min-h-64 w-full rounded-2xl bg-zinc-50 p-4 font-mono text-[12.5px] leading-relaxed text-zinc-800 outline-none shadow-[var(--shadow-border)] focus-visible:ring-2 focus-visible:ring-ink/20" aria-label="Email text" />
        ) : (
          <pre className="max-h-80 overflow-auto rounded-2xl bg-zinc-50 p-4 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap text-zinc-800 shadow-[var(--shadow-border)]">{e.body}</pre>
        )}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a href={`/api/emails/${e.id}`} className="text-[12.5px] font-medium underline underline-offset-4">{e.attachment_name}</a>
          {e.savings_low ? <span className="num text-[12px] text-zinc-500">value {inr(e.savings_low)}</span> : null}
          {e.sent_at && <span className="text-[12px] text-zinc-500">{e.status === "sent" ? "Sent" : "Approved"} {fmtDateTime(e.sent_at)}{e.status === "approved" && " · add RESEND_API_KEY to send by email"}</span>}
          {msg && <span className="text-[12px] text-zinc-600">{msg}</span>}
          {e.status === "draft" && (
            <span className="ml-auto flex gap-2">
              <button onClick={() => act("discard")} className="press rounded-full bg-white px-4 py-1.5 text-[12.5px] font-medium text-zinc-700 shadow-[var(--shadow-border)] hover:text-ink">Discard</button>
              <button onClick={() => act("approve")} className="press rounded-full bg-brand px-4 py-1.5 text-[12.5px] font-semibold text-ink shadow-[var(--shadow-border)]">Approve and send</button>
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

export function MailPage() {
  const { snap, refresh } = useSnapshot();
  const [filter, setFilter] = useState<"draft" | "sent" | "all">("draft");
  const [sel, setSel] = useState<string | null>(useSearchParams().get("id"));
  const all = snap?.emails ?? [];
  const list = all.filter((e) => filter === "all" || (filter === "draft" ? e.status === "draft" : e.status !== "draft"));
  const cur = all.find((e) => e.id === sel) ?? list[0];
  return (
    <Shell snap={snap}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight">Mail</h1>
          <p className="text-[13px] text-zinc-500">Off-hire notices, invoice disputes and vendor complaints. Nothing is sent without human approval.</p>
        </div>
        <div className="flex gap-1.5">
          {([["draft", `Needs approval (${all.filter((e) => e.status === "draft").length})`], ["sent", "Sent"], ["all", "All"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={cn("press rounded-full px-3.5 py-1.5 text-[12.5px]", filter === k ? "bg-ink font-medium text-white" : "bg-white text-zinc-600 shadow-[var(--shadow-border)] hover:text-ink")}>{l}</button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <section className="card rounded-[22px] p-4">
          <ul className="scroll-contain max-h-[600px] space-y-1.5 overflow-y-auto pr-1">
            {list.map((e) => (
              <li key={e.id}>
                <button onClick={() => setSel(e.id)} className={cn("press flex w-full items-center gap-3 rounded-xl bg-zinc-50 px-3 py-3 text-left shadow-[0_0_0_1px_oklch(0_0_0/0.04)] hover:bg-zinc-100", cur?.id === e.id && "ring-2 ring-brand")}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-ink">{e.subject}</span>
                    <span className="block text-[11.5px] text-zinc-500">{KIND[e.kind]} · {fmtDateTime(e.created_at)}</span>
                  </span>
                  <span className={cn("text-[11px] font-medium capitalize", STATUS[e.status])}>{e.status}</span>
                </button>
              </li>
            ))}
            {!list.length && <li className="py-10 text-center text-[13px] text-zinc-500">Nothing here.</li>}
          </ul>
        </section>
        {cur && snap ? <Detail key={cur.id} snap={snap} e={cur} onChanged={refresh} /> : <section className="card rounded-[22px] p-5"><p className="py-10 text-center text-[13px] text-zinc-500">Select an email.</p></section>}
      </div>
    </Shell>
  );
}
