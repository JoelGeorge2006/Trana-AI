/**
 * Platform layer for the foreman app — NATIVE ANDROID implementation (Capacitor).
 * Same exports as src/components/companion/platform.ts (the web version).
 *  - Speech recognition: Android SpeechRecognizer with partial results
 *  - Text to speech: Android TTS engine, in the language of the reply
 *  - Camera: @capacitor/camera
 *  - LoRa: Bluetooth LE serial link to the LoRa sender board (Nordic UART or HM-10)
 *  - HTTP: CapacitorHttp (native), so there are no browser CORS limits
 */
import { SpeechRecognition } from "@capacitor-community/speech-recognition";
import { TextToSpeech, QueueStrategy } from "@capacitor-community/text-to-speech";
import { Camera } from "@capacitor/camera";
import { BarcodeScanner, BarcodeFormat } from "@capacitor-mlkit/barcode-scanning";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { Ears, EarHandlers } from "@/components/companion/ears";
import { BleClient, dataViewToText } from "@capacitor-community/bluetooth-le";
import { shrink } from "@/components/companion/image";

export const platform = { native: true, name: "android" as const };

// ---------------------------------------------------------------- storage + server
const TOKEN_KEY = "trana-token";
const SERVER_KEY = "trana-server";
const DEFAULT_SERVER = (import.meta.env.VITE_TRANA_SERVER as string | undefined) ?? "http://localhost:3001";
export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? "";
export const setToken = (t: string) => { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); };
export const getServer = () => localStorage.getItem(SERVER_KEY) || DEFAULT_SERVER;
export const setServer = (url: string) => { localStorage.setItem(SERVER_KEY, url.trim().replace(/\/+$/, "")); };
export const serverEditable = true;
export const api = (path: string, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  const t = getToken();
  if (t) headers.set("authorization", `Bearer ${t}`);
  const url = getServer() + path;
  // Android's HTTP client can reuse a keep-alive connection the server already closed
  // ("unexpected end of stream"). POSTs are not retried by Android, so retry once here.
  // The server drops duplicates by client_id, so a retry never saves a report twice.
  return fetch(url, { ...init, headers }).catch(() => fetch(url, { ...init, headers }));
};

export function initPlatform() { /* nothing to register on native */ }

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
export const speechSupported = () => true;

let permissionChecked = false;

