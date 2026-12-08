"use client";
/**
 * Voice-first copilot. Tap the orb once and talk (Hindi or English); it keeps
 * listening. Typed questions work too. Amber's MCP questions appear in the
 * same thread. Every number in a reply comes from the engine, not a model.
 */
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Pending, Reply } from "@/lib/companion";
import type { McpCall } from "@/lib/types";
import { cn } from "@/lib/utils";
import { inrCompact, inrRangeCompact } from "@/lib/util";
import { useVoice } from "@/components/companion/useVoice";
import { api, type Snapshot } from "./client";
import { evidenceTarget } from "./decisions";

type Lang = "hi" | "en";
type Msg =
  | { id: string; at: number; who: "you"; text: string; translation?: string }
  | { id: string; at: number; who: "trana"; text: { hi: string; en: string }; reply?: Reply; thinking?: boolean };

type Env = { confidence?: number; needs_review?: boolean; citations?: unknown[]; data?: Record<string, unknown> };
function amberAnswer(c: McpCall) {
  const d = (c.response as Env)?.data ?? {};
  if (typeof d.recommendation === "string") return d.recommendation;
  if (Array.isArray(d.actions)) return `${d.actions.length} open actions, ranked by money at stake.`;
  if (d.disputed_total_inr != null) return Number(d.disputed_total_inr) > 0 ? `Dispute ₹${Number(d.disputed_total_inr).toLocaleString("en-IN")} on ${String(d.invoice)}.` : `${String(d.invoice)} matches the evidence.`;
  if (d.status) return `${String(d.id)} is ${String(d.status).replace("_", " ")}.`;
  return d.error ? String(d.error) : "Answered.";
}
const uid = () => Math.random().toString(36).slice(2);

