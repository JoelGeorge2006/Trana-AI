"use client";
/**
 * Platform layer for the foreman app — WEB implementation (Chrome, /app).
 * The Android app swaps this module for mobile/src/platform.native.ts (Vite alias).
 * Both files export the same API.
 */

import { shrink } from "./image";
import type { Ears } from "./ears";

/** The web app uses the browser's speech recognition; on-device IndicConformer is Android only. */
export const ears: Ears | null = null;

export const platform = { native: false, name: "web" as const };

// ---------------------------------------------------------------- storage + server
const TOKEN_KEY = "trana-token";
export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; } };
export const setToken = (t: string) => { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch {} };
/** The web app is served by the Trana server itself, so the server is the page origin. */
export const getServer = () => "";
export const setServer = (_url: string) => { void _url; };
export const serverEditable = false;
export const api = (path: string, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  const t = getToken();
  if (t) headers.set("authorization", `Bearer ${t}`);
  return fetch(path, { ...init, headers });
};

export function initPlatform() { /* nothing to register on web */ }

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

// ---------------------------------------------------------------- text to speech
export function speak(text: string, done: () => void, lang = "en-IN") {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) { done(); return; }
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  // Calm, soothing delivery: a little slower and a little lower than the default.
  u.rate = 0.9;
  u.pitch = 0.95;
  const base = lang.split("-")[0];
  const v = synth.getVoices().find((x) => x.lang === lang) ?? synth.getVoices().find((x) => x.lang.startsWith(base));
  if (v) u.voice = v;
  // Some browsers never fire onend (no voice installed): finish on a timer as well.
  let finished = false;
  const finish = () => { if (!finished) { finished = true; clearTimeout(timer); done(); } };
  const timer = setTimeout(finish, 2500 + text.length * 90);
  u.onend = finish;
  u.onerror = finish;
  synth.speak(u);
}

// ---------------------------------------------------------------- camera
/** Opens the phone camera (or file picker on desktop). Returns a JPEG data URL, max 1600 px. */
export function takePhoto(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.capture = "environment";
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) { resolve(null); return; }
      const r = new FileReader();
      r.onload = () => shrink(String(r.result)).then(resolve, () => resolve(null));
      r.onerror = () => resolve(null);
      r.readAsDataURL(f);
    };
    input.click();
  });
}

// ---------------------------------------------------------------- QR
/** Takes a photo and reads a QR code from it (Chrome's BarcodeDetector). Returns null if there is none. */
export async function scanQr(): Promise<string | null> {
  type Detector = { detect(src: ImageBitmapSource): Promise<{ rawValue: string }[]> };
  const BD = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
  if (!BD) return null;
  const dataUrl = await takePhoto();
  if (!dataUrl) return null;
  try {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const codes = await new BD({ formats: ["qr_code"] }).detect(img);
    return codes[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- LoRa sender (Bluetooth LE)
/** The web app has no LoRa link. Use the Android app. */
export const loraSupported = false;
export async function loraConnect(_onLine: (line: string) => void, _onDrop?: () => void): Promise<string> { void _onLine; void _onDrop; throw new Error("LoRa needs the Android app."); }
export async function loraSend(_line: string): Promise<void> { void _line; throw new Error("LoRa needs the Android app."); }
export async function loraDisconnect() {}
