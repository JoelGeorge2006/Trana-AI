export const DAY = 86_400_000;
const IST_OFFSET = 5.5 * 3_600_000;

export const iso = (ms: number) => new Date(ms).toISOString();
export const ms = (s: string) => new Date(s).getTime();
export const addDays = (s: string | number, d: number) => iso((typeof s === "number" ? s : ms(s)) + d * DAY);

/** Calendar date in IST (YYYY-MM-DD) */
export const istDate = (t: number | string) =>
  new Date((typeof t === "number" ? t : ms(t)) + IST_OFFSET).toISOString().slice(0, 10);

/** Midnight IST (as epoch ms) of the IST day containing t */
export const istMidnight = (t: number) => ms(istDate(t) + "T00:00:00.000Z") - IST_OFFSET;

export const fmtDate = (s: string | number) =>
  new Date(typeof s === "number" ? s : ms(s)).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });

export const fmtDateTime = (s: string | number) =>
  new Date(typeof s === "number" ? s : ms(s)).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

export const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
export const inrRange = (lo: number, hi: number) =>
  Math.round(lo) === Math.round(hi) ? inr(lo) : `${inr(lo)}–${inr(hi).slice(1)}`;

export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

export function uid(prefix = "") {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Ray-casting point-in-polygon. Points are [lat, lon]. */
export function inPolygon(lat: number, lon: number, poly: [number, number][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [yi, xi] = poly[i];
    const [yj, xj] = poly[j];
    const hit = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

/** Indian compact money for tight spaces: ₹48,409 · ₹1.97 L · ₹1.97–3.30 L */
export const inrCompact = (n: number) => (Math.abs(n) >= 1e5 ? `₹${(n / 1e5).toFixed(2)} L` : inr(n));
export const inrRangeCompact = (lo: number, hi: number) =>
  hi >= 1e5 ? (Math.round(lo / 1e3) === Math.round(hi / 1e3) ? inrCompact(hi) : `₹${(lo / 1e5).toFixed(2)}–${(hi / 1e5).toFixed(2)} L`) : inrRange(lo, hi);
