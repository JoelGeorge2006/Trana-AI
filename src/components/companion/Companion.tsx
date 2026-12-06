"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Mic, X, QrCode, Camera, Building2, Check, BellRing, Download, WifiOff, MicOff, Forklift, Zap, FileText, Sparkles } from "lucide-react";
import type { Pending, Reply } from "@/lib/companion";
import type { Snapshot, MachineView } from "@/lib/engine";
import type { Issue, Recommendation } from "@/lib/types";
import { foremanForZone, SITE_MANAGER_NAME } from "@/lib/foremen";
import { cn } from "@/lib/utils";
import { inr, fmtDateTime } from "@/lib/util";
import { api, getPin, setPin, getServer, setServer, initPlatform, platform, scanQr, enableAlerts, alertsAllowed, showAlert, onAlertOpen } from "@/components/companion/platform";
import { useVoice, type SpeechLang } from "./useVoice";
import { fileToDataUrl } from "@/components/trana/imaging";
import { QrScanner } from "./QrScanner";

type Role = "foreman" | "pm";
type Lang = SpeechLang;
interface Settings { role: Role; zone: string; lang: Lang; setup: boolean; notify: boolean }
interface Turn { text: string; translation?: string; tapped?: boolean }
interface AgentTurn { reply?: Reply; rec?: Recommendation; text: { hi: string; en: string }; thinking?: boolean }
interface LastAction { title: string; quote: string; at: string; ok: boolean; note: string }

const SKEY = "trana-companion-v2";
const DEFAULTS: Settings = { role: "foreman", zone: "zone-b", lang: "hi", setup: true, notify: false };
const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const TYPE: Record<string, string> = { scissor_lift: "scissor lift", boom_lift: "boom lift", dg_set: "DG set", compressor: "compressor", lighting_tower: "lighting tower" };
const WAKE_RE = /(?:^|\s)(?:hey\s+trana|trana(?:\s*ai)?|rana\s*ai|हे\s*त्राना|त्राना(?:\s*ए\s*आई)?)\b[,.:!\s]*/i;
const LANGS: { code: Lang; label: string }[] = [
  { code: "hi", label: "हिंदी" },
  { code: "en", label: "English" },
  { code: "bn", label: "বাংলা" },
  { code: "mr", label: "मराठी" },
  { code: "ta", label: "தமிழ்" },
  { code: "te", label: "తెలుగు" },
];

