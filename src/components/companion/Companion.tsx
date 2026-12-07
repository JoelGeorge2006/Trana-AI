"use client";
/**
 * Trana foreman app (Android APK and /app on the web).
 * The foreman says "Hey Trana", hears a prompt in their language, and speaks the update.
 * They can also scan a paper form or send a photo.
 * Every report goes to /api/foreman/ingest. Gemini extracts data points, compares them
 * with the signed clauses, and the recommendation appears on the project manager's website.
 * With no internet, a short text report goes over the LoRa link to the PM base station.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, FileText, LogOut, Radio, Send, Wifi, WifiOff, X, QrCode, Settings2, ChevronDown, Cpu } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  api, getToken, initPlatform, loraConnect, loraDisconnect, loraSend, loraSupported,
  scanQr, setToken, takePhoto,
} from "@/components/companion/platform";
import { NO_AUTO_KEY, SignIn, StatusChip, type Me, type Status } from "./CompanionAuth";
import { speechLang, useVoice, type SpeechLang } from "./useVoice";
import { matchWake } from "./wake";

// ---------------------------------------------------------------- types + storage
interface Report {
  client_id: string;
  at: string;
  lang: SpeechLang;
  source: "voice" | "form_scan" | "photo";
  text?: string;
  image?: string; // data URL, kept only until it is uploaded
  machine_id?: string | null;
  /** Machine read from the QR sticker, and the spoken report this photo belongs to. */
  qr_machine_id?: string | null;
  related_client_id?: string;
  status: Status;
  reply?: string;
  points?: { key: string; value: string }[];
  error?: string;
}

const ME_KEY = "trana-me";
const LANG_KEY = "trana-lang";
const OUTBOX_KEY = "trana-outbox-v3";
const FLEET_KEY = "trana-fleet";
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
const newId = () => Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5);

