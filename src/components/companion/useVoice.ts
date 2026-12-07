"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRecognizer, ears, platform, speak as platformSpeak, speechSupported, type Recognizer } from "@/components/companion/platform";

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
 * Always-on listening while the app is open.
 *  - Android + Hindi: on-device AI4Bharat IndicConformer (TranaEars). One microphone stream, no beeps, offline.
 *    It is muted while the app speaks, so it does not hear itself.
 *  - Other languages, and the web app: the platform recogniser, restarted after each utterance.
 */
export function useVoice(lang: SpeechLang, onFinal: (text: string) => void) {
  const [state, setState] = useState<VoiceState>("off");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const rec = useRef<Recognizer | null>(null);
  const active = useRef(false);
  const speaking = useRef(false);
  const earsOn = useRef(false);
  const finalCb = useRef(onFinal);
  const restart = useRef<() => void>(() => {});
  useEffect(() => { finalCb.current = onFinal; }, [onFinal]);

  const useEars = !!ears && ears.supports(speechLang(lang));

  // ------------------------------------------------ on-device ears
  const startEars = useCallback(async () => {
    if (!ears || earsOn.current) return;
    earsOn.current = true;
    setState("starting");
    try {
      await ears.start({
        onSpeech: () => { if (!speaking.current) setState("hearing"); },
        onPartial: (t) => { if (!speaking.current) { setInterim(t); setState("hearing"); } },
        onHeard: (t) => {
          console.info("[trana] heard:", t);
          setInterim("");
          if (!speaking.current) setState("listening");
          finalCb.current(t);
        },
        onLevel: (l) => setLevel(l),
        onError: (m) => { console.info("[trana] ears error:", m); setError(m); if (/permission/i.test(m)) { active.current = false; setState("denied"); } },
      });
      if (!speaking.current) setState("listening");
      setError(null);
    } catch (e) {
      earsOn.current = false;
      const m = String((e as Error)?.message ?? e);
      setError(m);
      setState(/permission/i.test(m) ? "denied" : "off");
    }
  }, []);
  const stopEars = useCallback(async () => {
    if (!ears || !earsOn.current) return;
    earsOn.current = false;
    await ears.stop().catch(() => {});
  }, []);

  // ------------------------------------------------ platform recogniser (fallback)
  const startRec = useCallback(() => {
    if (useEars) { void startEars(); return; }
    void stopEars();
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
  }, [lang, useEars, startEars, stopEars]);
  useEffect(() => { restart.current = startRec; }, [startRec]);

  const start = useCallback(() => { active.current = true; startRec(); }, [startRec]);
  const stop = useCallback(() => {
    active.current = false;
    setInterim("");
    rec.current?.stop();
    void stopEars();
    setLevel(0);
    setState("off");
  }, [stopEars]);

  /** Speak a reply, muting the microphone meanwhile. ttsLang is a BCP-47 tag (default: the listening language). */
  const speak = useCallback((text: string, ttsLang?: string) => {
    speaking.current = true;
    setState("speaking");
    setInterim("");
    if (earsOn.current) void ears?.mute(true); else rec.current?.abort();
    platformSpeak(text.replace(/₹/g, "rupees ").replace(/–/g, " to "), () => {
      // A short pause after speaking, so the tail of our own voice is not heard.
      setTimeout(() => {
        speaking.current = false;
        if (earsOn.current) { void ears?.mute(false); setState(active.current ? "listening" : "off"); }
        else if (active.current) restart.current(); else setState("off");
      }, 250);
    }, ttsLang ?? speechLang(lang));
  }, [lang]);

  // Switch engine or language when it changes.
  useEffect(() => {
    if (active.current && !speaking.current) startRec();
    return () => { rec.current?.abort(); };
  }, [lang, startRec]);

  // Load the on-device model early, so the first "Hey Trana" is answered at once.
  useEffect(() => { void ears?.load().catch(() => {}); }, []);
  useEffect(() => () => { void stopEars(); }, [stopEars]);

  useEffect(() => {
    const off = () => { if (!platform.native) setState("offline"); };
    const on = () => { if (active.current) startRec(); };
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => { window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, [startRec]);

  return {
    state, interim, error, level, start, stop, speak,
    engine: useEars ? ears!.label : platform.native ? "Android speech recognition" : "Browser speech recognition",
    supported: useEars || speechSupported(),
    isActive: () => active.current,
  };
}
