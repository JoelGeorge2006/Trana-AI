"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRecognizer, platform, speak as platformSpeak, speechSupported, type Recognizer } from "@/components/companion/platform";

export type VoiceState = "off" | "starting" | "listening" | "hearing" | "speaking" | "unsupported" | "denied" | "offline";

export type SpeechLang = "hi" | "en" | "bn" | "mr" | "ta" | "te" | "kn" | "ml" | "gu";
const LANG_TAG: Record<SpeechLang, string> = {
  hi: "hi-IN",
  en: "en-IN",
  bn: "bn-IN",
  mr: "mr-IN",
  ta: "ta-IN",
  te: "te-IN",
  kn: "kn-IN",
  ml: "ml-IN",
  gu: "gu-IN",
};
export const speechLang = (lang: SpeechLang) => LANG_TAG[lang] ?? "hi-IN";

/**
 * Always-on listening: starts when the app opens (no hold-to-talk, no wake word).
 * The recogniser (browser or native Android) stops after each utterance or a
 * silence, so we restart it while active. It pauses while the app speaks, so it
 * does not hear itself.
 */
export function useVoice(lang: SpeechLang, onFinal: (text: string) => void) {
  const [state, setState] = useState<VoiceState>("off");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognizer | null>(null);
  const active = useRef(false);
  const speaking = useRef(false);
  const finalCb = useRef(onFinal);
  const restart = useRef<() => void>(() => {});
  useEffect(() => { finalCb.current = onFinal; }, [onFinal]);

  const startRec = useCallback(() => {
    if (!platform.native && typeof navigator !== "undefined" && !navigator.onLine) { setState("offline"); return; }
    rec.current?.abort();
    let ended = false;
    const r = createRecognizer(speechLang(lang), {
      onStart: () => { setState((s) => (s === "speaking" ? s : "listening")); setError(null); },
      onSpeech: () => setState("hearing"),
      onPartial: (t) => { setInterim(t); setState("hearing"); },
      onFinal: (t) => { console.info("[trana] heard:", t); setInterim(""); finalCb.current(t); },
      onError: (code, detail) => {
        console.info("[trana] speech error:", code, detail ?? "");
        if (code === "not-allowed") { active.current = false; setState("denied"); setError("Microphone permission is off."); }
        else if (code === "network") { setState("offline"); setError("Speech recognition needs internet."); }
        else if (code === "other") setError(detail ?? "Speech error");
      },
      onEnd: () => {
        if (ended) return;
        ended = true;
        if (active.current && !speaking.current) setTimeout(() => active.current && !speaking.current && restart.current(), 300);
        else if (!active.current) setState((s) => (s === "denied" || s === "unsupported" || s === "offline" ? s : "off"));
      },
    });
    if (!r) { setState("unsupported"); return; }
    rec.current = r;
    setState("starting");
    r.start();
  }, [lang]);
  useEffect(() => { restart.current = startRec; }, [startRec]);

  const start = useCallback(() => { active.current = true; startRec(); }, [startRec]);
  const stop = useCallback(() => {
    active.current = false;
    setInterim("");
    rec.current?.stop();
    setState("off");
  }, []);

  /** Speak a reply, pausing recognition meanwhile. ttsLang is a BCP-47 tag (default: the listening language). */
  const speak = useCallback((text: string, ttsLang?: string) => {
    speaking.current = true;
    setState("speaking");
    rec.current?.abort();
    platformSpeak(text.replace(/₹/g, "rupees ").replace(/–/g, " to "), () => {
      speaking.current = false;
      if (active.current) restart.current(); else setState("off");
    }, ttsLang ?? speechLang(lang));
  }, [lang]);

  // Restart with the new language when it changes.
  useEffect(() => {
    if (active.current && !speaking.current) startRec();
    return () => { rec.current?.abort(); };
  }, [lang, startRec]);

  useEffect(() => {
    const off = () => { if (!platform.native) setState("offline"); };
    const on = () => { if (active.current) startRec(); };
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => { window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, [startRec]);

  return { state, interim, error, start, stop, speak, supported: speechSupported(), isActive: () => active.current };
}
