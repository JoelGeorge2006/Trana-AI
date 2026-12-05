"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Mic, X, QrCode, Building2, Check, BellRing, Download, WifiOff, MicOff, Forklift, Zap } from "lucide-react";
import type { Pending, Reply } from "@/lib/companion";
import type { Snapshot, MachineView } from "@/lib/engine";
import { cn } from "@/lib/utils";
import { inr, fmtDateTime } from "@/lib/util";
import { api, getPin, setPin, getServer, setServer, initPlatform, platform, scanQr, enableAlerts, alertsAllowed, showAlert, onAlertOpen } from "@/components/companion/platform";
import { useVoice } from "./useVoice";
import { QrScanner } from "./QrScanner";

type Role = "foreman" | "pm";
type Lang = "hi" | "en";
interface Settings { role: Role; zone: string; lang: Lang; setup: boolean; notify: boolean }
interface Turn { text: string; translation?: string; tapped?: boolean }
interface AgentTurn { reply?: Reply; text: { hi: string; en: string }; thinking?: boolean }
interface LastAction { title: string; quote: string; at: string; ok: boolean; note: string }

const SKEY = "trana-companion";
const DEFAULTS: Settings = { role: "foreman", zone: "zone-b", lang: "hi", setup: false, notify: false };
const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const TYPE: Record<string, string> = { scissor_lift: "scissor lift", boom_lift: "boom lift", dg_set: "DG set", compressor: "compressor", lighting_tower: "lighting tower" };

function MachineCard({ m, onScan }: { m: MachineView; onScan: () => void }) {
  const line =
    m.status === "working" ? { t: `Working · ${m.hours_today} h today`, c: "text-green-700" }
    : m.status === "no_signal" ? { t: "No data from tag yet", c: "text-zinc-500" }
    : m.status === "offhired" ? { t: "Off-hired", c: "text-zinc-500" }
    : { t: `Idle ${m.idle_days < 1 ? `${Math.round(m.idle_days * 24)} h` : `${Math.round(m.idle_days)} days`} · ${inr(m.day_rate)}/day`, c: "text-[#c2410c]" };
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-[#f6e7c2] text-[#b45309]">{m.type === "dg_set" ? <Zap className="size-5" /> : <Forklift className="size-5" />}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[17px] leading-tight font-semibold">{m.id} {TYPE[m.type]}</p>
        <p className={cn("text-[14px] font-medium", line.c)}>{line.t}</p>
      </div>
      <button onClick={onScan} className="press grid size-11 shrink-0 place-items-center rounded-full bg-white shadow-[var(--shadow-border)]" aria-label="Scan a machine QR code"><QrCode className="size-5" /></button>
    </div>
  );
}

