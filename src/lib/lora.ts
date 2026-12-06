/**
 * LoRa link: foreman phone → LoRa sender → LoRa receiver at the PM base station → bridge → /api/lora.
 *
 * One LoRa packet is one line of UTF-8 text, at most 200 bytes:
 *   TR1|<client_id>|<foreman_uid>|<lang>|<machine_id or ->|<kind>|<text>
 * kind: N note · S stopped working · M spec mismatch · D damage · O ready to off-hire · H hour reading
 * Example:
 *   TR1|k3x9a|u-fm-b|hi-IN|SL-07|S|SL-07 kal se band hai
 */
import type { Issue } from "./types";

export const LORA_PREFIX = "TR1";
export const LORA_MAX_BYTES = 200;

export interface LoraReport {
  client_id: string;
  foreman_uid: string;
  lang: string;
  machine_id: string | null;
  kind: "N" | "S" | "M" | "D" | "O" | "H";
  text: string;
}

export function parseLoraLine(line: string): LoraReport | null {
  const clean = line.trim().replace(/^.*?(TR1\|)/, "$1"); // receivers often print "Received: TR1|..."
  const parts = clean.split("|");
  if (parts.length < 7 || parts[0] !== LORA_PREFIX) return null;
  const [, client_id, foreman_uid, lang, machine, kind, ...rest] = parts;
  if (!client_id || !foreman_uid || !"NSMDOH".includes(kind) || kind.length !== 1) return null;
  return {
    client_id: client_id.slice(0, 24),
    foreman_uid: foreman_uid.slice(0, 40),
    lang: lang || "hi-IN",
    machine_id: machine && machine !== "-" ? machine.toUpperCase() : null,
    kind: kind as LoraReport["kind"],
    text: rest.join("|").trim().slice(0, 300),
  };
}

/** Form fields that match a LoRa kind code. */
export function loraForm(r: LoraReport): { machine_id?: string; kind?: Issue["kind"]; stopped_working?: boolean; meter_reading?: number; note?: string } {
  const f: ReturnType<typeof loraForm> = { machine_id: r.machine_id ?? undefined, note: r.text };
  if (r.kind === "S") f.stopped_working = true;
  if (r.kind === "M") f.kind = "wrong_spec";
  if (r.kind === "D") f.kind = "damage";
  if (r.kind === "H") {
    const n = Number(/\d+(?:\.\d+)?/.exec(r.text)?.[0]);
    if (Number.isFinite(n)) f.meter_reading = n;
  }
  return f;
}