export function createRecognizer(lang: string, h: RecHandlers): Recognizer {
  let last = "";
  let done = false;
  let handles: { remove: () => Promise<void> }[] = [];
  const cleanup = () => { handles.forEach((x) => x.remove()); handles = []; };
  const finish = () => {
    if (done) return;
    done = true;
    cleanup();
    const t = last.trim();
    last = "";
    if (t) h.onFinal(t);
    h.onEnd();
  };
  return {
    start: async () => {
      try {
        if (!permissionChecked) {
          const p = await SpeechRecognition.checkPermissions();
          if (p.speechRecognition !== "granted") {
            const r = await SpeechRecognition.requestPermissions();
            if (r.speechRecognition !== "granted") { h.onError("not-allowed"); done = true; h.onEnd(); return; }
          }
          permissionChecked = true;
        }
        handles.push(await SpeechRecognition.addListener("partialResults", (d) => {
          const t = d.matches?.[0] ?? "";
          if (t) { last = t; h.onPartial(t); }
        }));
        handles.push(await SpeechRecognition.addListener("listeningState", (d) => {
          if (d.status === "started") h.onStart(); else finish();
        }));
        await SpeechRecognition.start({ language: lang, maxResults: 1, partialResults: true, popup: false });
      } catch (e) {
        const msg = String((e as Error)?.message ?? e);
        if (/permission/i.test(msg)) h.onError("not-allowed", msg);
        else if (/network|server/i.test(msg)) h.onError("network", msg);
        else if (!/no match|didn't understand|speech timeout|7|6/i.test(msg)) h.onError("other", msg);
        finish();
      }
    },
    stop: () => { SpeechRecognition.stop().catch(() => {}); },
    abort: () => { done = true; cleanup(); last = ""; SpeechRecognition.stop().catch(() => {}); },
  };
}

// ---------------------------------------------------------------- on-device Hindi ears (AI4Bharat IndicConformer)
interface TranaEarsPlugin {
  load(): Promise<{ loadMs: number }>;
  start(): Promise<void>;
  stop(): Promise<void>;
  mute(o: { on: boolean }): Promise<void>;
  status(): Promise<{ loaded: boolean; running: boolean; loadMs: number; error: string | null }>;
  addListener(event: "speech" | "partial" | "heard" | "level" | "error", cb: (d: { text?: string; level?: number; message?: string }) => void): Promise<PluginListenerHandle>;
}
const TranaEars = registerPlugin<TranaEarsPlugin>("TranaEars");
let earHandles: PluginListenerHandle[] = [];
export const ears: Ears = {
  supports: (lang) => lang.toLowerCase().startsWith("hi"),
  label: "On-device Hindi · AI4Bharat IndicConformer",
  load: async () => { await TranaEars.load(); },
  start: async (h: EarHandlers) => {
    await Promise.all(earHandles.map((x) => x.remove()));
    earHandles = await Promise.all([
      TranaEars.addListener("speech", () => h.onSpeech()),
      TranaEars.addListener("partial", (d) => d.text && h.onPartial(d.text)),
      TranaEars.addListener("heard", (d) => d.text && h.onHeard(d.text)),
      TranaEars.addListener("level", (d) => h.onLevel(d.level ?? 0)),
      TranaEars.addListener("error", (d) => h.onError(d.message ?? "Speech error")),
    ]);
    await TranaEars.start();
  },
  stop: async () => { await TranaEars.stop(); await Promise.all(earHandles.map((x) => x.remove())); earHandles = []; },
  mute: async (on) => { await TranaEars.mute({ on }); },
};

// ---------------------------------------------------------------- text to speech
// Calm, soothing delivery: a little slower and a little lower than the default.
const CALM = { rate: 0.88, pitch: 0.94, volume: 1.0 } as const;

/**
 * The most natural installed voice for the language: Google's network (neural) voice when online,
 * the on-device voice when offline. Voice names look like "hi-in-x-hia-network" / "hi-in-x-hia-local".
 */
let voiceList: { voiceURI: string; lang: string; localService: boolean }[] | null = null;
async function pickVoice(lang: string): Promise<number | undefined> {
  try {
    voiceList ??= (await TextToSpeech.getSupportedVoices()).voices;
    const want = lang.toLowerCase().replace("_", "-");
    const same = voiceList.map((v, i) => ({ v, i })).filter(({ v }) => v.lang.toLowerCase().replace("_", "-") === want);
    if (!same.length) return undefined;
    const online = navigator.onLine;
    const score = ({ v }: { v: { voiceURI: string; localService: boolean } }) =>
      (online && /network/i.test(v.voiceURI) ? 4 : 0) + (!online && v.localService ? 4 : 0) + (/-x-hia-|-x-iol-|-x-ena-/i.test(v.voiceURI) ? 1 : 0);
    return same.sort((a, b) => score(b) - score(a))[0].i;
  } catch {
    return undefined;
  }
}
export function speak(text: string, done: () => void, lang = "en-IN") {
  // Fallback timer: some TTS engines never resolve when a voice is missing.
  let finished = false;
  const finish = () => { if (!finished) { finished = true; clearTimeout(timer); done(); } };
  const timer = setTimeout(finish, 3000 + text.length * 110);
  pickVoice(lang).then((voice) => TextToSpeech.speak({ text, lang, voice, ...CALM, category: "ambient", queueStrategy: QueueStrategy.Flush }))
    .then(finish, () =>
      // The language has no installed voice: read it with the Indian-English voice instead.
      TextToSpeech.speak({ text, lang: "en-IN", ...CALM, category: "ambient", queueStrategy: QueueStrategy.Flush }).then(finish, finish));
}

// ---------------------------------------------------------------- QR (Google ML Kit code scanner)
export async function scanQr(): Promise<string | null> {
  try {
    const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if (!available) await BarcodeScanner.installGoogleBarcodeScannerModule();
    const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] });
    return barcodes[0]?.rawValue ?? null;
  } catch {
    return null; // cancelled, or the scanner module is still downloading
  }
}

