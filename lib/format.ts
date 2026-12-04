/** Plain-language formatting for time ranges. Pure functions, no I/O. */
import type { DayRange, MinuteRange } from "./schema";

function range(min: number, max: number, unit: string): string {
  if (min === max) return `${min} ${min === 1 ? unit : unit + "s"}`;
  return `${min}–${max} ${unit}s`;
}

/** 0 → "no wait"; 3–5 → "3–5 days"; 14–28 → "2–4 weeks"; 30–90 → "1–3 months". */
export function formatDays(r: Pick<DayRange, "minDays" | "maxDays">): string {
  const { minDays: min, maxDays: max } = r;
  if (max === 0) return "no wait";
  if (max < 14) return range(min, max, "day");
  if (max < 60) {
    const lo = Math.round(min / 7);
    return lo === 0
      ? `${min} day${min === 1 ? "" : "s"} – ${Math.round(max / 7)} weeks`
      : range(lo, Math.round(max / 7), "week");
  }
  const lo = Math.round(min / 30);
  if (lo === 0) {
    const loText = min < 14 ? `${min} day${min === 1 ? "" : "s"}` : `${Math.round(min / 7)} weeks`;
    return `${loText} – ${Math.round(max / 30)} months`;
  }
  return range(lo, Math.round(max / 30), "month");
}

/** 5–15 → "5–15 min"; 60–240 → "1–4 hours". */
export function formatMinutes(r: MinuteRange): string {
  const { minMinutes: min, maxMinutes: max } = r;
  if (max < 60) return min === max ? `${min} min` : `${min}–${max} min`;
  // nearest half hour for short ranges, whole hours once it's 10+ hours
  const h = (m: number) => (max >= 600 ? Math.round(m / 60) : Math.round((m / 60) * 2) / 2);
  if (min < 60) return `${min} min – ${h(max)} hour${h(max) === 1 ? "" : "s"}`;
  return range(h(min), h(max), "hour");
}
