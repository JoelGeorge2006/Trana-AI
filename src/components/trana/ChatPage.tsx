"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useSnapshot } from "./client";
import { useVoice } from "@/components/companion/useVoice";
import { Shell } from "./Header";
import { AmberConsole } from "./AmberConsole";
import { RecommendationsPanel } from "./RecommendationsPanel";

interface Step { tool: string; args: Record<string, unknown>; result: unknown; ms: number }
interface Msg { role: "user" | "model"; text: string; steps?: Step[]; model?: string; error?: boolean }

const SUGGEST = [
  "Which machines should I off-hire this week? Cite the notice clauses.",
  "Should I pay invoice INV-902? Check the hour cap clause.",
  "We need a scissor lift in Zone C. Rent a new one or move one?",
  "Which decisions need a person to check, and why?",
];

function Answer({ text }: { text: string }) {
  return (
    <div className="space-y-1 text-[13.5px] leading-relaxed text-zinc-800">
      {text.split("\n").map((l, i) => {
        const t = l.replace(/\*\*/g, "");
        if (/^(#+\s*)?(Recommend|Do not|Needs a person)/i.test(t.trim()))
          return <p key={i} className="pt-2 text-[11px] font-semibold tracking-wide text-[#c2410c] uppercase">{t.replace(/^#+\s*/, "").replace(/:$/, "")}</p>;
        if (/^\s*[-*•]\s+/.test(t))
          return <p key={i} className="flex gap-2 pl-1"><span className="text-zinc-400">•</span><span>{t.replace(/^\s*[-*•]\s+/, "")}</span></p>;
        return t.trim() ? <p key={i}>{t}</p> : <div key={i} className="h-1" />;
      })}
    </div>
  );
}

function Steps({ steps }: { steps: Step[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {steps.map((s, i) => {
        const r = s.result as { confidence?: number; citations?: unknown[] };
        return (
          <div key={i} className="w-full">
            <button onClick={() => setOpen(open === i ? null : i)} className="rounded-full bg-zinc-100 px-2.5 py-1 font-mono text-[11px] text-zinc-700 shadow-[var(--shadow-border)] hover:bg-zinc-200/70">
              {s.tool}({Object.values(s.args).map((v) => JSON.stringify(v)).join(", ")}) · {r?.citations?.length ?? 0} sources · conf {r?.confidence ?? "—"} · {s.ms} ms
            </button>
            {open === i && <pre className="scroll-contain mt-1.5 max-h-60 overflow-auto rounded-xl bg-zinc-50 p-3 text-[10.5px] text-zinc-700 shadow-[var(--shadow-border)]">{JSON.stringify(s.result, null, 2)}</pre>}
          </div>
        );
      })}
    </div>
  );
}

export function ChatPage() {
  const { snap, refresh } = useSnapshot();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: "user", text }];
    setMsgs(next);
    setDraft("");
    setBusy(true);
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next.map((m) => ({ role: m.role, text: m.text })) }) });
      const j = await r.json();
      setMsgs([...next, r.ok ? { role: "model", text: j.text, steps: j.steps, model: j.model } : { role: "model", text: j.error ?? "The agent failed.", error: true }]);
      refresh();
    } catch (e) {
      setMsgs([...next, { role: "model", text: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  const voice = useVoice("en", (t) => send(t));
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [msgs.length, busy]);
  const listening = voice.state === "listening" || voice.state === "hearing" || voice.state === "starting";
  const geminiConnected = !!snap?.llm_configured;

  return (
    <Shell snap={snap}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[26px] leading-tight font-semibold tracking-tight">Chat</h1>
          <p className="text-[13px] text-zinc-500">Gemini advisor comparing foreman voice &amp; form inputs against signed contract clauses.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium shadow-[var(--shadow-border)]",
            geminiConnected ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-800",
          )}>
            <span className={cn("size-2 rounded-full", geminiConnected ? "bg-green-500" : "bg-amber-500")} />
            {geminiConnected ? "Gemini connected · gemini-3.8-flash" : "Gemini key not set"}
          </span>
          <span className="rounded-full bg-white px-3 py-1 text-[11.5px] text-zinc-600 shadow-[var(--shadow-border)]">
            Kaya MCP · 6 tools
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_420px] xl:items-stretch">
        <section className="card flex h-[540px] flex-col rounded-[22px] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] pb-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold tracking-tight">Gemini Assistant</h2>
              <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-medium", geminiConnected ? "bg-green-100 text-green-800" : "bg-zinc-100 text-zinc-600")}>
                {geminiConnected ? "Connected" : "Offline"}
              </span>
            </div>
            <span className="text-[12px] text-zinc-500">Kaya MCP tools (/api/mcp)</span>
          </div>
          <div ref={scroller} className="scroll-contain min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            {msgs.length === 0 && (
              <div className="py-4">
                <p className="text-[13.5px] text-zinc-600">Ask about off-hire decisions, invoice disputes, or moving idle equipment. Trana queries the MCP server and cites contract clauses.</p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {SUGGEST.map((s) => (
                    <button key={s} onClick={() => send(s)} className="press surface rounded-2xl p-3 text-left text-[13px] text-zinc-800 hover:bg-zinc-50">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="rise flex justify-end">
                  <p className="max-w-[80%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-[13.5px] text-white">{m.text}</p>
                </div>
              ) : (
                <div key={i} className={cn("rise surface rounded-2xl p-4", m.error && "border-red-300 bg-red-50/70")}>
                  <Answer text={m.text} />
                  {m.steps && m.steps.length > 0 && <Steps steps={m.steps} />}
                  {m.model && <p className="mt-2 font-mono text-[11px] text-zinc-400">{m.model}</p>}
                </div>
              ),
            )}
            {busy && <p className="text-[13px] text-zinc-500">Gemini is checking the MCP tools and clauses…</p>}
          </div>
          <form className="mt-4 flex items-center gap-2 border-t border-black/[0.06] pt-3" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
            <button type="button" onClick={() => (voice.isActive() ? voice.stop() : voice.start())} className="press grid size-11 shrink-0 place-items-center" aria-label={listening ? "Stop listening" : "Speak"}>
              <span className="orb orb-mini size-11 [grid-area:1/1]" data-state={voice.state} />
              <span className="z-10 text-[9px] font-bold text-[#1d1404] [grid-area:1/1]">{listening ? "ON" : "MIC"}</span>
            </button>
            <input value={voice.interim || draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about a machine, an invoice, or a clause…" className="h-11 min-w-0 flex-1 rounded-full bg-zinc-100 px-4 text-[13.5px] text-ink outline-none placeholder:text-zinc-500 focus-visible:ring-2 focus-visible:ring-ink/20" />
            <button disabled={busy} className="press h-11 rounded-full bg-brand px-5 text-[13.5px] font-semibold text-ink shadow-[var(--shadow-border)] disabled:opacity-50">Send</button>
          </form>
        </section>

        <div>
          {snap && <RecommendationsPanel snap={snap} onChanged={refresh} title="Gemini model recommendations" limit={5} className="h-[540px]" />}
        </div>
      </div>

      {snap && (
        <div className="mt-4">
          <AmberConsole snap={snap} onChanged={refresh} layout="horizontal" />
        </div>
      )}
    </Shell>
  );
}
