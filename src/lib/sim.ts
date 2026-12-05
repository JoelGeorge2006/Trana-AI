import type { Machine } from "./types";
import { DAY, hash, istDate, istMidnight, ms, round1 } from "./util";

/**
 * Simulated working hours for SAMPLE-SITE machines only (never used for live tags).
 * Deterministic so the sample site is reproducible and the seeded invoices line up.
 */
export function simHoursOn(m: Machine, date: string): number {
  if (!m.sim) return 0;
  const dayStart = ms(date + "T00:00:00.000Z") - 5.5 * 3_600_000;
  const hireStart = istMidnight(ms(m.on_hire_from));
  if (dayStart < hireStart) return 0;
  const lastWork = m.sim.working ? Infinity : ms(m.sim.last_worked_at);
  if (dayStart > lastWork) return 0;
  if (m.offhired_at && dayStart >= ms(m.offhired_at)) return 0;
  const dow = new Date(dayStart + 5.5 * 3_600_000).getUTCDay();
  if (dow === 0 && m.type !== "dg_set") return 0; // Sunday off except DG sets
  const jitter = ((hash(m.id + date) % 21) - 10) / 10; // ±1.0 h
  return Math.max(0, round1(m.sim.hours_per_day + jitter));
}

export function simHoursBetween(m: Machine, fromMs: number, toMs: number) {
  let total = 0;
  for (let t = istMidnight(fromMs); t < toMs; t += DAY) total += simHoursOn(m, istDate(t));
  return round1(total);
}