// ---------------------------------------------------------------- camera
export async function takePhoto(): Promise<string | null> {
  try {
    const r = await Camera.takePhoto({ quality: 80, targetWidth: 1600, targetHeight: 1600, correctOrientation: true });
    const src = r.webPath ?? (r.uri ? Capacitor.convertFileSrc(r.uri) : null);
    if (!src) return null;
    const blob = await (await fetch(src)).blob();
    const dataUrl = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(blob); });
    return await shrink(dataUrl);
  } catch {
    return null; // cancelled or no permission
  }
}

// ---------------------------------------------------------------- LoRa sender over Bluetooth LE
// The LoRa sender board exposes a BLE serial port. Two common layouts are supported:
//  - Nordic UART Service (ESP32 BLE UART examples): write to RX 6e400002, notify on TX 6e400003
//  - HM-10 / CC2541 modules: one characteristic ffe1 for write and notify
const NUS = { service: "6e400001-b5a3-f393-e0a9-e50e24dcca9e", write: "6e400002-b5a3-f393-e0a9-e50e24dcca9e", notify: "6e400003-b5a3-f393-e0a9-e50e24dcca9e" };
const HM10 = { service: "0000ffe0-0000-1000-8000-00805f9b34fb", write: "0000ffe1-0000-1000-8000-00805f9b34fb", notify: "0000ffe1-0000-1000-8000-00805f9b34fb" };
export const loraSupported = true;
let link: { deviceId: string; name: string; service: string; write: string; notify: string } | null = null;

/** Pick the LoRa sender in the Bluetooth dialog and connect. Lines received from the board go to onLine. */
export async function loraConnect(onLine: (line: string) => void, onDrop?: () => void): Promise<string> {
  await BleClient.initialize();
  const dev = await BleClient.requestDevice({ optionalServices: [NUS.service, HM10.service] });
  await BleClient.connect(dev.deviceId, () => { link = null; onDrop?.(); });
  const services = await BleClient.getServices(dev.deviceId);
  const has = (u: string) => services.some((s) => s.uuid.toLowerCase() === u);
  const pick = has(NUS.service) ? NUS : has(HM10.service) ? HM10 : null;
  if (!pick) { await BleClient.disconnect(dev.deviceId); throw new Error("This device has no serial service (Nordic UART or HM-10)."); }
  link = { deviceId: dev.deviceId, name: dev.name ?? "LoRa sender", ...pick };
  let buf = "";
  await BleClient.startNotifications(dev.deviceId, pick.service, pick.notify, (v) => {
    buf += dataViewToText(v);
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) onLine(line); }
  });
  return link.name;
}

/** Send one line. BLE packets are small (20 bytes by default), so the line goes in chunks; the board joins them until "\n". */
export async function loraSend(line: string): Promise<void> {
  if (!link) throw new Error("LoRa sender is not connected.");
  const bytes = new TextEncoder().encode(line.replace(/\n/g, " ") + "\n");
  for (let i = 0; i < bytes.length; i += 20) {
    await BleClient.write(link.deviceId, link.service, link.write, new DataView(bytes.slice(i, i + 20).buffer));
  }
}

export async function loraDisconnect() {
  if (link) { const id = link.deviceId; link = null; await BleClient.disconnect(id).catch(() => {}); }
}
