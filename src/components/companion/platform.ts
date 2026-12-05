"use client";
/**
 * Platform layer for the companion app — WEB implementation (Chrome / PWA).
 * The native Android app swaps this module for mobile/src/platform.native.ts
 * (Vite alias), which uses Capacitor plugins for speech, TTS, QR and alerts.
 * Both files export the same API.
 */

export const platform = { native: false, name: "web" as const };

// ---------------------------------------------------------------- storage + server
const PIN_KEY = "trana-admin-pin";
export const getPin = () => { try { return localStorage.getItem(PIN_KEY) ?? ""; } catch { return ""; } };
export const setPin = (p: string) => { try { if (p) localStorage.setItem(PIN_KEY, p); else localStorage.removeItem(PIN_KEY); } catch {} };
export const getServer = () => "";
export const setServer = (_url: string) => { void _url; };
export const api = (path: string, init?: RequestInit) => fetch(path, init);

export function initPlatform() {
  navigator.serviceWorker?.register("/sw.js").catch(() => {});
}

// ---------------------------------------------------------------- speech recognition
export interface RecHandlers {
  onStart: () => void;
  onSpeech: () => void;
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (code: "not-allowed" | "network" | "no-speech" | "other", detail?: string) => void;
  onEnd: () => void;
}
export interface Recognizer { start(): void; stop(): void; abort(): void }

interface SRAlternative { transcript: string }
interface SRResult { isFinal: boolean; [i: number]: SRAlternative }
interface SREvent { resultIndex: number; results: { length: number; [i: number]: SRResult } }
interface SR {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  onresult: ((e: SREvent) => void) | null; onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null; onstart: (() => void) | null; onspeechstart: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type SRCtor = new () => SR;
const ctor = (): SRCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};
export const speechSupported = () => !!ctor();

export function createRecognizer(lang: string, h: RecHandlers): Recognizer | null {
  const C = ctor();
  if (!C) return null;
  const r = new C();
  r.lang = lang;
  r.continuous = true;
  r.interimResults = true;
  r.maxAlternatives = 1;
  r.onstart = h.onStart;
  r.onspeechstart = h.onSpeech;
  r.onresult = (e) => {
    let live = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      const t = res[0]?.transcript ?? "";
      if (res.isFinal) { if (t.trim()) h.onFinal(t.trim()); } else live += t;
    }
    if (live) h.onPartial(live);
  };
  r.onerror = (e) => h.onError(e.error === "not-allowed" || e.error === "service-not-allowed" ? "not-allowed" : e.error === "network" ? "network" : e.error === "no-speech" || e.error === "aborted" ? "no-speech" : "other", e.error);
  r.onend = h.onEnd;
  return { start: () => { try { r.start(); } catch {} }, stop: () => { try { r.stop(); } catch {} }, abort: () => { try { r.abort(); } catch {} } };
}

// ---------------------------------------------------------------- text to speech
export function speak(text: string, done: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) { done(); return; }
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-IN"; // Indian-English voices read Romanised Hinglish naturally
  const v = synth.getVoices().find((x) => x.lang === "en-IN") ?? synth.getVoices().find((x) => x.lang.startsWith("en"));
  if (v) u.voice = v;
  // Some browsers never fire onend (e.g. no voice installed): finish on a timer as well.
  let finished = false;
  const finish = () => { if (!finished) { finished = true; clearTimeout(timer); done(); } };
  const timer = setTimeout(finish, 2500 + text.length * 90);
  u.onend = finish;
  u.onerror = finish;
  synth.speak(u);
}

// ---------------------------------------------------------------- QR
/** Web has no native scanner: return undefined so the app shows its camera screen. */
export const scanQr: (() => Promise<string | null>) | undefined = undefined;

// ---------------------------------------------------------------- alerts
export async function enableAlerts() {
  if (!("Notification" in window)) return false;
  if (Notification.permission !== "granted") await Notification.requestPermission();
  return Notification.permission === "granted";
}
export const alertsAllowed = () => typeof Notification !== "undefined" && Notification.permission === "granted";
export async function showAlert(_id: number, title: string, body: string, url: string) {
  void _id;
  const reg = await navigator.serviceWorker?.getRegistration();
  const opts = { body, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: url, data: { url } };
  if (reg) await reg.showNotification(title, opts); else new Notification(title, opts);
}
/** On web, a tapped alert opens /app?m=…&ask=1, which the app reads from the URL. */
export function onAlertOpen(_cb: (url: string) => void) { void _cb; return () => {}; }
