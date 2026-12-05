"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { fmtDateTime, inr } from "@/lib/util";
import type { Email } from "@/lib/types";
import { api, useSnapshot } from "./client";
import { Shell } from "./Header";
import { InvoiceAudit } from "./InvoiceAudit";
import { Inspector } from "./Inspector";
import { SiteFooter } from "./SiteFooter";

const STATUS: Record<Email["status"], string> = { draft: "bg-orange-50 text-orange-700", approved: "bg-sky-50 text-sky-700", sent: "bg-green-50 text-green-700", failed: "bg-red-50 text-red-700" };

function EmailDetail({ e, onChanged }: { e: Email; onChanged: () => void }) {
  const [body, setBody] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const act = async (action: "approve" | "discard") => {
    setMsg("Working…");
    try { await api(`/api/emails/${e.id}`, { action, body: body ?? undefined }); setMsg(null); onChanged(); } catch (err) { setMsg((err as Error).message); }
  };
  const trigger = e.trigger === "button" ? `Foreman pressed the tag button · sequence ${e.seq} · ${e.gw} acknowledged` : e.trigger === "app" ? "Approved in the companion app or one-click action" : e.trigger === "agent" ? "From an agent recommendation" : "Requested from the dashboard";
  return (
    <div className="pop card space-y-3 rounded-[22px] p-5">
      <div className="flex items-center gap-2 text-[12px] text-zinc-500">
        <span className={cn("rounded-full px-2 py-0.5 font-medium capitalize", STATUS[e.status])}>{e.status}</span>
        {e.kind === "offhire" ? "Off-hire notice" : "Invoice dispute"} · {fmtDateTime(e.created_at)}
      </div>
      <h2 className="text-[18px] font-semibold tracking-tight">{e.subject}</h2>
      <p className="text-[12.5px] text-zinc-500">To {e.to} · {trigger} · written by {e.drafted_by}</p>
      {e.caution && <p className="rounded-xl bg-[#fff1e3] px-3 py-2 text-[12.5px] text-orange-900">{e.caution}</p>}
      {e.status === "draft" ? (
        <textarea value={body ?? e.body} onChange={(x) => setBody(x.target.value)} className="min-h-56 w-full rounded-xl bg-zinc-50 p-3 font-mono text-[12px] leading-relaxed outline-none shadow-[0_0_0_1px_oklch(0_0_0/0.08)] focus-visible:ring-2 focus-visible:ring-brand" aria-label="Email text" />
      ) : (
        <pre className="max-h-72 overflow-auto rounded-xl bg-zinc-50 p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-zinc-700">{e.body}</pre>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <a href={`/api/emails/${e.id}`} className="text-[12.5px] font-medium underline underline-offset-4">{e.attachment_name}</a>
        {e.sent_at && <span className="text-[12px] text-zinc-500">{e.status === "sent" ? "Sent" : "Approved"} {fmtDateTime(e.sent_at)}{e.status === "approved" && " · add RESEND_API_KEY to send by email"}</span>}
        {msg && <span className="text-[12px] text-zinc-500">{msg}</span>}
        {e.status === "draft" && (
          <span className="ml-auto flex gap-2">
            <button onClick={() => act("discard")} className="press rounded-full px-3 py-2 text-[13px] text-zinc-600 hover:text-ink">Discard</button>
            <button onClick={() => act("approve")} className="press rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-white">Approve and send</button>
          </span>
        )}
      </div>
    </div>
  );
}

export function InvoicesPage() {
  const { snap, refresh } = useSnapshot();
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<"invoices" | "log">(useSearchParams().get("tab") === "log" ? "log" : "invoices");
  const [inv, setInv] = useState<string | null>(null);
  const [mail, setMail] = useState<string | null>(null);
  if (!snap) return <Shell><div className="grid min-h-[50vh] place-items-center text-sm text-zinc-500">Loading…</div></Shell>;
  const audits = snap.audits.filter((a) => snap.site.show_sim || !a.is_sample);
  const a = audits.find((x) => x.invoice_id === inv) ?? audits.find((x) => x.disputed_total > 0) ?? audits[0];
  const e = snap.emails.find((x) => x.id === mail) ?? snap.emails[0];
  const row = (on: boolean) => cn("press flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left", on ? "bg-[#fff1e3] shadow-[0_0_0_1px_oklch(0.75_0.14_55/0.5)]" : "card lift");
  return (
    <Shell snap={snap}>
      <div className="rise mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">{tab === "invoices" ? "Invoice audit" : "Off-hire and dispute log"}</h1>
          <p className="text-[13px] text-zinc-500">{tab === "invoices" ? "Each invoice line is checked against sensor hours, the hour-meter photo and the GPS exit time." : "Every notice and dispute, with its trigger and attached evidence."}</p>
        </div>
        <div className="glass flex rounded-full p-1">
          {(["invoices", "log"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={cn("press rounded-full px-3.5 py-1.5 text-[12.5px]", tab === t ? "bg-ink font-medium text-white" : "text-zinc-600")}>
              {t === "invoices" ? `Invoices ${audits.length}` : `Off-hire log ${snap.emails.length}`}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <ul className="space-y-2">
          {tab === "invoices" && audits.map((x) => (
            <li key={x.invoice_id}>
              <button onClick={() => setInv(x.invoice_id)} className={row(x.invoice_id === a?.invoice_id)}>
                <span className="min-w-0 flex-1"><span className="num block text-[14px] font-semibold">{x.number}</span><span className="block truncate text-[11.5px] text-zinc-500">{snap.vendors.find((v) => v.id === x.vendor_id)?.name}</span></span>
                <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-medium", x.disputed_total > 0 ? "bg-red-50 text-red-700" : x.lines.some((l) => l.findings.length) ? "bg-orange-50 text-orange-700" : "bg-green-50 text-green-700")}>{x.disputed_total > 0 ? "Overbilled" : x.lines.some((l) => l.findings.length) ? "Check" : "OK"}</span>
                <span className="num w-16 text-right text-[13px] font-semibold">{x.disputed_total > 0 ? inr(x.disputed_total) : "—"}</span>
              </button>
            </li>
          ))}
          {tab === "log" && snap.emails.length === 0 && <li className="card rounded-2xl p-4 text-[13px] text-zinc-500">No notices yet. Off-hire a machine from the dashboard, the phone app or the tag button.</li>}
          {tab === "log" && snap.emails.map((x) => (
            <li key={x.id}>
              <button onClick={() => setMail(x.id)} className={row(x.id === e?.id)}>
                <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold">{x.kind === "offhire" ? `Off-hire ${x.machine_id}` : `Dispute ${x.invoice_id}`}</span><span className="block text-[11.5px] text-zinc-500">{fmtDateTime(x.created_at)}</span></span>
                <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-medium capitalize", STATUS[x.status])}>{x.status}</span>
              </button>
            </li>
          ))}
        </ul>
        <div>
          {tab === "invoices" && a && <div key={a.invoice_id} className="pop card rounded-[22px] p-5"><h2 className="mb-3 text-[20px] font-semibold tracking-tight">{a.number}</h2><InvoiceAudit snap={snap} a={a} onOpen={setSelected} onChanged={refresh} /></div>}
          {tab === "log" && e && <EmailDetail key={e.id} e={e} onChanged={refresh} />}
        </div>
      </div>
      <SiteFooter />
      <Inspector snap={snap} id={selected} section={null} onSelect={setSelected} onClose={() => setSelected(null)} onChanged={refresh} />
    </Shell>
  );
}