export function Companion() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [tab, setTab] = useState<"home" | "settings">("home");
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [online, setOnline] = useState(true);
  const [ctx, setCtx] = useState<string | null>(null);
  const [user, setUser] = useState<Turn | null>(null);
  const [agent, setAgent] = useState<AgentTurn | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [liveTr, setLiveTr] = useState("");
  const [last, setLast] = useState<LastAction | null>(null);
  const [scan, setScan] = useState(false);
  const [pinDraft, setPinDraft] = useState("");
  const [install, setInstall] = useState<{ prompt: () => Promise<void> } | null>(null);
  const askedFromUrl = useRef(false);
  const notified = useRef<Set<string>>(new Set());
  const askRef = useRef<(text: string, tapped?: boolean) => void>(() => {});
  const settingsLang = useRef<Lang>("hi");

  // ---------- boot: settings, service worker, URL params, cached data
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setSettings(load(SKEY, DEFAULTS));
    setLast(load<LastAction | null>("trana-last-action", null));
    setOnline(navigator.onLine);
    const cached = load<Snapshot | null>("trana-last-snap", null);
    if (cached) setSnap(cached);
    const m = new URLSearchParams(location.search).get("m");
    if (m) setCtx(m.toUpperCase());
    /* eslint-enable react-hooks/set-state-in-effect */
    notified.current = new Set(load<{ keys: string[] }>("trana-notified", { keys: [] }).keys);
    initPlatform();
    const bip = (e: Event) => { e.preventDefault(); setInstall(e as unknown as { prompt: () => Promise<void> }); };
    window.addEventListener("beforeinstallprompt", bip);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("beforeinstallprompt", bip); window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  const update = (p: Partial<Settings>) => setSettings((s) => { const n = { ...s, ...p }; save(SKEY, n); return n; });

  // ---------- data (every 15 s; cached for offline)
  const refresh = useCallback(async () => {
    try {
      const r = await api("/api/state", { cache: "no-store" });
      if (!r.ok) return;
      const j = (await r.json()) as Snapshot;
      setSnap(j);
      save("trana-last-snap", j);
    } catch { /* offline: keep cached */ }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [refresh]);

  const fleet = useMemo(() => snap?.machines.map((m) => m.id) ?? [], [snap]);
  const openScan = useCallback(async () => {
    if (!scanQr) { setScan(true); return; }
    const raw = await scanQr();
    if (!raw) return;
    let id: string | null = null;
    try { id = new URL(raw).searchParams.get("m"); } catch { id = raw.trim(); }
    id = id?.toUpperCase() ?? null;
    if (id && fleet.includes(id)) { setCtx(id); askRef.current(settingsLang.current === "hi" ? `${id} ka kya status hai?` : `What is ${id}'s status?`, true); }
  }, [fleet]);
  const machine = ctx ? snap?.machines.find((m) => m.id === ctx) : undefined;
  const flagged = useMemo(() => {
    if (!snap) return [];
    return snap.decisions
      .filter((d) => d.status === "open" && (d.type === "offhire" || d.type === "move") && !d.needs_review && d.machine_id)
      .map((d) => ({ d, m: snap.machines.find((x) => x.id === d.machine_id)! }))
      .filter(({ m }) => settings.role === "pm" || m.zone_id === settings.zone)
      .sort((a, b) => (b.d.savings?.high ?? 0) - (a.d.savings?.high ?? 0));
  }, [snap, settings.role, settings.zone]);

  // ---------- voice
  const lang = settings.lang;
  const other: Lang = lang === "hi" ? "en" : "hi";
  const translate = useCallback(async (text: string): Promise<string | undefined> => {
    try {
      const r = await api("/api/companion/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, to: other }) });
      const j = await r.json();
      return r.ok ? j.translation : undefined;
    } catch { return undefined; }
  }, [other]);

  const speakRef = useRef<(t: string) => void>(() => {});
  const say = useCallback((t: { hi: string; en: string }) => speakRef.current(t[lang]), [lang]);

  const act = useCallback(async (p: Pending) => {
    if (!getPin()) {
      const t = { hi: "Is kaam ke liye PIN chahiye. Settings mein PIN daaliye.", en: "This needs the site PIN. Add it in Settings." };
      setAgent({ text: t }); say(t); return;
    }
    if (!navigator.onLine) {
      const t = { hi: "Internet nahi hai. Signal aane par dobara Confirm dabaiye.", en: "No internet. Tap Confirm again when you have signal." };
      setAgent({ text: t }); say(t); return;
    }
    setAgent({ text: { hi: "Kar raha hoon…", en: "Working on it…" }, thinking: true });
    try {
      const r = await api("/api/companion/act", { method: "POST", headers: { "Content-Type": "application/json", "x-admin-pin": getPin() }, body: JSON.stringify({ ...p, role: settings.role }) });
      const j = await r.json();
      const t = r.ok ? { hi: j.hi, en: j.en } : { hi: `Nahi ho paaya: ${j.error}`, en: `That failed: ${j.error}` };
      setAgent({ text: t });
      setPending(null);
      say(t);
      if (r.ok) {
        const la: LastAction = {
          title: p.op === "move" ? `Move approved · ${p.machine_id}` : `${p.op === "offhire" ? "Off-hire" : "Dispute"} ${j.email_status === "sent" ? "sent" : "approved"} · ${p.machine_id ?? p.invoice_id}`,
          quote: user?.text ?? "Confirm", at: new Date().toISOString(), ok: !!j.ok,
          note: `Approved by ${settings.role === "pm" ? "PM-01" : "FM-01"} ${user?.tapped ? "with a tap" : "by voice"}`,
        };
        setLast(la); save("trana-last-action", la);
        refresh();
      }
    } catch {
      const t = { hi: "Network error. Dobara koshish kijiye.", en: "Network error. Please try again." };
      setAgent({ text: t }); say(t);
    }
  }, [say, settings.role, user, refresh]);

  const ask = useCallback(async (text: string, tapped = false) => {
    setUser({ text, tapped });
    setLiveTr("");
    if (!tapped) translate(text).then((tr) => tr && setUser((u) => (u && u.text === text ? { ...u, translation: tr } : u)));
    setAgent({ text: { hi: "Soch raha hoon…", en: "Thinking…" }, thinking: true });
    try {
      const r = await api("/api/companion/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, lang, role: settings.role, zone: settings.zone, machine_id: ctx, pending }) });
      const reply = (await r.json()) as Reply;
      if (reply.intent === "confirm" && (reply.pending ?? pending)) { await act((reply.pending ?? pending)!); return; }
      setAgent({ reply, text: { hi: reply.hi, en: reply.en } });
      if (reply.machine_id) setCtx(reply.machine_id);
      setPending(reply.intent === "cancel" ? null : reply.pending ?? null);
      say({ hi: reply.hi, en: reply.en });
    } catch {
      const t = { hi: "Server se jawab nahi aaya. Tap card use kijiye.", en: "No answer from the server. Use the tap cards." };
      setAgent({ text: t });
    }
  }, [lang, settings.role, settings.zone, ctx, pending, act, translate, say]);

  const voice = useVoice(lang, (t) => ask(t));
  useEffect(() => { askRef.current = ask; settingsLang.current = lang; }, [ask, lang]);
  // A tapped native alert opens the voice screen on that machine.
  useEffect(() => onAlertOpen((url) => {
    const m = new URL(url, "https://trana.local").searchParams.get("m");
    if (m) { setTab("home"); setCtx(m.toUpperCase()); askRef.current(settingsLang.current === "hi" ? `${m.toUpperCase()} ka kya status hai?` : `What is ${m.toUpperCase()}'s status?`, true); }
  }), []);
  useEffect(() => { speakRef.current = voice.speak; }, [voice.speak]);

  // Start listening as soon as the app opens (after first-run setup).
  const startedOnce = useRef(false);
  useEffect(() => {
    if (settings.setup && !startedOnce.current) { startedOnce.current = true; voice.start(); }
  }, [settings.setup, voice]);

  // Live translation of what is being said (debounced).
  useEffect(() => {
    if (!voice.interim || voice.interim.length < 4) return;
    const t = setTimeout(() => { translate(voice.interim).then((tr) => tr && setLiveTr(tr)); }, 650);
    return () => clearTimeout(t);
  }, [voice.interim, translate]);

  // Notification tap opens /app?m=SL-07&ask=1: ask about that machine straight away.
  useEffect(() => {
    if (!snap || askedFromUrl.current) return;
    const p = new URLSearchParams(location.search);
    const m = p.get("m");
    if (p.get("ask") === "1" && m && fleet.includes(m.toUpperCase())) {
      askedFromUrl.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time deep link from a notification
      ask(lang === "hi" ? `${m.toUpperCase()} ka kya status hai?` : `What is ${m.toUpperCase()}'s status?`, true);
    }
  }, [snap, fleet, ask, lang]);

  // ---------- alerts
  const notify = useCallback(async (force = false) => {
    if (!alertsAllowed()) return;
    for (const { d, m } of flagged) {
      if (!force && (notified.current.has(d.key) || document.visibilityState === "visible")) continue;
      const days = Math.round(m.idle_days);
      const title = d.type === "offhire" ? `${m.id} has been idle ${days} days. Off-hire?` : `${m.id} idle ${days} days. Move it?`;
      const body = `${lang === "hi" ? "Bachat" : "Saves"} ${d.savings ? inr(d.savings.high) : ""}. Tap to answer by voice.`;
      await showAlert(Math.abs([...d.key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)), title, body, `/app?m=${m.id}&ask=1`);
      notified.current.add(d.key);
      save("trana-notified", { keys: [...notified.current] });
      if (force) break;
    }
  }, [flagged, lang]);
  useEffect(() => { if (settings.notify) notify(); }, [flagged, settings.notify, notify]);

  // ---------- derived UI
  const zoneName = snap?.zones.find((z) => z.id === settings.zone)?.name.split(" · ")[0] ?? "Zone";
  const orbState = agent?.thinking ? "thinking" : voice.state;
  const conversing = !!(user || agent);
  const hint = settings.role === "pm" ? (lang === "hi" ? "“Is hafte sabse zyada paisa kahan ja raha hai?”" : "“What's wasting the most money this week?”") : lang === "hi" ? `“${flagged[0]?.m.id ?? "SL-07"} ka kya status hai?”` : `“What's ${flagged[0]?.m.id ?? "SL-07"}'s status?”`;
  const caption =
    voice.state === "unsupported" ? "Voice is not supported in this browser. Use the tap cards."
    : voice.state === "denied" ? "Microphone is blocked. Allow it in Chrome site settings."
    : voice.state === "offline" || !online ? "No internet: voice is off. Tap cards still work."
    : voice.state === "off" ? "Tap to start listening"
    : voice.state === "speaking" ? (lang === "hi" ? "Bol raha hoon…" : "Speaking…")
    : pending ? (lang === "hi" ? "Sun raha hoon · boliye “Haan, kar do”" : "Listening · say “Yes, do it”")
    : lang === "hi" ? "Sun raha hoon · bolkar poochiye" : "Listening · just ask";
  const idleCost = snap ? snap.machines.filter((m) => m.status === "idle" || m.status === "red").reduce((s, m) => s + m.day_rate, 0) : 0;

  // ---------- first run
  if (!settings.setup)
    return (
      <Frame tab={tab} setTab={setTab} settings={settings} online={online} zoneName={zoneName}>
        <div className="flex flex-1 flex-col px-6 pt-6 pb-10">
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Talk to your site.</h1>
          <p className="mt-2 text-[15px] text-zinc-600">Ask about any rented machine in Hindi or English. Trana AI answers with the evidence, and acts when you say “haan”.</p>
          <p className="mt-6 text-[13px] font-medium text-zinc-500">I am the</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {(["foreman", "pm"] as const).map((r) => (
              <button key={r} onClick={() => update({ role: r })} className={cn("press rounded-2xl px-4 py-3 text-left text-[15px] font-semibold", settings.role === r ? "bg-ink text-white" : "bg-white shadow-[var(--shadow-border)]")}>
                {r === "foreman" ? "Foreman" : "Project manager"}
              </button>
            ))}
          </div>
          {settings.role === "foreman" && (
            <>
              <p className="mt-5 text-[13px] font-medium text-zinc-500">My zone</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(snap?.zones ?? []).map((z) => (
                  <button key={z.id} onClick={() => update({ zone: z.id })} className={cn("press rounded-full px-4 py-2 text-[14px] font-medium", settings.zone === z.id ? "bg-brand text-ink" : "bg-white shadow-[var(--shadow-border)]")}>{z.name.split(" · ")[0]}</button>
                ))}
              </div>
            </>
          )}
          <p className="mt-5 text-[13px] font-medium text-zinc-500">Language</p>
          <div className="mt-2 flex gap-2">
            {(["hi", "en"] as const).map((l) => (
              <button key={l} onClick={() => update({ lang: l })} className={cn("press rounded-full px-4 py-2 text-[14px] font-medium", settings.lang === l ? "bg-brand text-ink" : "bg-white shadow-[var(--shadow-border)]")}>{l === "hi" ? "हिंदी" : "English"}</button>
            ))}
          </div>
          <p className="mt-5 text-[13px] font-medium text-zinc-500">Site PIN (needed to confirm actions)</p>
          <input value={pinDraft} onChange={(e) => setPinDraft(e.target.value)} type="password" inputMode="numeric" placeholder="PIN" className="mt-2 h-12 rounded-2xl bg-white px-4 text-[16px] shadow-[var(--shadow-border)] outline-none focus-visible:ring-2 focus-visible:ring-brand" />
          <button
            onClick={() => { if (pinDraft) setPin(pinDraft); update({ setup: true }); }}
            className="press mt-auto flex h-14 items-center justify-center gap-2 rounded-full bg-ink text-[16px] font-semibold text-white [margin-top:32px]"
          >
            <Mic className="size-5" /> Start listening
          </button>
          <p className="mt-3 text-center text-[12px] text-zinc-500">{platform.native ? "Android" : "Chrome"} will ask for the microphone once. After that, Trana listens whenever the app is open.</p>
        </div>
      </Frame>
    );

  return (
    <Frame tab={tab} setTab={setTab} settings={settings} online={online} zoneName={zoneName}>
      {scan && <QrScanner fleet={fleet} onFound={(id) => { setScan(false); setCtx(id); ask(lang === "hi" ? `${id} ka kya status hai?` : `What is ${id}'s status?`, true); }} onClose={() => setScan(false)} />}

      {tab === "settings" ? (
        <SettingsPane snap={snap} settings={settings} update={update} install={install} onTestAlert={async () => {
          const ok = await enableAlerts();
          update({ notify: ok });
          if (ok) setTimeout(() => notify(true), 50);
        }} />
      ) : (
        <div className="flex flex-1 flex-col px-5 pb-6">
          {/* Context: machine card (foreman) or site numbers (PM) */}
          {settings.role === "pm" ? (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl bg-white/80 px-4 py-3 shadow-[var(--shadow-border)]"><p className="text-[13px] text-zinc-500">On hire</p><p className="num text-[26px] font-semibold">{snap?.machines.filter((m) => m.status !== "offhired").length ?? "—"}</p></div>
              <div className="rounded-2xl bg-white/80 px-4 py-3 shadow-[var(--shadow-border)]"><p className="text-[13px] text-zinc-500">Idle cost today</p><p className="num text-[26px] font-semibold text-[#c2410c]">{inr(idleCost)}</p></div>
            </div>
          ) : machine ? (
            <MachineCard m={machine} onScan={openScan} />
          ) : (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[13px] font-medium text-zinc-500">Flagged in {zoneName}</p>
                <button onClick={openScan} className="press inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[13px] font-medium shadow-[var(--shadow-border)]"><QrCode className="size-4" />Scan tag</button>
              </div>
              <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
                {flagged.length === 0 && <span className="text-[13px] text-zinc-500">Nothing flagged in your zone.</span>}
                {flagged.map(({ d, m }) => (
                  <button key={d.key} onClick={() => { setCtx(m.id); ask(lang === "hi" ? `${m.id} ka kya status hai?` : `What is ${m.id}'s status?`, true); }} className="press shrink-0 rounded-2xl bg-white px-3.5 py-2 text-left shadow-[var(--shadow-border)]">
                    <span className="block font-mono text-[14px] font-semibold">{m.id}</span>
                    <span className="block text-[12px] text-[#c2410c]">Idle {Math.round(m.idle_days)} d · {d.savings ? inr(d.savings.high) : ""}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Conversation */}
          <div className={cn("flex flex-col", conversing ? "mt-5 gap-3" : "mt-8 items-center text-center")}>
            {!conversing && (
              <>
                <p className="text-[15px] text-zinc-500">{lang === "hi" ? "Bolkar poochiye" : "Just ask"}</p>
                <p className="mt-1 text-[26px] leading-tight font-bold tracking-tight">{hint}</p>
              </>
            )}
            {user && (
              <div className="flex flex-col items-end">
                <p className="max-w-[88%] rounded-[22px] rounded-br-md bg-white/90 px-4 py-2.5 text-[16px] leading-snug font-medium shadow-[var(--shadow-border)]">{user.text}</p>
                {user.translation && <p className="mt-1 max-w-[88%] text-right text-[12.5px] text-zinc-500">{other === "en" ? "EN" : "HI"} · {user.translation}</p>}
              </div>
            )}
            {agent && (
              <div>
                <p className={cn("text-[21px] leading-snug font-semibold tracking-tight", agent.thinking && "text-zinc-400")}>{agent.text[lang]}</p>
                {!agent.thinking && <p className="mt-1 text-[12.5px] text-zinc-500">{other === "en" ? "EN" : "HI"} · {agent.text[other]}</p>}
              </div>
            )}
            {agent?.reply?.card && (
              <div className="rounded-[22px] bg-white p-4 shadow-[var(--shadow-border)]">
                <div>
                  <p className="text-[15px] font-semibold text-zinc-700">{agent.reply.card.title}</p>
                  {agent.reply.card.value && <p className={cn("num mt-0.5 text-[22px] leading-tight font-semibold tracking-tight", agent.reply.card.tone === "save" ? "text-green-700" : agent.reply.card.tone === "warn" ? "text-[#c2410c]" : "text-zinc-700")}>{agent.reply.card.value}</p>}
                </div>
                {agent.reply.card.meta && <p className="mt-1 text-[13px] leading-snug text-zinc-500">{agent.reply.card.meta}</p>}
                {agent.reply.card.actionable && pending && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button onClick={() => { setPending(null); setAgent({ text: { hi: "Theek hai, abhi nahi.", en: "OK, not now." } }); }} className="press h-12 rounded-2xl bg-white text-[15px] font-medium shadow-[0_0_0_1px_oklch(0_0_0/0.15)]">Not now</button>
                    <button onClick={() => { setUser((u) => (u ? { ...u, tapped: true } : u)); act(pending); }} className="press h-12 rounded-2xl bg-ink text-[15px] font-semibold text-white">Confirm</button>
                  </div>
                )}
              </div>
            )}
            {agent?.reply?.list && (
              <div className="overflow-hidden rounded-[22px] bg-white shadow-[var(--shadow-border)]">
                {agent.reply.list.map((it) => (
                  <button key={it.target} onClick={() => { setCtx(snap?.machines.some((m) => m.id === it.target) ? it.target : ctx); ask(lang === "hi" ? `${it.target} ka kya status hai?` : `What is ${it.target}'s status?`, true); }} className="flex w-full items-center justify-between gap-2 border-b border-black/5 px-4 py-3 text-left text-[15px] last:border-0">
                    <span className="font-medium">{it.label}</span>
                    <span className={cn("num font-semibold", it.tone === "red" ? "text-red-600" : "text-[#c2410c]")}>{it.value}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Orb + live transcript */}
          <div className={cn("flex flex-col items-center", conversing ? "mt-5" : "mt-8")}>
            <div className={cn("orb", conversing ? "w-[110px]" : "w-[min(62vw,250px)]")} data-state={orbState} aria-hidden />
            <div className="mt-5 min-h-[64px] w-full text-center">
              {voice.interim ? (
                <>
                  <p className="text-[24px] leading-snug font-semibold tracking-tight text-zinc-500">{voice.interim}</p>
                  {liveTr && <p className="mt-1 text-[13px] text-zinc-500">{other === "en" ? "EN" : "HI"} · {liveTr}</p>}
                </>
              ) : (
                !conversing && <p className="text-[22px] font-semibold tracking-tight text-zinc-400">{voice.state === "speaking" ? "" : lang === "hi" ? "Main sun raha hoon…" : "I'm listening…"}</p>
              )}
            </div>
          </div>

          {/* Mic + cancel */}
          <div className="relative mt-auto flex flex-col items-center pt-4">
            <div className="relative flex w-full items-center justify-center">
              <button
                onClick={() => (voice.isActive() ? voice.stop() : voice.start())}
                className="press grid size-[76px] place-items-center rounded-full bg-ink text-white shadow-[0_12px_30px_-10px_oklch(0_0_0/0.5)]"
                aria-label={voice.isActive() ? "Pause listening" : "Start listening"}
              >
                {voice.state === "listening" || voice.state === "hearing" || voice.state === "starting" ? (
                  <span className="bars flex items-center gap-[3px]" data-live={voice.state === "hearing"}>{Array.from({ length: 7 }).map((_, i) => <span key={i} />)}</span>
                ) : voice.state === "offline" || !online ? <WifiOff className="size-7" /> : voice.state === "denied" ? <MicOff className="size-7" /> : <Mic className="size-7" />}
              </button>
              {pending && (
                <button onClick={() => { setPending(null); setAgent({ text: { hi: "Theek hai, abhi nahi.", en: "OK, not now." } }); }} className="press absolute right-2 grid size-14 place-items-center rounded-full bg-white shadow-[var(--shadow-border)]" aria-label="Cancel"><X className="size-6" /></button>
              )}
            </div>
            <p className="mt-3 text-center text-[14px] text-zinc-600">{caption}</p>
          </div>

          {last && (
            <div className="mt-5 rounded-[24px] bg-white p-4 shadow-[var(--shadow-border)]">
              <p className="flex items-center gap-2 text-[16px] font-semibold"><span className={cn("size-2.5 rounded-full", last.ok ? "bg-brand" : "bg-red-500")} />{last.title}</p>
              <p className="mt-1 text-[15px] leading-snug text-zinc-800">“{last.quote}”</p>
              <p className="mt-2 text-[12.5px] text-zinc-500">{fmtDateTime(last.at)}</p>
              <p className="mt-1 flex items-center gap-1 text-[13px] font-medium text-green-700">{last.note}<Check className="size-3.5" /></p>
            </div>
          )}
        </div>
      )}
    </Frame>
  );
}

function Frame({ children, tab, setTab, settings, online, zoneName }: { children: React.ReactNode; tab: "home" | "settings"; setTab: (t: "home" | "settings") => void; settings: Settings; online: boolean; zoneName?: string }) {
  return (
    <div className="flex min-h-dvh flex-col bg-[linear-gradient(180deg,#f7f3ea_0%,#f8f0d8_55%,#f7e6ad_100%)] text-ink" style={{ paddingBottom: "var(--sab, 0px)" }}>
      <nav className="sticky top-0 z-20 grid grid-cols-2 bg-[#f7f3ea]/95 backdrop-blur" style={{ paddingTop: "var(--sat, 0px)" }}>
        {(["home", "settings"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cn("py-3.5 text-[15px] font-medium", tab === t ? "border-b-[3px] border-ink text-ink" : "border-b border-black/10 text-zinc-500")}>{t === "home" ? "Home" : "Settings"}</button>
        ))}
      </nav>
      <header className="flex items-center gap-3 px-5 pt-5 pb-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={platform.native ? "./icon-192.png" : "/icons/icon-192.png"} alt="" width={48} height={48} className="size-12 rounded-[14px] shadow-[var(--shadow-border)]" />
        <span className="text-[24px] font-semibold tracking-tight">Trana</span>
        <span className="ml-auto flex items-center gap-2">
          <span className="rounded-full bg-ink px-3 py-1.5 text-[12.5px] font-semibold text-white">{settings.role === "pm" ? (<span className="inline-flex items-center gap-1"><Building2 className="size-3.5" />PM</span>) : `Foreman · ${zoneName ?? "Zone"}`}</span>
          <span className={cn("rounded-full px-3 py-1.5 text-[12.5px] font-semibold", online ? "bg-brand text-ink" : "bg-zinc-300 text-zinc-700")}>{online ? "Online" : "Offline"}</span>
        </span>
      </header>
      {children}
    </div>
  );
}

function SettingsPane({ snap, settings, update, install, onTestAlert }: { snap: Snapshot | null; settings: Settings; update: (p: Partial<Settings>) => void; install: { prompt: () => Promise<void> } | null; onTestAlert: () => void }) {
  const [pin, setPinState] = useState("");
  const row = "rounded-[22px] bg-white p-4 shadow-[var(--shadow-border)]";
  const pill = (on: boolean) => cn("press rounded-full px-4 py-2 text-[14px] font-medium", on ? "bg-brand text-ink" : "bg-zinc-100");
  return (
    <div className="space-y-3 px-5 pb-10">
      <div className={row}>
        <p className="text-[13px] font-medium text-zinc-500">Role</p>
        <div className="mt-2 flex gap-2">
          <button className={pill(settings.role === "foreman")} onClick={() => update({ role: "foreman" })}>Foreman</button>
          <button className={pill(settings.role === "pm")} onClick={() => update({ role: "pm" })}>Project manager</button>
        </div>
        {settings.role === "foreman" && (
          <>
            <p className="mt-4 text-[13px] font-medium text-zinc-500">Zone</p>
            <div className="mt-2 flex flex-wrap gap-2">{(snap?.zones ?? []).map((z) => <button key={z.id} className={pill(settings.zone === z.id)} onClick={() => update({ zone: z.id })}>{z.name.split(" · ")[0]}</button>)}</div>
          </>
        )}
        <p className="mt-4 text-[13px] font-medium text-zinc-500">Language you speak</p>
        <div className="mt-2 flex gap-2">
          <button className={pill(settings.lang === "hi")} onClick={() => update({ lang: "hi" })}>हिंदी</button>
          <button className={pill(settings.lang === "en")} onClick={() => update({ lang: "en" })}>English</button>
        </div>
      </div>
      <div className={row}>
        <p className="text-[13px] font-medium text-zinc-500">Site PIN</p>
        <div className="mt-2 flex gap-2">
          <input value={pin} onChange={(e) => setPinState(e.target.value)} type="password" inputMode="numeric" placeholder={getPin() ? "PIN saved" : "PIN"} className="h-11 min-w-0 flex-1 rounded-xl bg-zinc-100 px-3 text-[15px] outline-none" />
          <button className="press rounded-xl bg-ink px-4 text-[14px] font-semibold text-white" onClick={() => { setPin(pin); setPinState(""); }}>Save</button>
        </div>
        <p className="mt-2 text-[12.5px] text-zinc-500">Needed to confirm off-hires, moves and disputes.</p>
      </div>
      <div className={row}>
        <p className="flex items-center gap-2 text-[15px] font-semibold"><BellRing className="size-4" />Alerts</p>
        <p className="mt-1 text-[13px] text-zinc-600">Get a notification when a machine in your zone should be off-hired. Tapping it opens the voice screen for that machine.</p>
        <button onClick={onTestAlert} className="press mt-3 h-11 w-full rounded-xl bg-ink text-[14px] font-semibold text-white">{settings.notify ? "Send a test alert" : "Turn on alerts"}</button>
      </div>
      {platform.native && <ServerRow />}
      {!platform.native && <div className={row}>
        <p className="flex items-center gap-2 text-[15px] font-semibold"><Download className="size-4" />Install</p>
        <p className="mt-1 text-[13px] text-zinc-600">In Chrome, open the ⋮ menu and choose “Add to Home screen”. No app store needed.</p>
        {install && <button onClick={() => install.prompt()} className="press mt-3 h-11 w-full rounded-xl bg-brand text-[14px] font-semibold text-ink">Install Trana</button>}
      </div>}
      <div className={row}>
        <p className="text-[15px] font-semibold">Poor signal?</p>
        <p className="mt-1 text-[13px] text-zinc-600">Speech recognition needs internet. Without signal, use the tap cards on Home. The tags keep logging over LoRa either way.</p>
      </div>
    </div>
  );
}

function ServerRow() {
  const [url, setUrl] = useState(getServer());
  const [msg, setMsg] = useState<string | null>(null);
  const test = async () => {
    setServer(url);
    try { const r = await api("/api/state"); setMsg(r.ok ? "Connected." : `Server answered ${r.status}.`); }
    catch { setMsg("Cannot reach this address."); }
  };
  return (
    <div className="rounded-[22px] bg-white p-4 shadow-[var(--shadow-border)]">
      <p className="text-[15px] font-semibold">Trana server</p>
      <p className="mt-1 text-[13px] text-zinc-600">The address of your Trana AI site, for example https://trana.vercel.app.</p>
      <div className="mt-2 flex gap-2">
        <input value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" autoCapitalize="off" className="h-11 min-w-0 flex-1 rounded-xl bg-zinc-100 px-3 text-[14px] outline-none" />
        <button className="press rounded-xl bg-ink px-4 text-[14px] font-semibold text-white" onClick={test}>Save</button>
      </div>
      {msg && <p className="mt-2 text-[12.5px] text-zinc-600">{msg}</p>}
    </div>
  );
}