// ---------------------------------------------------------------- languages
const LANGS: { code: SpeechLang; label: string }[] = [
  { code: "hi", label: "हिंदी" }, { code: "en", label: "English" }, { code: "mr", label: "मराठी" },
  { code: "ta", label: "தமிழ்" }, { code: "te", label: "తెలుగు" }, { code: "kn", label: "ಕನ್ನಡ" },
  { code: "ml", label: "മലയാളം" }, { code: "bn", label: "বাংলা" }, { code: "gu", label: "ગુજરાતી" },
];
type Phrase = "prompt" | "lora" | "queued" | "noHear" | "photoQueued";
type After = "evidence" | "evidencePhoto" | "noPhoto";
/** Said after the "Do you want to send a photo?" question. */
const AFTER: Record<SpeechLang, Record<After, string>> = {
  en: { evidence: "Photo and QR received. Data sent to the project manager.", evidencePhoto: "Photo received. Data sent to the project manager.", noPhoto: "All right. Data sent to the project manager." },
  hi: { evidence: "फ़ोटो और QR मिल गए। डेटा प्रोजेक्ट मैनेजर को भेज दिया।", evidencePhoto: "फ़ोटो मिल गई। डेटा प्रोजेक्ट मैनेजर को भेज दिया।", noPhoto: "ठीक है। डेटा प्रोजेक्ट मैनेजर को भेज दिया।" },
  mr: { evidence: "फोटो आणि QR मिळाले. डेटा प्रोजेक्ट मॅनेजरला पाठवला.", evidencePhoto: "फोटो मिळाला. डेटा प्रोजेक्ट मॅनेजरला पाठवला.", noPhoto: "ठीक आहे. डेटा प्रोजेक्ट मॅनेजरला पाठवला." },
  ta: { evidence: "புகைப்படமும் QR-உம் கிடைத்தன. தரவு திட்ட மேலாளருக்கு அனுப்பப்பட்டது.", evidencePhoto: "புகைப்படம் கிடைத்தது. தரவு திட்ட மேலாளருக்கு அனுப்பப்பட்டது.", noPhoto: "சரி. தரவு திட்ட மேலாளருக்கு அனுப்பப்பட்டது." },
  te: { evidence: "ఫోటో, QR అందాయి. డేటా ప్రాజెక్ట్ మేనేజర్‌కు పంపాను.", evidencePhoto: "ఫోటో అందింది. డేటా ప్రాజెక్ట్ మేనేజర్‌కు పంపాను.", noPhoto: "సరే. డేటా ప్రాజెక్ట్ మేనేజర్‌కు పంపాను." },
  kn: { evidence: "ಫೋಟೋ ಮತ್ತು QR ಸಿಕ್ಕಿವೆ. ಡೇಟಾ ಪ್ರಾಜೆಕ್ಟ್ ಮ್ಯಾನೇಜರ್‌ಗೆ ಕಳುಹಿಸಿದೆ.", evidencePhoto: "ಫೋಟೋ ಸಿಕ್ಕಿದೆ. ಡೇಟಾ ಪ್ರಾಜೆಕ್ಟ್ ಮ್ಯಾನೇಜರ್‌ಗೆ ಕಳುಹಿಸಿದೆ.", noPhoto: "ಸರಿ. ಡೇಟಾ ಪ್ರಾಜೆಕ್ಟ್ ಮ್ಯಾನೇಜರ್‌ಗೆ ಕಳುಹಿಸಿದೆ." },
  ml: { evidence: "ഫോട്ടോയും QR-ഉം കിട്ടി. ഡാറ്റ പ്രോജക്ട് മാനേജർക്ക് അയച്ചു.", evidencePhoto: "ഫോട്ടോ കിട്ടി. ഡാറ്റ പ്രോജക്ട് മാനേജർക്ക് അയച്ചു.", noPhoto: "ശരി. ഡാറ്റ പ്രോജക്ട് മാനേജർക്ക് അയച്ചു." },
  bn: { evidence: "ছবি আর QR পেয়েছি। ডেটা প্রজেক্ট ম্যানেজারকে পাঠিয়েছি।", evidencePhoto: "ছবি পেয়েছি। ডেটা প্রজেক্ট ম্যানেজারকে পাঠিয়েছি।", noPhoto: "ঠিক আছে। ডেটা প্রজেক্ট ম্যানেজারকে পাঠিয়েছি।" },
  gu: { evidence: "ફોટો અને QR મળી ગયા. ડેટા પ્રોજેક્ટ મેનેજરને મોકલ્યો.", evidencePhoto: "ફોટો મળી ગયો. ડેટા પ્રોજેક્ટ મેનેજરને મોકલ્યો.", noPhoto: "ઠીક છે. ડેટા પ્રોજેક્ટ મેનેજરને મોકલ્યો." },
};
const NO_RE = /\b(nahi|nahin|nai|no|nope|mat|skip)\b|नहीं|नही|मत|नको|வேண்டாம்|இல்லை|వద్దు|లేదు|ಬೇಡ|ഇല്ല|വേണ്ട|না|ના|નથી/i;
const YES_RE = /\b(haan|han|ha|haa|yes|yeah|ok|okay|ji|bhejni|bhejo|bhej|send|sure|scan|theek|thik)\b|हाँ|हां|हा|जी|भेज|हो|ठीक|स्कैन|ओके|करता|करती|ஆம்|சரி|అవును|సరే|ಹೌದು|ಸರಿ|അതെ|ശരി|হ্যাঁ|হাঁ|হা|હા|હાં/i;
/** Machine id from a QR sticker: ".../app?m=SL-07" or just "SL-07". */
const qrMachine = (raw: string | null) => (raw ? /(?:[?&]m=)?\b([A-Z]{2}-\d{2})\b/i.exec(raw)?.[1]?.toUpperCase() ?? null : null);
const SAY: Record<SpeechLang, Record<Phrase, string>> = {
  en: { prompt: "Yes, go ahead. What's today's update on site?", lora: "No internet. I sent it to the site office by LoRa radio.", queued: "No internet. I saved it and will send it when the network is back.", noHear: "I did not hear anything. Say Hey Trana to try again.", photoQueued: "No internet. The photo is saved and will go when the network is back." },
  hi: { prompt: "हाँ जी, बोलिए। आज साइट पर क्या अपडेट है?", lora: "इंटरनेट नहीं है। मैंने इसे LoRa रेडियो से साइट ऑफिस भेज दिया।", queued: "इंटरनेट नहीं है। मैंने इसे सेव कर लिया है, नेटवर्क आते ही भेज दूँगा।", noHear: "कुछ सुनाई नहीं दिया। फिर से हे त्राना बोलिए।", photoQueued: "इंटरनेट नहीं है। फ़ोटो सेव है, नेटवर्क आते ही चली जाएगी।" },
  mr: { prompt: "हो, बोला. आज साइटवर काय अपडेट आहे?", lora: "इंटरनेट नाही. मी हे LoRa रेडिओने साइट ऑफिसला पाठवलं.", queued: "इंटरनेट नाही. हे सेव्ह केलं आहे, नेटवर्क आल्यावर पाठवेन.", noHear: "काही ऐकू आलं नाही. पुन्हा हे त्राना म्हणा.", photoQueued: "इंटरनेट नाही. फोटो सेव्ह आहे, नेटवर्क आल्यावर जाईल." },
  ta: { prompt: "சொல்லுங்கள். இன்று சைட்டில் என்ன அப்டேட்?", lora: "இணையம் இல்லை. LoRa ரேடியோ மூலம் தள அலுவலகத்துக்கு அனுப்பினேன்.", queued: "இணையம் இல்லை. சேமித்து வைத்தேன், நெட்வொர்க் வந்ததும் அனுப்புவேன்.", noHear: "எதுவும் கேட்கவில்லை. மீண்டும் ஹே த்ரானா என்று சொல்லுங்கள்.", photoQueued: "இணையம் இல்லை. புகைப்படம் சேமிக்கப்பட்டது, நெட்வொர்க் வந்ததும் அனுப்பப்படும்." },
  te: { prompt: "చెప్పండి. ఈరోజు సైట్‌లో ఏం అప్‌డేట్ ఉంది?", lora: "ఇంటర్నెట్ లేదు. LoRa రేడియో ద్వారా సైట్ ఆఫీసుకు పంపాను.", queued: "ఇంటర్నెట్ లేదు. సేవ్ చేశాను, నెట్‌వర్క్ రాగానే పంపుతాను.", noHear: "ఏమీ వినిపించలేదు. మళ్ళీ హే త్రానా అనండి.", photoQueued: "ఇంటర్నెట్ లేదు. ఫోటో సేవ్ అయింది, నెట్‌వర్క్ రాగానే వెళ్తుంది." },
  kn: { prompt: "ಹೇಳಿ. ಇವತ್ತು ಸೈಟ್‌ನಲ್ಲಿ ಏನು ಅಪ್‌ಡೇಟ್ ಇದೆ?", lora: "ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ. LoRa ರೇಡಿಯೋ ಮೂಲಕ ಸೈಟ್ ಆಫೀಸಿಗೆ ಕಳುಹಿಸಿದೆ.", queued: "ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ. ಉಳಿಸಿದ್ದೇನೆ, ನೆಟ್‌ವರ್ಕ್ ಬಂದ ತಕ್ಷಣ ಕಳುಹಿಸುತ್ತೇನೆ.", noHear: "ಏನೂ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಹೇ ತ್ರಾನಾ ಎನ್ನಿ.", photoQueued: "ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ. ಫೋಟೋ ಉಳಿಸಲಾಗಿದೆ, ನೆಟ್‌ವರ್ಕ್ ಬಂದಾಗ ಹೋಗುತ್ತದೆ." },
  ml: { prompt: "പറയൂ. ഇന്ന് സൈറ്റിൽ എന്താണ് അപ്‌ഡേറ്റ്?", lora: "ഇന്റർനെറ്റ് ഇല്ല. LoRa റേഡിയോ വഴി സൈറ്റ് ഓഫീസിലേക്ക് അയച്ചു.", queued: "ഇന്റർനെറ്റ് ഇല്ല. സേവ് ചെയ്തു, നെറ്റ്‌വർക്ക് വന്നാൽ അയയ്ക്കും.", noHear: "ഒന്നും കേട്ടില്ല. വീണ്ടും ഹേ ത്രാന എന്ന് പറയൂ.", photoQueued: "ഇന്റർനെറ്റ് ഇല്ല. ഫോട്ടോ സേവ് ചെയ്തു, നെറ്റ്‌വർക്ക് വന്നാൽ അയയ്ക്കും." },
  bn: { prompt: "হ্যাঁ, বলুন। আজ সাইটে কী আপডেট আছে?", lora: "ইন্টারনেট নেই। LoRa রেডিওতে সাইট অফিসে পাঠিয়েছি।", queued: "ইন্টারনেট নেই। সেভ করেছি, নেটওয়ার্ক এলে পাঠাব।", noHear: "কিছু শুনতে পাইনি। আবার হে ত্রানা বলুন।", photoQueued: "ইন্টারনেট নেই। ছবি সেভ আছে, নেটওয়ার্ক এলে যাবে।" },
  gu: { prompt: "હા, બોલો. આજે સાઇટ પર શું અપડેટ છે?", lora: "ઇન્ટરનેટ નથી. LoRa રેડિયોથી સાઇટ ઓફિસને મોકલ્યું.", queued: "ઇન્ટરનેટ નથી. સેવ કર્યું છે, નેટવર્ક આવતાં જ મોકલીશ.", noHear: "કંઈ સંભળાયું નહીં. ફરી હે ત્રાના બોલો.", photoQueued: "ઇન્ટરનેટ નથી. ફોટો સેવ છે, નેટવર્ક આવતાં જશે." },
};