export function VoiceCopilot({ snap, onOpen, onRefresh }: { snap: Snapshot; onOpen: (id: string) => void; onRefresh: () => void }) {
  const [lang, setLang] = useState<Lang>("en");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [ctx, setCtx] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [liveTr, setLiveTr] = useState("");
  const [amberBusy, setAmberBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const other: Lang = lang === "hi" ? "en" : "hi";
  const show = snap.site.show_sim;

  const open = snap.decisions.filter((d) => (d.status === "open" || d.status === "drafted") && d.type !== "keep" && (show || d.source === "live_tag"));
  const money = open.filter((d) => d.savings && d.type !== "review" && !d.needs_review).sort((a, b) => b.savings!.high - a.savings!.high);
  const watched = snap.machines.filter((m) => m.status !== "offhired" && (show || m.source === "live_tag")).length;

  const translate = useCallback(async (text: string) => {
    try {
      const r = await fetch("/api/companion/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, to: other }) });
      return r.ok ? ((await r.json()).translation as string) : undefined;
    } catch { return undefined; }
  }, [other]);

  const speakRef = useRef<(t: string) => void>(() => {});
  const voiceActive = useRef<() => boolean>(() => false);
  const pushTrana = useCallback((text: { hi: string; en: string }, reply?: Reply, speak = true) => {
    setMsgs((m) => [...m.filter((x) => !(x.who === "trana" && x.thinking)), { id: uid(), at: Date.now(), who: "trana", text, reply }]);
    if (speak) speakRef.current(text[lang]);
  }, [lang]);

  const act = useCallback(async (p: Pending) => {
    setMsgs((m) => [...m, { id: uid(), at: Date.now(), who: "trana", text: { hi: "Kar raha hoon…", en: "Working on it…" }, thinking: true }]);
    try {
      const r = await api<{ hi: string; en: string }>("/api/companion/act", { ...p, role: "pm" });
      pushTrana({ hi: r.hi, en: r.en }, undefined, voiceActive.current());
      setPending(null);
      onRefresh();
    } catch (e) {
      const msg = (e as Error).message;
      pushTrana({ hi: msg.includes("PIN") ? "Pehle Unlock dabakar PIN daaliye." : `Nahi ho paaya: ${msg}`, en: msg.includes("PIN") ? "Unlock with the site PIN first (top right)." : `That failed: ${msg}` });
    }
  }, [pushTrana, onRefresh]);

  const ask = useCallback(async (text: string, typed = false) => {
    const id = uid();
    setMsgs((m) => [...m, { id, at: Date.now(), who: "you", text }, { id: uid(), at: Date.now() + 1, who: "trana", text: { hi: "Soch raha hoon…", en: "Thinking…" }, thinking: true }]);
    setLiveTr("");
    if (!typed) translate(text).then((tr) => tr && setMsgs((m) => m.map((x) => (x.id === id && x.who === "you" ? { ...x, translation: tr } : x))));
    try {
      const r = await fetch("/api/companion/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, lang, role: "pm", machine_id: ctx, pending }) });
      const reply = (await r.json()) as Reply;
      if (reply.intent === "confirm" && (reply.pending ?? pending)) { setMsgs((m) => m.filter((x) => !(x.who === "trana" && x.thinking))); await act((reply.pending ?? pending)!); return; }
      if (reply.machine_id) setCtx(reply.machine_id);
      setPending(reply.intent === "cancel" ? null : reply.pending ?? null);
      pushTrana({ hi: reply.hi, en: reply.en }, reply, !typed);
    } catch {
      pushTrana({ hi: "Server se jawab nahi aaya.", en: "No answer from the server." }, undefined, false);
    }
  }, [lang, ctx, pending, act, translate, pushTrana]);

  const voice = useVoice(lang, (t) => ask(t));
  useEffect(() => { speakRef.current = voice.speak; voiceActive.current = voice.isActive; }, [voice.speak, voice.isActive]);
  useEffect(() => {
    if (!voice.interim || voice.interim.length < 4) return;
    const t = setTimeout(() => { translate(voice.interim).then((tr) => tr && setLiveTr(tr)); }, 650);
    return () => clearTimeout(t);
  }, [voice.interim, translate]);

  // Thread = conversation + Amber's MCP questions, in time order.
  const thread = useMemo(() => {
    const amber = snap.mcp_calls.slice(-4).map((c) => ({ kind: "amber" as const, at: new Date(c.created_at).getTime(), c }));
    const mine = msgs.map((m) => ({ kind: "msg" as const, at: m.at, m }));
    return [...amber, ...mine].sort((a, b) => a.at - b.at);
  }, [snap.mcp_calls, msgs]);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [thread.length]);

  const runAmber = async () => {
    setAmberBusy(true);
    try { await fetch("/api/amber", { method: "POST" }); onRefresh(); } finally { setAmberBusy(false); }
  };

  const listening = voice.state === "listening" || voice.state === "hearing" || voice.state === "starting";
  const orbState = msgs.some((m) => m.who === "trana" && m.thinking) ? "thinking" : voice.state;
  const statusLine =
    voice.state === "unsupported" ? "Voice needs Chrome or Edge"
    : voice.state === "denied" ? "Microphone blocked in browser settings"
    : voice.state === "speaking" ? "Speaking"
    : listening ? (pending ? "Listening · say “yes, do it”" : "Listening · just ask")
    : "Tap the orb and talk";

  return (
    <section className="card flex h-full min-h-[680px] flex-col rounded-[24px] p-4">
      <div className="flex items-center gap-2.5">
        <Image src="/logo.png" alt="" width={34} height={34} className="rounded-[10px]" />
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] leading-tight font-semibold">Trana Copilot</h2>
          <p className="flex items-center gap-1.5 text-[11.5px] text-zinc-500">
            <span className={cn("size-1.5 rounded-full", listening ? "live-dot bg-green-600" : "bg-zinc-300")} />
            {statusLine} · watching {watched} machines
          </p>
        </div>
        <div className="flex rounded-full bg-zinc-100 p-0.5 text-[11.5px]">
          {(["en", "hi"] as const).map((l) => (
            <button key={l} onClick={() => setLang(l)} className={cn("press rounded-full px-2.5 py-1", lang === l ? "bg-white font-semibold shadow-[var(--shadow-border)]" : "text-zinc-500")}>{l === "en" ? "EN" : "हिंदी"}</button>
          ))}
        </div>
      </div>

      <div ref={scroller} className="scroll-contain -mx-1 mt-3 flex-1 space-y-3 overflow-y-auto px-1">
        <div className="rise space-y-2.5">
          <p className="text-[13px] leading-relaxed text-zinc-800">
            {open.length === 0 ? "Nothing needs a decision. Every machine on hire is working or needed soon." : <>{open.length} items need a decision. Acting on them can save <b className="num">{inrRangeCompact(money.reduce((s, d) => s + Math.max(0, d.savings!.low), 0), money.reduce((s, d) => s + d.savings!.high, 0))}</b>.</>}
          </p>
          {money.length >= 2 && (
            <div className="grid grid-cols-2 gap-2">
              {money.slice(0, 2).map((d) => (
                <button key={d.key} onClick={() => onOpen(evidenceTarget(d))} className="press card lift rounded-xl p-2.5 text-left">
                  <span className="block font-mono text-[12px] font-semibold">{d.machine_id ?? d.invoice_id}</span>
                  <span className="block truncate text-[11px] text-zinc-500">{d.type === "offhire" ? "Off-hire" : d.type === "move" ? "Move" : "Dispute"}</span>
                  <span className="mt-1.5 flex items-baseline justify-between"><span className={cn("text-[11px] font-semibold", d.type === "dispute" ? "text-red-600" : "text-[#c2410c]")}>{d.type === "dispute" ? "Overbilled" : "Costing"}</span><span className="num text-[12px] font-semibold">{inrCompact(d.savings!.high)}</span></span>
                  <span className="mt-1 block h-1 overflow-hidden rounded-full bg-zinc-100"><span className="block h-full rounded-full bg-[#f2780c]" style={{ width: `${Math.max(8, (d.savings!.high / money[0].savings!.high) * 100)}%` }} /></span>
                </button>
              ))}
            </div>
          )}
          <div>
            <p className="mb-1.5 text-[11.5px] font-medium text-zinc-500">Suggested</p>
            <div className="flex flex-wrap gap-1.5">
              {[lang === "hi" ? "Sabse zyada paisa kahan ja raha hai?" : "What is wasting the most money?", ...money.slice(0, 2).map((d) => (lang === "hi" ? `${d.machine_id ?? d.invoice_id} ka kya status hai?` : `What is ${d.machine_id ?? d.invoice_id}'s status?`))].map((q) => (
                <button key={q} onClick={() => ask(q, true)} className="press rounded-full bg-zinc-100 px-3 py-1.5 text-[12px] text-zinc-700 hover:bg-zinc-200">{q}</button>
              ))}
            </div>
          </div>
        </div>

        {thread.map((t) =>
          t.kind === "amber" ? (
            <div key={t.c.id} className="rise space-y-1.5">
              <div className="flex justify-end">
                <p className="max-w-[88%] rounded-2xl rounded-br-md bg-[#f6e9f2] px-3 py-2 text-[12.5px] leading-snug text-zinc-800">
                  <span className="block text-[10.5px] font-semibold text-[#9d3c7a]">Amber · Kaya AI</span>
                  {t.c.note ?? `Called ${t.c.tool}`}
                </p>
              </div>
              <p className="max-w-[92%] text-[12.5px] leading-snug text-zinc-800">
                {amberAnswer(t.c)}
                <span className="num mt-0.5 block text-[10.5px] text-zinc-400">{t.c.tool} · confidence {(t.c.response as Env)?.confidence ?? "—"} · {(t.c.response as Env)?.citations?.length ?? 0} sources · {t.c.ms} ms</span>
              </p>
            </div>
          ) : t.m.who === "you" ? (
            <div key={t.m.id} className="rise flex flex-col items-end">
              <p className="max-w-[88%] rounded-2xl rounded-br-md bg-ink px-3 py-2 text-[13px] text-white">{t.m.text}</p>
              {t.m.translation && <p className="mt-1 max-w-[88%] text-right text-[11px] text-zinc-500">{other.toUpperCase()} · {t.m.translation}</p>}
            </div>
          ) : (
            <div key={t.m.id} className="rise">
              <p className={cn("text-[14px] leading-snug font-medium", t.m.thinking && "text-zinc-400")}>{t.m.text[lang]}</p>
              {!t.m.thinking && <p className="mt-0.5 text-[11px] text-zinc-500">{other.toUpperCase()} · {t.m.text[other]}</p>}
              {t.m.reply?.card && (
                <div className="pop card mt-2 rounded-2xl p-3">
                  <p className="text-[12.5px] text-zinc-600">{t.m.reply.card.title}</p>
                  {t.m.reply.card.value && <p className={cn("num text-[18px] font-semibold", t.m.reply.card.tone === "save" ? "text-green-700" : t.m.reply.card.tone === "warn" ? "text-[#c2410c]" : "")}>{t.m.reply.card.value}</p>}
                  {t.m.reply.card.meta && <p className="mt-0.5 text-[11.5px] text-zinc-500">{t.m.reply.card.meta}</p>}
                  {t.m.reply.card.actionable && pending && t.m.reply.pending?.key === pending.key && (
                    <div className="mt-2.5 flex gap-2">
                      <button onClick={() => { setPending(null); pushTrana({ hi: "Theek hai, abhi nahi.", en: "OK, not now." }, undefined, false); }} className="press flex-1 rounded-xl bg-white py-2 text-[13px] shadow-[0_0_0_1px_oklch(0_0_0/0.12)]">Not now</button>
                      <button onClick={() => act(pending)} className="press flex-1 rounded-xl bg-ink py-2 text-[13px] font-semibold text-white">Confirm</button>
                    </div>
                  )}
                  {t.m.reply.machine_id && <button onClick={() => onOpen(t.m.who === "trana" && t.m.reply?.machine_id ? t.m.reply.machine_id : "")} className="mt-2 text-[11.5px] font-medium text-zinc-500 hover:text-ink">Open evidence</button>}
                </div>
              )}
              {t.m.reply?.list && (
                <div className="card mt-2 overflow-hidden rounded-2xl">
                  {t.m.reply.list.map((it) => (
                    <button key={it.target} onClick={() => onOpen(it.target)} className="flex w-full items-center justify-between gap-2 border-b border-black/5 px-3 py-2 text-left text-[12.5px] last:border-0 hover:bg-zinc-50">
                      <span>{it.label}</span><span className={cn("num font-semibold", it.tone === "red" ? "text-red-600" : "text-[#c2410c]")}>{it.value}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ),
        )}
      </div>

      {/* Voice-first composer */}
      <div className="mt-3 rounded-[20px] bg-[linear-gradient(180deg,#fffaf0,#fff3d6)] p-3 shadow-[var(--shadow-border)]">
        <div className="min-h-[38px]">
          {voice.interim ? (
            <>
              <p className="text-[15px] leading-snug font-semibold text-zinc-600">{voice.interim}</p>
              {liveTr && <p className="text-[11px] text-zinc-500">{other.toUpperCase()} · {liveTr}</p>}
            </>
          ) : (
            <p className="text-[13px] text-zinc-500">{listening ? (lang === "hi" ? "Main sun raha hoon…" : "I'm listening…") : lang === "hi" ? "Orb dabaiye aur boliye, ya type kijiye." : "Tap the orb and speak, or type below."}</p>
          )}
        </div>
        <div className="mt-2 flex items-center gap-2.5">
          <button onClick={() => (voice.isActive() ? voice.stop() : voice.start())} className="press relative grid size-12 shrink-0 place-items-center" aria-label={listening ? "Stop listening" : "Start listening"}>
            <span className="orb orb-mini size-12 [grid-area:1/1]" data-state={orbState} />
            <span className="z-10 text-[10px] font-bold tracking-wide text-ink/80 [grid-area:1/1]">{listening ? "ON" : "MIC"}</span>
          </button>
          <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { ask(draft.trim(), true); setDraft(""); } }}>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={lang === "hi" ? "SL-07 ka kya status hai?" : "Ask about a machine or invoice"} className="h-10 min-w-0 flex-1 rounded-full bg-white px-4 text-[13px] shadow-[0_0_0_1px_oklch(0_0_0/0.08)] outline-none focus-visible:ring-2 focus-visible:ring-brand" />
            <button type="submit" className="press h-10 rounded-full bg-ink px-4 text-[13px] font-medium text-white">Ask</button>
          </form>
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
          <span>Amber connects over MCP at <span className="font-mono">/api/mcp</span></span>
          <button onClick={runAmber} disabled={amberBusy} className="press rounded-full bg-[#f6e9f2] px-3 py-1 font-medium text-[#9d3c7a] disabled:opacity-50">{amberBusy ? "Amber is asking…" : "Run Amber scenario"}</button>
        </div>
      </div>
    </section>
  );
}
