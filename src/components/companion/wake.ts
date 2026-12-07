/**
 * "Hey Trana" detection on a recognised utterance.
 *
 * The on-device Hindi model (AI4Bharat IndicConformer) writes the name inconsistently. Measured on test clips:
 *   "हे त्राना" → "हेप राना",   "Hey Trana" (English voice) → "हे ट्रैनर",
 *   Through a loudspeaker to the phone → "हि जाना", "हिप जाना", "हेतणा", "खेत राणा", "खेतराड़ा", "ही ट्रना", "हैदराणा".
 * So up to three neighbouring words are joined and matched with tolerant patterns.
 * A word like "पुराना" (old) or "आज ही जाना है" does not match: a match needs "हे/है/हि/ए" in front, or a त्र/ट्र cluster.
 */
const LATIN = /(?:^|\s)(?:(?:hey|hi|he|hay|ok|हे|है|हाय)[\s,]*)?(?:trana|tarana|tranna|trauna|tranaa|trainer|traina)(?:\s*ai)?(?=$|[\s,.!?:।])|(?:^|\s)(?:hey|hi)\s+(?:tara|rana|tryna|trina|trayna)(?=$|[\s,.!?:।])/i;
const WITH_HEY = /^(?:हे|है|हेय|हाय|हि|हिप|हेप|ए|ऐ|ई|इ|खे)(?:प|य)?(?:(?:त्|ट्|त|ट|द)?र|त|ज|च)(?:ा|ै|े|ॅ|ॉ)?(?:न|ण|ड)(?:ा|र|ार|ी)?$/;
const CLUSTER = /^(?:त्|ट्)र(?:ा|ै|े)?(?:न|ण)(?:ा|र|ार)?$/;
/** Other Indian scripts (Android recogniser for Tamil, Telugu, …). */
const OTHER = /ட்ரானா|திரானா|த்ரானா|ట్రానా|త్రానా|ತ್ರಾನಾ|ಟ್ರಾನಾ|ട്രാന|ത്രാന|ত্রানা|ট্রানা|ત્રાના|ટ્રાના/;

// Drops nukta and joiners, and collapses doubled vowel signs ("हैे" → "है"), which the model sometimes writes.
const clean = (w: string) => w.normalize("NFC").replace(/[़‌‍]/g, "").replace(/([ा-ौ])[ा-ौ]+/g, "$1").replace(/[।,.!?:;"'“”]/g, "");

/** Returns the words after the wake phrase ("" if none), or null if this is not a wake phrase. */
export function matchWake(text: string): string | null {
  const m = LATIN.exec(text);
  if (m) return text.slice(m.index + m[0].length).replace(/^[\s,.!?:।]+/, "").trim();
  const words = text.trim().split(/\s+/).map(clean).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    for (let j = Math.max(0, i - 2); j <= i; j++) {
      const w = words.slice(j, i + 1).join("");
      if (w.length <= 14 && (WITH_HEY.test(w) || CLUSTER.test(w) || OTHER.test(w))) return words.slice(i + 1).join(" ");
    }
  }
  return null;
}