/** Pick the reply language from the script the recogniser wrote. */
function scriptLang(text: string, home: SpeechLang): SpeechLang {
  if (/[஀-௿]/.test(text)) return "ta";
  if (/[ఀ-౿]/.test(text)) return "te";
  if (/[ಀ-೿]/.test(text)) return "kn";
  if (/[ഀ-ൿ]/.test(text)) return "ml";
  if (/[ঀ-৿]/.test(text)) return "bn";
  if (/[઀-૿]/.test(text)) return "gu";
  if (/[ऀ-ॿ]/.test(text)) return home === "mr" ? "mr" : "hi";
  if (/\b(the|is|not|working|machine|stopped|broken|please|today|since|need)\b/i.test(text)) return "en";
  return home;
}

// ---------------------------------------------------------------- offline helpers (LoRa line)
/** Machine id spoken as "SL 07", "sl07" or "SL-07". */
function machineIn(text: string, fleet: string[]) {
  const t = text.toUpperCase().replace(/\s+/g, " ");
  for (const id of fleet) {
    const [a, b] = id.split("-");
    if (new RegExp(`\\b${a}[\\s-]?0?${Number(b)}\\b`).test(t) || new RegExp(`\\b${a}[\\s-]?${b}\\b`).test(t)) return id;
  }
  return null;
}
function kindCode(text: string): "N" | "S" | "M" | "D" | "O" | "H" {
  const t = text.toLowerCase();
  if (/spec|size|model|capacity|galat|गलत|wrong/.test(t)) return "M";
  if (/damage|broken|toot|टूट|crack|leak/.test(t)) return "D";
  if (/off-?hire|wapas|वापस|return|khatam|खत्म|not needed|nahi chahiye/.test(t)) return "O";
  if (/band|stop|kharab|खराब|बंद|not working|nahi chal|नहीं चल/.test(t)) return "S";
  if (/hour|meter|ghante|घंटे|reading/.test(t) && /\d/.test(t)) return "H";
  return "N";
}
/** One LoRa line, cut to 200 bytes: TR1|client_id|foreman|lang|machine|kind|text */
function loraLine(r: Report, me: Me, fleet: string[]) {
  const text = r.text ?? "";
  const head = `TR1|${r.client_id}|${me.id}|${speechLang(r.lang)}|${r.machine_id ?? machineIn(text, fleet) ?? "-"}|${kindCode(text)}|`;
  const enc = new TextEncoder();
  let body = text.replace(/[|\n]/g, " ");
  while (enc.encode(head + body).length > 200) body = body.slice(0, -1);
  return head + body;
}

