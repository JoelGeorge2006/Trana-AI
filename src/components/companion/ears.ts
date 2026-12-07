/**
 * Continuous on-device listening (Android: AI4Bharat IndicConformer through the TranaEars plugin).
 * One microphone stream stays open: no beeps, works offline, and the app can mute it while it speaks.
 */
export interface EarHandlers {
  onSpeech: () => void;
  onPartial: (text: string) => void;
  onHeard: (text: string) => void;
  onLevel: (level: number) => void;
  onError: (message: string) => void;
}
export interface Ears {
  /** Languages the on-device model understands (BCP-47 prefix). */
  supports: (lang: string) => boolean;
  /** Name shown in the app ("On-device Hindi · AI4Bharat"). */
  label: string;
  load: () => Promise<void>;
  start: (h: EarHandlers) => Promise<void>;
  stop: () => Promise<void>;
  mute: (on: boolean) => Promise<void>;
}