function MachineCard({ m, onScan }: { m: MachineView; onScan: () => void }) {
  const line =
    m.status === "working" ? { t: "Working · foreman voice log", c: "text-green-700" }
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
  const [awake, setAwake] = useState(false);
  const [ctx, setCtx] = useState<string | null>(null);
  const [user, setUser] = useState<Turn | null>(null);
  const [agent, setAgent] = useState<AgentTurn | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [liveTr, setLiveTr] = useState("");
  const [last, setLast] = useState<LastAction | null>(null);
  const [scan, setScan] = useState(false);
  const [awaitingPhoto, setAwaitingPhoto] = useState(false);
  const [scannedQrFor, setScannedQrFor] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [install, setInstall] = useState<{ prompt: () => Promise<void> } | null>(null);

  // Quick foreman form inputs (merged with voice into the common server)
  const [formOpen, setFormOpen] = useState(false);
  const [formMachine, setFormMachine] = useState("SL-07");
  const [formKind, setFormKind] = useState<Issue["kind"]>("not_working");
  const [formStopped, setFormStopped] = useState(true);
  const [formSpec, setFormSpec] = useState("");
  const [formNote, setFormNote] = useState("");
  const [manualText, setManualText] = useState("");

  const askedFromUrl = useRef(false);
  const notified = useRef<Set<string>>(new Set());
  const askRef = useRef<(text: string, tapped?: boolean) => void>(() => {});
  const settingsLang = useRef<Lang>("hi");
  const awakeRef = useRef(false);
  useEffect(() => { awakeRef.current = awake; }, [awake]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setSettings(load(SKEY, DEFAULTS));
    setLast(load<LastAction | null>("trana-last-action", null));
    setOnline(navigator.onLine);
    const cached = load<Snapshot | null>("trana-last-snap", null);
    if (cached) setSnap(cached);
    const m = new URLSearchParams(location.search).get("m");
    if (m) { setCtx(m.toUpperCase()); setAwake(true); }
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
  const triggerCameraFor = useCallback((id: string, scannedQr = false) => {
    setAwake(true);
    setCtx(id);
    setFormMachine(id);
    if (scannedQr) setScannedQrFor(id);
    setAwaitingPhoto(true);
    // Open native/browser rear camera chooser cleanly on user gesture; card button remains visible as backup.
    setTimeout(() => { photoInputRef.current?.click(); }, 150);
  }, []);

  const openScan = useCallback(async () => {
    if (!scanQr) { setScan(true); return; }
    const raw = await scanQr();
    if (!raw) return;
    let id: string | null = null;
    try { id = new URL(raw).searchParams.get("m"); } catch { id = raw.trim(); }
    id = id?.toUpperCase() ?? null;
    if (id && fleet.includes(id)) triggerCameraFor(id, true);
  }, [fleet, triggerCameraFor]);
  const machine = ctx ? snap?.machines.find((m) => m.id === ctx) : undefined;
  const flagged = useMemo(() => {
    if (!snap) return [];
    return snap.decisions
      .filter((d) => d.status === "open" && (d.type === "offhire" || d.type === "move") && !d.needs_review && d.machine_id)
      .map((d) => ({ d, m: snap.machines.find((x) => x.id === d.machine_id)! }))
      .filter(({ m }) => settings.role === "pm" || m.zone_id === settings.zone)
      .sort((a, b) => (b.d.savings?.high ?? 0) - (a.d.savings?.high ?? 0));
  }, [snap, settings.role, settings.zone]);

  const lang = settings.lang;
  const isHindi = lang === "hi";
  const other: "en" | "hi" = isHindi ? "en" : "hi";
  const translate = useCallback(async (text: string): Promise<string | undefined> => {
    try {
      const r = await api("/api/companion/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, to: other }) });
      const j = await r.json();
      return r.ok ? j.translation : undefined;
    } catch { return undefined; }
  }, [other]);

  const speakRef = useRef<(t: string) => void>(() => {});
  const say = useCallback((t: { hi: string; en: string }) => speakRef.current(isHindi ? t.hi : t.en), [isHindi]);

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
          note: `Approved by ${settings.role === "pm" ? SITE_MANAGER_NAME : foremanForZone(settings.zone).name} ${user?.tapped ? "with a tap" : "by voice"}`,
        };
        setLast(la); save("trana-last-action", la);
        refresh();
      }
    } catch {
      const t = { hi: "Network error. Dobara koshish kijiye.", en: "Network error. Please try again." };
      setAgent({ text: t }); say(t);
    }
  }, [say, settings.role, settings.zone, user, refresh]);

  const submitForemanToServer = useCallback(async (payload: {
    text?: string;
    tapped?: boolean;
    form?: { machine_id?: string; kind?: Issue["kind"]; spec_change?: string; stopped_working?: boolean; note?: string };
  }) => {
    const labelText = payload.text || [payload.form?.machine_id, payload.form?.spec_change, payload.form?.note].filter(Boolean).join(" · ") || "Form report";
    setUser({ text: labelText, tapped: payload.tapped });
    setLiveTr("");
    setAgent({ text: { hi: "Data points nikal kar clauses se compare kar raha hoon…", en: "Extracting data points and comparing with signed clauses…" }, thinking: true });
    try {
      const r = await api("/api/foreman/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: payload.text,
          lang: settings.lang,
          zone_id: settings.zone,
          foreman_id: foremanForZone(settings.zone).id,
          foreman_name: foremanForZone(settings.zone).name,
          form: payload.form,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      const rec = j.recommendation as Recommendation | undefined;
      if (rec?.machine_id) setCtx(rec.machine_id);
      if (j.voice_log?.translation_en && j.voice_log.translation_en !== labelText) {
        setUser((u) => (u ? { ...u, translation: j.voice_log.translation_en } : u));
      }
      const replyT = { hi: j.reply_hi ?? rec?.recommendation ?? "Saved.", en: j.reply_en ?? rec?.recommendation ?? "Saved." };
      setAgent({ rec, text: replyT });
      setAwaitingPhoto(!!j.ask_photo);
      say(replyT);
      if (rec) {
        const la: LastAction = {
          title: `Synced ${rec.machine_id ?? "Site"} · ${rec.action.replace("_", " ")}`,
          quote: labelText,
          at: rec.created_at,
          ok: true,
          note: `Compared ${rec.extracted_points.length} data points with ${rec.compared_clauses.length} clauses`,
        };
        setLast(la); save("trana-last-action", la);
      }
      refresh();
    } catch {
      const t = { hi: "Server se jawab nahi aaya. Network check kijiye.", en: "Could not reach Trana server. Check Server URL in Settings." };
      setAgent({ text: t });
    }
  }, [settings.lang, settings.zone, say, refresh]);

  const handlePhotoPicked = useCallback(async (file: File) => {
    const targetId = scannedQrFor ?? ctx ?? formMachine ?? fleet[0] ?? "SL-07";
    const hadQr = scannedQrFor === targetId || awaitingPhoto;
    setUser({ text: hadQr ? `QR scanned (${targetId}) + hour-meter photo` : `Hour-meter photo (${targetId})`, tapped: true });
    setAgent({ text: { hi: "Photo aur data bhej raha hoon…", en: "Uploading hour-meter photo…" }, thinking: true });
    try {
      const dataUrl = await fileToDataUrl(file);
      const r = await api("/api/foreman/photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          machine_id: targetId,
          data_url: dataUrl,
          scanned_qr: hadQr,
          zone_id: settings.zone,
          foreman_id: foremanForZone(settings.zone).id,
          foreman_name: foremanForZone(settings.zone).name,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      const doneT = {
        hi: j.reply_hi ?? "Photo aur QR mil gaye. Data project manager ko bhej diya.",
        en: j.reply_en ?? "Photo and QR received. Data sent to the project manager.",
      };
      setAgent({ text: doneT });
      setAwaitingPhoto(false);
      setScannedQrFor(null);
      say(doneT);
      const la: LastAction = {
        title: `Sent Photo & QR · ${targetId}`,
        quote: hadQr ? `QR (${targetId}) + hour-meter photo` : `Hour-meter photo (${targetId})`,
        at: new Date().toISOString(),
        ok: true,
        note: "Sent to project manager dashboard",
      };
      setLast(la);
      save("trana-last-action", la);
      refresh();
    } catch {
      const errT = { hi: "Photo upload nahi ho paayi. Dobara koshish karein.", en: "Photo upload failed. Please try again." };
      setAgent({ text: errT });
      say(errT);
    }
  }, [scannedQrFor, ctx, formMachine, fleet, awaitingPhoto, settings.zone, say, refresh]);

  const ask = useCallback(async (text: string, tapped = false) => {
    // Check wake word ("Hey Trana" / "Trana AI") when in standby.
    if (!tapped && !awakeRef.current) {
      if (!WAKE_RE.test(text)) return;
      const rest = text.replace(WAKE_RE, "").trim();
      setAwake(true);
      if (!rest) {
        const wakeReply = { hi: "Haan ji, boliye. Aaj site par kya update hai?", en: "Yes, go ahead. What's today's update on site?" };
        setUser({ text: "Hey Trana", tapped: false });
        setAgent({ text: wakeReply });
        say(wakeReply);
        return;
      }
      text = rest;
    }

    // If Trana just asked "Koi photo bhejni hai?", allow voice "haan / yes / qr / photo" to launch QR scanner.
    if (!tapped && awaitingPhoto && /^(haan|han|hn|yes|ok|photo|qr|scan)/i.test(text.trim())) {
      await openScan();
      return;
    }
    if (!tapped && awaitingPhoto && /^(nahi|no|bas|theek hai|done)/i.test(text.trim())) {
      setAwaitingPhoto(false);
      const okT = { hi: "Theek hai, data project manager ko bhej diya hai.", en: "Got it, update sent to the project manager." };
      setAgent({ text: okT }); say(okT);
      return;
    }

    // Confirmation shortcuts for pending off-hire/move cards.
    if (!tapped && pending && /^(haan|han|yes|ok|kar do|confirm)/i.test(text.trim())) {
      await act(pending);
      return;
    }
    if (!tapped && pending && /^(nahi|no|cancel|mat|ruko)/i.test(text.trim())) {
      setPending(null);
      const t = { hi: "Theek hai, abhi nahi.", en: "OK, not now." };
      setAgent({ text: t }); say(t);
      return;
    }

    // If tapped status card, use quick status reply; otherwise ingest voice into Gemini clause-comparison pipeline.
    if (tapped) {
      setUser({ text, tapped });
      setAgent({ text: { hi: "Soch raha hoon…", en: "Thinking…" }, thinking: true });
      try {
        const r = await api("/api/companion/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, lang: isHindi ? "hi" : "en", role: settings.role, zone: settings.zone, machine_id: ctx, pending }) });
        const reply = (await r.json()) as Reply;
        setAgent({ reply, text: { hi: reply.hi, en: reply.en } });
        if (reply.machine_id) setCtx(reply.machine_id);
        setPending(reply.intent === "cancel" ? null : reply.pending ?? null);
        say({ hi: reply.hi, en: reply.en });
      } catch {
        setAgent({ text: { hi: "Server se jawab nahi aaya.", en: "No answer from server." } });
      }
      return;
    }

    await submitForemanToServer({ text });
  }, [pending, awaitingPhoto, openScan, act, isHindi, settings.role, settings.zone, ctx, say, submitForemanToServer]);

  const voice = useVoice(lang, (t) => ask(t));
  useEffect(() => { askRef.current = ask; settingsLang.current = lang; }, [ask, lang]);
  useEffect(() => onAlertOpen((url) => {
    const m = new URL(url, "https://trana.local").searchParams.get("m");
    if (m) { setAwake(true); setTab("home"); setCtx(m.toUpperCase()); askRef.current(settingsLang.current === "hi" ? `${m.toUpperCase()} ka kya status hai?` : `What is ${m.toUpperCase()}'s status?`, true); }
  }), []);
  useEffect(() => { speakRef.current = voice.speak; }, [voice.speak]);

  // Start listening immediately on open so saying "TRANA AI" wakes the app.
  const startedOnce = useRef(false);
  useEffect(() => {
    if (!startedOnce.current) { startedOnce.current = true; voice.start(); }
  }, [voice]);

  // Detect "TRANA AI" even in interim partial speech for instant responsiveness.
  useEffect(() => {
    if (!awakeRef.current && voice.interim && WAKE_RE.test(voice.interim)) {
      setAwake(true);
    }
    if (!voice.interim || voice.interim.length < 4) return;
    const t = setTimeout(() => { translate(voice.interim).then((tr) => tr && setLiveTr(tr)); }, 650);
    return () => clearTimeout(t);
  }, [voice.interim, translate]);

  useEffect(() => {
    if (!snap || askedFromUrl.current) return;
    const p = new URLSearchParams(location.search);
    const m = p.get("m");
    if (p.get("ask") === "1" && m && fleet.includes(m.toUpperCase())) {
      askedFromUrl.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAwake(true);
      ask(isHindi ? `${m.toUpperCase()} ka kya status hai?` : `What is ${m.toUpperCase()}'s status?`, true);
    }
  }, [snap, fleet, ask, isHindi]);

  const notify = useCallback(async (force = false) => {
    if (!alertsAllowed()) return;
    for (const { d, m } of flagged) {
      if (!force && (notified.current.has(d.key) || document.visibilityState === "visible")) continue;
      const days = Math.round(m.idle_days);
      const title = d.type === "offhire" ? `${m.id} has been idle ${days} days. Off-hire?` : `${m.id} idle ${days} days. Move it?`;
      const body = `${isHindi ? "Bachat" : "Saves"} ${d.savings ? inr(d.savings.high) : ""}. Tap to answer by voice.`;
      await showAlert(Math.abs([...d.key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)), title, body, `/app?m=${m.id}&ask=1`);
      notified.current.add(d.key);
      save("trana-notified", { keys: [...notified.current] });
      if (force) break;
    }
  }, [flagged, isHindi]);
  useEffect(() => { if (settings.notify) notify(); }, [flagged, settings.notify, notify]);

  const zoneName = snap?.zones.find((z) => z.id === settings.zone)?.name.split(" · ")[0] ?? "Zone";
  const orbState = agent?.thinking ? "thinking" : voice.state;
  const conversing = !!(user || agent);
  const caption =
    voice.state === "unsupported" ? "Voice is not supported in this browser. Use the form or text box below."
    : voice.state === "denied" ? "Microphone is blocked. Allow microphone permission in Android settings."
    : voice.state === "offline" || !online ? "No internet: voice is off. Form & tap cards still work."
    : voice.state === "off" ? "Tap mic to start listening"
    : voice.state === "speaking" ? (isHindi ? "Bol raha hoon…" : "Speaking…")
    : !awake ? (isHindi ? "Shuru karne ke liye “Trana AI” boliye…" : "Say “Trana AI” to activate…")
    : pending ? (isHindi ? "Sun raha hoon · boliye “Haan, kar do”" : "Listening · say “Yes, do it”")
    : isHindi ? "Trana AI active · kisi bhi bhasha mein boliye" : "Trana AI active · speak in any language";
  const idleCost = snap ? snap.machines.filter((m) => m.status === "idle" || m.status === "red").reduce((s, m) => s + m.day_rate, 0) : 0;

  return (
    <Frame tab={tab} setTab={setTab} settings={settings} online={online} zoneName={zoneName}>
      {scan && <QrScanner fleet={fleet} onFound={(id) => { setScan(false); triggerCameraFor(id, true); }} onClose={() => setScan(false)} />}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handlePhotoPicked(f);
          e.target.value = "";
        }}
      />

      {tab === "settings" ? (
        <SettingsPane snap={snap} settings={settings} update={update} install={install} onTestAlert={async () => {
          const ok = await enableAlerts();
          update({ notify: ok });
          if (ok) setTimeout(() => notify(true), 50);
        }} />
      ) : (
        <div className="flex flex-1 flex-col px-5 pb-6">
          {/* Wake banner */}
          <div className={cn("mb-3 flex items-center justify-between rounded-2xl px-3.5 py-2 text-[12.5px] font-medium", awake ? "bg-green-100 text-green-900" : "bg-white/80 text-zinc-700 shadow-[var(--shadow-border)]")}>
            <span className="flex items-center gap-2">
              <Sparkles className="size-4 text-[#b45309]" />
              {awake ? "Trana AI awake · syncing to server & Gemini" : "Standby · say “Trana AI” or tap mic"}
            </span>
            <button onClick={() => { setAwake(true); if (!voice.isActive()) voice.start(); }} className="rounded-full bg-ink px-2.5 py-1 text-[11px] font-semibold text-white">
              {awake ? "Active" : "Wake"}
            </button>
          </div>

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
                <div className="flex gap-1.5">
                  <button onClick={() => setFormOpen(!formOpen)} className="press inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[12.5px] font-medium shadow-[var(--shadow-border)]"><FileText className="size-3.5" />Form</button>
                  <button onClick={openScan} className="press inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[12.5px] font-medium shadow-[var(--shadow-border)]"><QrCode className="size-4" />Scan</button>
                </div>
              </div>
              <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
                {flagged.length === 0 && <span className="text-[13px] text-zinc-500">Nothing flagged in your zone.</span>}
                {flagged.map(({ d, m }) => (
                  <button key={d.key} onClick={() => { setAwake(true); setCtx(m.id); ask(isHindi ? `${m.id} ka kya status hai?` : `What is ${m.id}'s status?`, true); }} className="press shrink-0 rounded-2xl bg-white px-3.5 py-2 text-left shadow-[var(--shadow-border)]">
                    <span className="block font-mono text-[14px] font-semibold">{m.id}</span>
                    <span className="block text-[12px] text-[#c2410c]">Idle {Math.round(m.idle_days)} d · {d.savings ? inr(d.savings.high) : ""}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Optional structured form input merged with voice */}
          {formOpen && (
            <form
              className="mt-3 space-y-2 rounded-[22px] bg-white p-4 shadow-[var(--shadow-border)]"
              onSubmit={async (e) => {
                e.preventDefault();
                setAwake(true);
                await submitForemanToServer({
                  text: formNote || undefined,
                  tapped: true,
                  form: { machine_id: formMachine, kind: formKind, stopped_working: formStopped, spec_change: formSpec || undefined, note: formNote || undefined },
                });
                setFormOpen(false);
                setFormSpec("");
                setFormNote("");
              }}
            >
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-semibold">Report machine or spec change</p>
                <button type="button" onClick={() => setFormOpen(false)} className="text-xs text-zinc-500">Close</button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={formMachine} onChange={(e) => setFormMachine(e.target.value)} className="h-10 rounded-xl bg-zinc-100 px-2.5 text-[13px]">
                  {(snap?.machines ?? [{ id: "SL-07" }, { id: "DG-02" }]).map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
                </select>
                <select value={formKind} onChange={(e) => setFormKind(e.target.value as Issue["kind"])} className="h-10 rounded-xl bg-zinc-100 px-2.5 text-[13px]">
                  <option value="not_working">Stopped working</option>
                  <option value="wrong_spec">Spec changed / wrong</option>
                  <option value="damage">Damage / fault</option>
                  <option value="other">Other update</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-[12.5px] text-zinc-700">
                <input type="checkbox" checked={formStopped} onChange={(e) => setFormStopped(e.target.checked)} />
                Stopped working on this machine
              </label>
              <input value={formSpec} onChange={(e) => setFormSpec(e.target.value)} placeholder="Specification difference (if any)" className="h-10 w-full rounded-xl bg-zinc-100 px-3 text-[13px]" />
              <input value={formNote} onChange={(e) => setFormNote(e.target.value)} placeholder="Details in any language…" className="h-10 w-full rounded-xl bg-zinc-100 px-3 text-[13px]" />
              <button className="press h-10 w-full rounded-full bg-ink text-[13.5px] font-semibold text-white">Send &amp; compare with clauses</button>
            </form>
          )}

          {/* Conversation & Clause Recommendation */}
          <div className={cn("flex flex-col", conversing ? "mt-4 gap-3" : "mt-6 items-center text-center")}>
            {!conversing && (
              <>
                <p className="text-[14px] text-zinc-500">{awake ? (isHindi ? "Bolkar batayein" : "Speak your update") : "Wake phrase"}</p>
                <p className="mt-1 text-[23px] leading-tight font-bold tracking-tight">
                  {awake ? (isHindi ? "“SL-07 band ho gayi” ya spec change batayein" : "“SL-07 stopped working” or spec change") : "Say “Trana AI”"}
                </p>
              </>
            )}
            {user && (
              <div className="flex flex-col items-end">
                <p className="max-w-[88%] rounded-[22px] rounded-br-md bg-white/90 px-4 py-2.5 text-[15px] leading-snug font-medium shadow-[var(--shadow-border)]">{user.text}</p>
                {user.translation && <p className="mt-1 max-w-[88%] text-right text-[12px] text-zinc-500">{other === "en" ? "EN" : "HI"} · {user.translation}</p>}
              </div>
            )}
            {agent && (
              <div>
                <p className={cn("text-[19px] leading-snug font-semibold tracking-tight", agent.thinking && "text-zinc-400")}>{isHindi ? agent.text.hi : agent.text.en}</p>
                {!agent.thinking && <p className="mt-1 text-[12px] text-zinc-500">{other === "en" ? "EN" : "HI"} · {isHindi ? agent.text.en : agent.text.hi}</p>}
              </div>
            )}
            {awaitingPhoto && !agent?.thinking && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void openScan()} className="press inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-white">
                  <QrCode className="size-4" /> Scan machine QR
                </button>
                <button type="button" onClick={() => photoInputRef.current?.click()} className="press inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-[13px] font-semibold text-ink shadow-[var(--shadow-border)]">
                  <Camera className="size-4" /> {scannedQrFor ? `Snap meter photo (${scannedQrFor})` : "Snap hour-meter photo"}
                </button>
              </div>
            )}
            {agent?.rec && (
              <div className="rounded-[22px] bg-white p-4 shadow-[var(--shadow-border)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[#f6e7c2] px-2.5 py-0.5 text-[11px] font-semibold text-[#b45309] uppercase">{agent.rec.action.replace("_", " ")}</span>
                  <span className="text-[11px] text-zinc-400">{agent.rec.model} · conf {agent.rec.confidence}</span>
                </div>
                <p className="mt-2 text-[14px] font-semibold text-ink">{agent.rec.recommendation}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {agent.rec.extracted_points.map((pt, i) => (
                    <span key={i} className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-700">{pt.key}: {pt.value}</span>
                  ))}
                </div>
                {agent.rec.compared_clauses.length > 0 && (
                  <p className="mt-2 text-[11.5px] text-zinc-500">
                    Compared: {agent.rec.compared_clauses.map((c) => `${c.doc_title} cl. ${c.clause}`).join(" · ")}
                  </p>
                )}
              </div>
            )}
            {agent?.reply?.card && (
              <div className="rounded-[22px] bg-white p-4 shadow-[var(--shadow-border)]">
                <p className="text-[15px] font-semibold text-zinc-700">{agent.reply.card.title}</p>
                {agent.reply.card.value && <p className={cn("num mt-0.5 text-[22px] leading-tight font-semibold tracking-tight", agent.reply.card.tone === "save" ? "text-green-700" : agent.reply.card.tone === "warn" ? "text-[#c2410c]" : "text-zinc-700")}>{agent.reply.card.value}</p>}
                {agent.reply.card.meta && <p className="mt-1 text-[13px] leading-snug text-zinc-500">{agent.reply.card.meta}</p>}
                {agent.reply.card.actionable && pending && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button onClick={() => { setPending(null); setAgent({ text: { hi: "Theek hai, abhi nahi.", en: "OK, not now." } }); }} className="press h-12 rounded-2xl bg-white text-[15px] font-medium shadow-[0_0_0_1px_oklch(0_0_0/0.15)]">Not now</button>
                    <button onClick={() => { setUser((u) => (u ? { ...u, tapped: true } : u)); act(pending); }} className="press h-12 rounded-2xl bg-ink text-[15px] font-semibold text-white">Confirm</button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Orb + live transcript */}
          <div className={cn("flex flex-col items-center", conversing ? "mt-4" : "mt-6")}>
            <div className={cn("orb", conversing ? "w-[100px]" : "w-[min(54vw,220px)]")} data-state={orbState} aria-hidden />
            <div className="mt-4 min-h-[48px] w-full text-center">
              {voice.interim ? (
                <>
                  <p className="text-[20px] leading-snug font-semibold tracking-tight text-zinc-600">{voice.interim}</p>
                  {liveTr && <p className="mt-1 text-[12.5px] text-zinc-500">{other === "en" ? "EN" : "HI"} · {liveTr}</p>}
                </>
              ) : (
                !conversing && <p className="text-[18px] font-semibold tracking-tight text-zinc-400">{awake ? (isHindi ? "Main sun raha hoon…" : "I'm listening…") : "Listening for “Trana AI”…"}</p>
              )}
            </div>
          </div>

          {/* Mic + quick text fallback */}
          <div className="relative mt-auto flex flex-col items-center pt-3">
            <div className="relative flex w-full items-center justify-center">
              <button
                onClick={() => { setAwake(true); if (voice.isActive()) voice.stop(); else voice.start(); }}
                className="press grid size-[72px] place-items-center rounded-full bg-ink text-white shadow-[0_12px_30px_-10px_oklch(0_0_0/0.5)]"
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
            <p className="mt-2.5 text-center text-[13px] text-zinc-600">{caption}</p>
            <form className="mt-3 flex w-full gap-2" onSubmit={(e) => { e.preventDefault(); const txt = manualText.trim(); if (!txt) return; setManualText(""); if (!WAKE_RE.test(txt)) { awakeRef.current = true; setAwake(true); } void ask(txt); }}>
              <input value={manualText} onChange={(e) => setManualText(e.target.value)} placeholder="Type update in any language…" className="h-10 min-w-0 flex-1 rounded-full bg-white/90 px-4 text-[13px] shadow-[var(--shadow-border)] outline-none" />
              <button className="press h-10 rounded-full bg-brand px-4 text-[13px] font-semibold text-ink shadow-[var(--shadow-border)]">Send</button>
            </form>
          </div>

          {last && (
            <div className="mt-4 rounded-[22px] bg-white p-4 shadow-[var(--shadow-border)]">
              <p className="flex items-center gap-2 text-[15px] font-semibold"><span className={cn("size-2.5 rounded-full", last.ok ? "bg-brand" : "bg-red-500")} />{last.title}</p>
              <p className="mt-1 text-[14px] leading-snug text-zinc-800">“{last.quote}”</p>
              <p className="mt-1.5 text-[12px] text-zinc-500">{fmtDateTime(last.at)}</p>
              <p className="mt-1 flex items-center gap-1 text-[12.5px] font-medium text-green-700">{last.note}<Check className="size-3.5" /></p>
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
      <header className="flex items-center gap-3 px-5 pt-4 pb-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={platform.native ? "./icon-192.png" : "/icons/icon-192.png"} alt="" width={44} height={44} className="size-11 rounded-[14px] shadow-[var(--shadow-border)]" />
        <span className="text-[22px] font-semibold tracking-tight">Trana AI</span>
        <span className="ml-auto flex items-center gap-2">
          <span className="rounded-full bg-ink px-3 py-1 text-[12px] font-semibold text-white">{settings.role === "pm" ? (<span className="inline-flex items-center gap-1"><Building2 className="size-3.5" />PM</span>) : `Foreman · ${zoneName ?? "Zone"}`}</span>
          <span className={cn("rounded-full px-3 py-1 text-[12px] font-semibold", online ? "bg-brand text-ink" : "bg-zinc-300 text-zinc-700")}>{online ? "Online" : "Offline"}</span>
        </span>
      </header>
      {children}
    </div>
  );
}

function SettingsPane({ snap, settings, update, install, onTestAlert }: { snap: Snapshot | null; settings: Settings; update: (p: Partial<Settings>) => void; install: { prompt: () => Promise<void> } | null; onTestAlert: () => void }) {
  const [pin, setPinState] = useState("");
  const row = "rounded-[22px] bg-white p-4 shadow-[var(--shadow-border)]";
  const pill = (on: boolean) => cn("press rounded-full px-3.5 py-2 text-[13.5px] font-medium", on ? "bg-brand text-ink" : "bg-zinc-100");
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
        <div className="mt-2 flex flex-wrap gap-2">
          {LANGS.map((l) => (
            <button key={l.code} className={pill(settings.lang === l.code)} onClick={() => update({ lang: l.code })}>{l.label}</button>
          ))}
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
        <p className="mt-1 text-[13px] text-zinc-600">In Chrome, open the ⋮ menu and choose “Add to Home screen”.</p>
        {install && <button onClick={() => install.prompt()} className="press mt-3 h-11 w-full rounded-xl bg-brand text-[14px] font-semibold text-ink">Install Trana</button>}
      </div>}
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
      <p className="mt-1 text-[13px] text-zinc-600">Address of your Trana AI server (default http://localhost:3001 via adb reverse).</p>
      <div className="mt-2 flex gap-2">
        <input value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" autoCapitalize="off" className="h-11 min-w-0 flex-1 rounded-xl bg-zinc-100 px-3 text-[14px] outline-none" />
        <button className="press rounded-xl bg-ink px-4 text-[14px] font-semibold text-white" onClick={test}>Save</button>
      </div>
      {msg && <p className="mt-2 text-[12.5px] text-zinc-600">{msg}</p>}
    </div>
  );
}