/** Greeting after "Hey Trana", with the foreman's name. [spoken line, English subtitle] */
function greeting(lang: SpeechLang, me: Me): [string, string] {
  const first = me.name.split(" ")[0];
  const local = me.name_hi || first;
  const sub = `Yes ${first}, go ahead. What's today's update on site?`;
  if (lang === "hi") return [`हाँ ${local} जी, बोलिए। आज साइट का क्या अपडेट है?`, sub];
  if (lang === "mr") return [`हो ${local} जी, बोला. आज साइटवर काय अपडेट आहे?`, sub];
  if (lang === "en") return [sub, ""];
  return [SAY[lang].prompt, sub];
}
const sub = (lang: SpeechLang, k: Phrase) => (lang === "en" ? "" : SAY.en[k]);
const subAfter = (lang: SpeechLang, k: After) => (lang === "en" ? "" : AFTER.en[k]);

// ---------------------------------------------------------------- app
export function Companion() {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    initPlatform();
    // Read the saved sign-in after mount (localStorage is not available during server render).
    const saved = getToken() ? read<Me | null>(ME_KEY, null) : null;
    queueMicrotask(() => { setMe(saved); setReady(true); });
  }, []);
  if (!ready) return <div className="min-h-dvh bg-[#f7f3ea]" />;
  return me
    ? <Home me={me} onSignOut={() => { setToken(""); write(ME_KEY, null); write(NO_AUTO_KEY, 1); setMe(null); }} />
    : <SignIn onDone={(u) => { write(ME_KEY, u); setMe(u); }} />;
}

// ---------------------------------------------------------------- home
type Stage = "wake" | "report" | "sending" | "followup" | "evidence";
interface Turn { id: string; who: "trana" | "you"; text: string; sub?: string }
interface UploadOut { ok: boolean; reply?: string; replyLang?: string; replySub?: string; evidence?: { id: string; label: string | null } | null; translation?: string }

