/**
 * Platform layer for the companion app — NATIVE ANDROID implementation (Capacitor).
 * Same exports as src/components/companion/platform.ts (the web version).
 *  - Speech recognition: Android SpeechRecognizer with partial results
 *  - Text to speech: Android TTS engine
 *  - QR: Google ML Kit code scanner
 *  - Alerts: native local notifications
 *  - HTTP: CapacitorHttp (native), so there are no browser CORS limits
 */
import { SpeechRecognition } from "@capacitor-community/speech-recognition";
import { TextToSpeech, QueueStrategy } from "@capacitor-community/text-to-speech";
import { BarcodeScanner, BarcodeFormat } from "@capacitor-mlkit/barcode-scanning";
import { LocalNotifications } from "@capacitor/local-notifications";

export const platform = { native: true, name: "android" as const };

// ---------------------------------------------------------------- storage + server
const PIN_KEY = "trana-admin-pin";
const SERVER_KEY = "trana-server";
const DEFAULT_SERVER = (import.meta.env.VITE_TRANA_SERVER as string | undefined) ?? "http://localhost:3000";
export const getPin = () => localStorage.getItem(PIN_KEY) ?? "";
export const setPin = (p: string) => { if (p) localStorage.setItem(PIN_KEY, p); else localStorage.removeItem(PIN_KEY); };
export const getServer = () => localStorage.getItem(SERVER_KEY) || DEFAULT_SERVER;
export const setServer = (url: string) => { localStorage.setItem(SERVER_KEY, url.trim().replace(/\/+$/, "")); };
export const api = (path: string, init?: RequestInit) => fetch(getServer() + path, init);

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

// ---------------------------------------------------------------- text to speech
export function speak(text: string, done: () => void) {
  TextToSpeech.speak({ text, lang: "en-IN", rate: 1.0, pitch: 1.0, volume: 1.0, category: "ambient", queueStrategy: QueueStrategy.Flush })
    .then(done)
    .catch(done);
}

// ---------------------------------------------------------------- QR (Google ML Kit code scanner)
export const scanQr = async (): Promise<string | null> => {
  try {
    const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
    if (!available) { await BarcodeScanner.installGoogleBarcodeScannerModule(); }
    const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] });
    return barcodes[0]?.rawValue ?? null;
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------- alerts (native notifications)
let alertsOk = false;
export async function enableAlerts() {
  const p = await LocalNotifications.requestPermissions();
  alertsOk = p.display === "granted";
  return alertsOk;
}
export const alertsAllowed = () => alertsOk;
LocalNotifications.checkPermissions().then((p) => { alertsOk = p.display === "granted"; }).catch(() => {});

export async function showAlert(id: number, title: string, body: string, url: string) {
  await LocalNotifications.schedule({ notifications: [{ id: id % 2147483647, title, body, extra: { url } }] });
}
export function onAlertOpen(cb: (url: string) => void) {
  const h = LocalNotifications.addListener("localNotificationActionPerformed", (a) => {
    const url = a.notification.extra?.url;
    if (typeof url === "string") cb(url);
  });
  return () => { h.then((x) => x.remove()); };
}