function Home({ me, onSignOut }: { me: Me; onSignOut: () => void }) {
  const [home, setHome] = useState<SpeechLang>(() => read<SpeechLang>(LANG_KEY, "hi"));
  const [listenLang, setListenLang] = useState<SpeechLang>(home);
  const [stage, setStage] = useState<Stage>("wake");
  const stageRef = useRef<Stage>("wake");
  const replyLang = useRef<SpeechLang>(home);
  const [reports, setReports] = useState<Report[]>(() => read<Report[]>(OUTBOX_KEY, []));
  const [turns, setTurns] = useState<Turn[]>([]);
  const [online, setOnline] = useState(true);
  const [lora, setLora] = useState<string | null>(null);
  const [loraErr, setLoraErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ image: string; kind: "form_scan" | "photo" } | null>(null);
  const [note, setNote] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [showReports, setShowReports] = useState(false);
  const [evidence, setEvidence] = useState<{ id: string; label: string | null } | null>(null);
  const fleet = useRef<string[]>(read<string[]>(FLEET_KEY, []));
  const reportTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Report text heard so far; speech ends at each pause, so the parts are joined. */
  const reportBuf = useRef<string[]>([]);
  const endTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The spoken report a follow-up photo belongs to. */
  const parent = useRef<{ client_id: string; lang: SpeechLang } | null>(null);
  const convo = useRef<HTMLDivElement>(null);

  const go = (s: Stage) => { stageRef.current = s; setStage(s); };
  const addTurn = useCallback((t: Omit<Turn, "id">) => {
    const id = newId();
    setTurns((ts) => [...ts.slice(-7), { ...t, id }]);
    return id;
  }, []);
  const patchTurn = useCallback((id: string, p: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t))), []);
  useEffect(() => { convo.current?.scrollTo({ top: convo.current.scrollHeight, behavior: "smooth" }); }, [turns]);

  const saveReports = useCallback((fn: (r: Report[]) => Report[]) => {
    setReports((prev) => {
      const next = fn(prev).slice(0, 20);
      // Keep images only for reports that still need uploading.
      write(OUTBOX_KEY, next.map((r) => (r.status === "sent" ? { ...r, image: undefined } : r)));
      return next;
    });
  }, []);
  const patch = useCallback((id: string, p: Partial<Report>) => saveReports((rs) => rs.map((r) => (r.client_id === id ? { ...r, ...p } : r))), [saveReports]);

  // Fleet ids, for spotting machine names in offline LoRa reports.
  useEffect(() => {
    api("/api/state").then((r) => r.json()).then((s: { machines?: { id: string }[] }) => {
      const ids = (s.machines ?? []).map((m) => m.id);
      if (ids.length) { fleet.current = ids; write(FLEET_KEY, ids); }
      setOnline(true);
    }).catch(() => setOnline(false));
  }, []);

  /** Upload one report. ok=false means the network is down. */
  const upload = useCallback(async (r: Report): Promise<UploadOut> => {
    try {
      const res = await api("/api/foreman/ingest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_id: r.client_id, text: r.text, lang: speechLang(r.lang), channel: "app",
          qr_machine_id: r.qr_machine_id ?? undefined, related_client_id: r.related_client_id,
          ...(r.image ? { image_b64: r.image, image_kind: r.source === "form_scan" ? "form_scan" : "photo" } : {}),
        }),
      });
      if (res.status === 401) { onSignOut(); return { ok: true }; }
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { patch(r.client_id, { status: "failed", error: d.error ?? `Error ${res.status}` }); return { ok: true }; }
      setOnline(true);
      const reply = d.reply_local || d.reply_en || "";
      patch(r.client_id, { status: "sent", reply, image: undefined, points: d.voice_log?.extracted_points ?? [], machine_id: d.voice_log?.machine_id ?? r.machine_id });
      return {
        ok: true, reply, replyLang: d.reply_lang, replySub: d.reply_local_en,
        evidence: d.evidence_machine_id ? { id: d.evidence_machine_id, label: d.evidence_machine_label } : null,
        translation: d.voice_log?.translation_en,
      };
    } catch (e) {
      console.warn("Trana upload failed:", String((e as Error)?.message ?? e));
      setOnline(false);
      return { ok: false };
    }
  }, [onSignOut, patch]);

  const heard = useRef<(text: string) => void>(() => {});
  const voice = useVoice(listenLang, (text) => heard.current(text));

  /** Trana speaks one line and shows it with its English subtitle. */
  const say = useCallback((text: string, subtitle: string | undefined, lang: string) => {
    addTurn({ who: "trana", text, sub: subtitle || undefined });
    voice.speak(text, lang);
  }, [addTurn, voice]);

  const clearTimers = () => {
    if (reportTimer.current) clearTimeout(reportTimer.current);
    if (endTimer.current) clearTimeout(endTimer.current);
  };
  /** Back to waiting for "Hey Trana". */
  const toWake = useCallback(() => { parent.current = null; setEvidence(null); setListenLang(home); go("wake"); }, [home]);

  /** Send a report: internet first, LoRa if there is no internet, else keep it for later. */
  const submit = useCallback(async (r: Report, fixed?: [string, string], youTurn?: string) => {
    saveReports((rs) => [r, ...rs]);
    go("sending");
    const out = await upload(r);
    // Show Gemini's English translation under the foreman's words (not when it only repeats the Hindi).
    if (youTurn && out.translation && r.lang !== "en" && out.translation.trim() !== (r.text ?? "").trim()) patchTurn(youTurn, { sub: out.translation });
    if (out.ok) {
      if (fixed) say(fixed[0], fixed[1], speechLang(r.lang));
      else if (out.reply) say(out.reply, r.lang === "en" ? "" : out.replySub, out.replyLang ?? speechLang(r.lang));
      // Trana asked for the QR + meter photo: wait for the foreman (voice "ठीक है" / "haan", or a tap).
      if (!fixed && !r.image && (out.evidence || out.reply?.trim().endsWith("?"))) {
        parent.current = { client_id: r.client_id, lang: r.lang };
        setEvidence(out.evidence ?? null);
        go("followup");
        if (reportTimer.current) clearTimeout(reportTimer.current);
        reportTimer.current = setTimeout(() => { if (stageRef.current === "followup") toWake(); }, 90000);
        return;
      }
    } else if (!r.image && lora) {
      try {
        await loraSend(loraLine(r, me, fleet.current));
        patch(r.client_id, { status: "lora" });
        say(SAY[r.lang].lora, sub(r.lang, "lora"), speechLang(r.lang));
      } catch {
        patch(r.client_id, { status: "queued" });
        say(SAY[r.lang].queued, sub(r.lang, "queued"), speechLang(r.lang));
      }
    } else {
      patch(r.client_id, { status: "queued" });
      const k = r.image ? "photoQueued" : "queued";
      say(SAY[r.lang][k], sub(r.lang, k), speechLang(r.lang));
    }
    toWake();
  }, [lora, me, patch, patchTurn, saveReports, say, toWake, upload]);

  /** QR sticker first, then the photo (hour meter or damage). Both go with the spoken report. */
  const collectEvidence = async () => {
    clearTimers();
    const p = parent.current;
    const lang = p?.lang ?? home;
    go("evidence");
    voice.stop();
    const qr = qrMachine(await scanQr());
    const img = await takePhoto();
    voice.start();
    if (!img) { say(AFTER[lang].noPhoto, subAfter(lang, "noPhoto"), speechLang(lang)); toWake(); return; }
    const k: After = qr ? "evidence" : "evidencePhoto";
    addTurn({ who: "you", text: qr ? `QR ${qr} + meter photo` : "Meter photo" });
    await submit(
      { client_id: newId(), at: new Date().toISOString(), lang, source: "photo", image: img, qr_machine_id: qr, machine_id: qr ?? evidence?.id, related_client_id: p?.client_id, status: "sending" },
      [AFTER[lang][k], subAfter(lang, k)],
    );
  };
  const skipEvidence = () => {
    clearTimers();
    const lang = parent.current?.lang ?? home;
    say(AFTER[lang].noPhoto, subAfter(lang, "noPhoto"), speechLang(lang));
    toWake();
  };

  /** Send the joined report after a short silence. */
  const finishReport = useCallback(() => {
    const text = reportBuf.current.join(" ").trim();
    reportBuf.current = [];
    if (!text) return;
    clearTimers();
    const youTurn = addTurn({ who: "you", text });
    void submit({ client_id: newId(), at: new Date().toISOString(), lang: replyLang.current, source: "voice", text, status: "sending" }, undefined, youTurn);
  }, [addTurn, submit]);

  // While the foreman is still talking (live text), do not send yet.
  useEffect(() => {
    if (voice.interim && stageRef.current === "report" && endTimer.current) clearTimeout(endTimer.current);
  }, [voice.interim]);

  function onHeard(text: string) {
    const s = stageRef.current;
    if (s === "sending" || s === "evidence") return;
    if (s === "report") {
      if (reportTimer.current) clearTimeout(reportTimer.current);
      reportBuf.current.push(text);
      if (endTimer.current) clearTimeout(endTimer.current);
      endTimer.current = setTimeout(finishReport, 1800);
      return;
    }
    if (s === "followup") {
      if (NO_RE.test(text)) skipEvidence();
      else if (YES_RE.test(text)) void collectEvidence();
      return;
    }
    const rest = matchWake(text);
    if (rest === null) return;
    const lang = scriptLang(text, home);
    replyLang.current = lang;
    if (rest.split(/\s+/).filter(Boolean).length >= 3) {
      // "Hey Trana, DG-02 aaj bhi band" — the update came with the wake phrase.
      const youTurn = addTurn({ who: "you", text: rest });
      void submit({ client_id: newId(), at: new Date().toISOString(), lang, source: "voice", text: rest, status: "sending" }, undefined, youTurn);
      return;
    }
    reportBuf.current = [];
    go("report");
    setListenLang(lang);
    const [line, subtitle] = greeting(lang, me);
    say(line, subtitle, speechLang(lang));
    if (reportTimer.current) clearTimeout(reportTimer.current);
    reportTimer.current = setTimeout(() => {
      if (stageRef.current !== "report" || reportBuf.current.length) return;
      toWake();
      say(SAY[lang].noHear, sub(lang, "noHear"), speechLang(lang));
    }, 20000);
  }

  useEffect(() => { heard.current = onHeard; });

  // Start listening for "Hey Trana" when the app opens.
  const { start: startVoice } = voice;
  useEffect(() => { startVoice(); }, [startVoice]);

  // Retry queued reports when the network comes back, and every 30 s.
  const flushing = useRef(false);
  useEffect(() => {
    const flush = async () => {
      if (flushing.current) return;
      flushing.current = true;
      for (const r of read<Report[]>(OUTBOX_KEY, []).filter((x) => x.status === "queued" || x.status === "lora")) {
        const out = await upload(r);
        if (!out.ok) break;
      }
      flushing.current = false;
    };
    const t = setInterval(flush, 30000);
    window.addEventListener("online", flush);
    return () => { clearInterval(t); window.removeEventListener("online", flush); };
  }, [upload]);

  const connectLora = async () => {
    setLoraErr(null);
    try {
      const name = await loraConnect(
        (line) => { const m = /^ACK\|(\S+)/.exec(line); if (m) patch(m[1], { status: "sent", reply: "Base station received it by LoRa." }); },
        () => setLora(null),
      );
      setLora(name);
    } catch (e) { setLoraErr((e as Error).message || "Could not connect."); }
  };

  const capture = async (kind: "form_scan" | "photo") => {
    voice.stop();
    const img = await takePhoto();
    voice.start();
    if (img) { setDraft({ image: img, kind }); setNote(""); }
  };
  const sendDraft = () => {
    if (!draft) return;
    addTurn({ who: "you", text: draft.kind === "form_scan" ? "Scanned form" : "Photo" });
    void submit({ client_id: newId(), at: new Date().toISOString(), lang: home, source: draft.kind, image: draft.image, text: note.trim() || undefined, status: "sending" });
    setDraft(null);
  };

  const pickLang = (l: SpeechLang) => { setHome(l); setListenLang(l); replyLang.current = l; write(LANG_KEY, l); };

  const orbState = stage === "sending" ? "thinking" : voice.state;
  const status =
    stage === "sending" ? "Thinking…"
      : stage === "evidence" ? "Scan the QR, then take the photo"
        : voice.state === "speaking" ? "Trana is speaking"
          : stage === "report" ? (voice.state === "hearing" ? "Listening…" : "Your turn. Tell me today's update")
            : stage === "followup" ? "Say “ठीक है” or tap Scan QR"
              : voice.state === "denied" ? "Microphone is off. Allow it in Settings"
                : voice.state === "offline" ? "This browser needs internet for speech"
                  : voice.state === "off" ? "Tap the orb to start listening"
                    : voice.state === "starting" ? "Starting the microphone…"
                      : "Say “Hey Trana”";
  const zone = me.zone_id ? `Zone ${me.zone_id.replace("zone-", "").toUpperCase()}` : "Site";
  const initials = me.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const pending = reports.filter((r) => r.status === "queued" || r.status === "sending").length;
  const level = Math.min(1, voice.level);

  return (
    <main className="mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden bg-[radial-gradient(120%_70%_at_50%_100%,#f6e2b3_0%,#f7f3ea_55%)] pt-[calc(var(--sat,0px)+10px)] pb-[calc(var(--sab,0px)+12px)] text-[#16130d]">
      {/* header */}
      <header className="flex items-center justify-between px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#16130d] text-[13px] font-semibold text-[#f7c11e]">{initials}</span>
          <div className="min-w-0">
            <p className="truncate text-[16px] leading-tight font-semibold tracking-tight">{me.name}</p>
            <p className="text-[12px] text-black/50">{zone} · Foreman</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={cn("flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium", online ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900")}>
            {online ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}{online ? "Online" : pending ? `Offline · ${pending}` : "Offline"}
          </span>
          <button aria-label="Settings" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)} className={cn("press grid size-8 place-items-center rounded-full", showSettings ? "bg-[#16130d] text-white" : "bg-black/5")}><Settings2 className="size-4" /></button>
        </div>
      </header>

      {/* settings (inline, no drawer) */}
      {showSettings && (
        <section className="pop mx-5 mt-3 space-y-3 rounded-2xl bg-white/85 p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.06),0_10px_30px_-14px_rgb(0_0_0/0.25)] backdrop-blur">
          <div>
            <p className="mb-1.5 text-[12px] font-medium text-black/50">Language</p>
            <div className="flex flex-wrap gap-1.5">
              {LANGS.map((l) => (
                <button key={l.code} onClick={() => pickLang(l.code)} className={cn("press h-8 rounded-full px-3 text-[13px]", home === l.code ? "bg-[#16130d] text-white" : "bg-black/5 text-black/70")}>{l.label}</button>
              ))}
            </div>
          </div>
          <p className="flex items-center gap-1.5 text-[12.5px] text-black/55"><Cpu className="size-3.5" />Speech: {voice.engine}</p>
          {loraSupported && (
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[13px]"><Radio className={cn("size-4", lora ? "text-emerald-700" : "text-black/40")} />{lora ? `LoRa: ${lora}` : loraErr ?? "LoRa sender not connected"}</span>
              <button onClick={lora ? () => { void loraDisconnect(); setLora(null); } : connectLora} className="press h-8 rounded-full bg-black/5 px-3 text-[13px] font-medium">{lora ? "Disconnect" : "Connect"}</button>
            </div>
          )}
          <button onClick={onSignOut} className="press flex h-9 items-center gap-1.5 rounded-full bg-black/5 px-3 text-[13px]"><LogOut className="size-3.5" />Sign out</button>
        </section>
      )}

      {/* conversation */}
      <div ref={convo} className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-2 [scrollbar-width:none]">
        {turns.length === 0 && !voice.interim ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="text-[28px] leading-tight font-semibold tracking-tight">Say “Hey Trana”</p>
            <p className="mt-2 max-w-[290px] text-[15px] leading-snug text-black/55">Then tell me today&apos;s update in your language. I will note it and send it to the project manager.</p>
            <p className="mt-5 rounded-2xl bg-white/70 px-4 py-2.5 text-[14px] leading-snug text-black/60">“DG-02 aaj bhi band. Zone B ka kaam khatam.”</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {turns.map((t) => (
              <li key={t.id} className={cn("rise flex", t.who === "you" ? "justify-end" : "justify-start")}>
                {t.who === "trana" ? (
                  <div className="max-w-[92%]">
                    <p className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold tracking-wide text-[#a16207] uppercase"><span className="orb orb-mini size-3" data-state="listening" />Trana</p>
                    <p className="text-[21px] leading-snug font-medium tracking-tight">{t.text}</p>
                    {t.sub && <p className="mt-1 text-[14.5px] leading-snug text-black/50">{t.sub}</p>}
                  </div>
                ) : (
                  <div className="max-w-[85%] rounded-[22px] rounded-br-md bg-[#16130d] px-4 py-2.5 text-white">
                    <p className="text-[16.5px] leading-snug">{t.text}</p>
                    {t.sub && <p className="mt-1 border-t border-white/15 pt-1 text-[13.5px] leading-snug text-white/65">{t.sub}</p>}
                  </div>
                )}
              </li>
            ))}
            {voice.interim && stage !== "wake" && (
              <li className="flex justify-end">
                <p className="max-w-[85%] rounded-[22px] rounded-br-md bg-black/8 px-4 py-2.5 text-[16.5px] leading-snug text-black/60">{voice.interim}…</p>
              </li>
            )}
          </ul>
        )}
      </div>

      {/* photo request after a report */}
      {stage === "followup" && !draft && (
        <section className="pop mx-5 mb-2 rounded-2xl bg-white p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.06),0_10px_30px_-14px_rgb(0_0_0/0.25)]">
          <p className="text-[15px] font-semibold">{evidence ? `Scan the QR on ${evidence.label ?? evidence.id}` : "Send a photo with this report"}</p>
          <p className="text-[13px] text-black/55">Then photograph the hour meter{evidence ? ` (${evidence.id})` : ""}.</p>
          <div className="mt-3 flex gap-2">
            <button onClick={skipEvidence} className="press h-12 flex-1 rounded-xl bg-black/5 text-[15px]">Skip</button>
            <button onClick={() => void collectEvidence()} className="press flex h-12 flex-[2] items-center justify-center gap-2 rounded-xl bg-[#f7c11e] text-[15.5px] font-semibold text-[#16130d]"><QrCode className="size-5" />Scan QR + photo</button>
          </div>
        </section>
      )}

      {/* photo / form preview */}
      {draft && (
        <section className="pop mx-5 mb-2 rounded-2xl bg-white p-3 shadow-[0_1px_2px_rgb(0_0_0/0.06),0_10px_30px_-14px_rgb(0_0_0/0.25)]">
          <div className="flex gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- camera data URL preview */}
            <img src={draft.image} alt="" className="size-20 rounded-xl object-cover" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-medium">{draft.kind === "form_scan" ? "Scanned form" : "Photo"}</p>
              <input className="mt-1.5 h-10 w-full rounded-lg border border-black/10 px-3 text-[15px] outline-none focus:border-black/40" placeholder="Note (optional), e.g. SL-07 damage" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <button onClick={() => setDraft(null)} className="press flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-black/5 text-[15px]"><X className="size-4" />Discard</button>
            <button onClick={sendDraft} className="press flex h-11 flex-[2] items-center justify-center gap-1.5 rounded-xl bg-[#16130d] text-[15px] font-medium text-white"><Send className="size-4" />Send</button>
          </div>
        </section>
      )}

      {/* orb + status */}
      <section className="flex flex-col items-center px-5 pt-1">
        <button
          aria-label={voice.isActive() ? "Stop listening" : "Start listening"}
          onClick={() => (voice.isActive() ? voice.stop() : voice.start())}
          className="orb press size-[104px] transition-transform duration-100"
          style={{ transform: `scale(${1 + level * 0.18})` }}
          data-state={orbState}
        />
        <p className="mt-3 text-center text-[14.5px] font-medium text-black/65">{status}</p>
      </section>

      {/* actions */}
      {!draft && (
        <section className="mt-3 grid grid-cols-3 gap-2 px-5">
          <button onClick={() => capture("form_scan")} className="press flex h-14 flex-col items-center justify-center rounded-2xl bg-white/80 text-[12.5px] font-medium shadow-[0_1px_2px_rgb(0_0_0/0.06)]"><FileText className="mb-0.5 size-5" />Scan form</button>
          <button onClick={() => capture("photo")} className="press flex h-14 flex-col items-center justify-center rounded-2xl bg-white/80 text-[12.5px] font-medium shadow-[0_1px_2px_rgb(0_0_0/0.06)]"><Camera className="mb-0.5 size-5" />Take photo</button>
          <button onClick={() => setShowReports((v) => !v)} aria-expanded={showReports} className={cn("press flex h-14 flex-col items-center justify-center rounded-2xl text-[12.5px] font-medium shadow-[0_1px_2px_rgb(0_0_0/0.06)]", showReports ? "bg-[#16130d] text-white" : "bg-white/80")}>
            <span className="mb-0.5 flex items-center gap-1 text-[15px] font-semibold">{reports.length}<ChevronDown className={cn("size-4 transition-transform", showReports && "rotate-180")} /></span>Reports
          </button>
        </section>
      )}

      {/* reports (inline) */}
      {showReports && (
        <section className="mx-5 mt-2 max-h-[40dvh] overflow-y-auto rounded-2xl [scrollbar-width:none]">
          {reports.length === 0 ? <p className="rounded-2xl bg-white/70 px-4 py-3 text-[14px] text-black/55">No reports yet.</p> : (
            <ul className="space-y-2">
              {reports.slice(0, 10).map((r) => (
                <li key={r.client_id} className="rounded-2xl bg-white px-4 py-3 shadow-[0_1px_2px_rgb(0_0_0/0.05)]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[14px] font-medium">{r.source === "form_scan" ? "Scanned form" : r.source === "photo" ? "Photo" : "Voice"}{r.machine_id ? ` · ${r.machine_id}` : ""}</p>
                    <StatusChip s={r.status} />
                  </div>
                  {r.text && <p className="mt-1 line-clamp-2 text-[13.5px] text-black/70">{r.text}</p>}
                  {r.points && r.points.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {r.points.slice(0, 5).map((p, i) => <span key={i} className="rounded-md bg-[#f7f3ea] px-2 py-0.5 text-[12px] text-black/70">{p.key}: {p.value}</span>)}
                    </div>
                  )}
                  {r.error && <p className="mt-1 text-[13px] text-red-700">{r.error}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
