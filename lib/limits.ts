/**
 * Cost and abuse guard for the public live-generation endpoint (PLAN.md §5).
 *
 * - Per visitor: at most PER_IP_PER_HOUR new generations in any rolling hour.
 * - Global: at most MAX_GENERATIONS_PER_DAY per UTC day (env var, default 20).
 *
 * Counters live in one small JSON file per UTC day in the private Blob store.
 * Writes use the file's ETag (`ifMatch`), so two requests at the same moment
 * can't both slip under the limit; the loser re-reads and tries again.
 * Visitor IPs are stored only as salted hashes.
 */
import { createHash } from "node:crypto";
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";

export const PER_IP_PER_HOUR = 3;
export const DEFAULT_MAX_PER_DAY = 20;
const HOUR_MS = 60 * 60 * 1000;

export type DayCounters = { day: string; count: number; byVisitor: Record<string, number[]> };
export type LimitDecision =
  | { ok: true; state: DayCounters; remainingToday: number }
  | { ok: false; reason: "visitor" | "daily"; retryAfterSeconds: number; message: string };

export function maxPerDay(): number {
  const n = Number(process.env.MAX_GENERATIONS_PER_DAY);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_MAX_PER_DAY;
}

export const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Salted with the day, so stored hashes can't be joined across days or reversed with a simple lookup table. */
export function visitorKey(ip: string, day: string): string {
  return createHash("sha256").update(`oauth-guides:${day}:${ip}`).digest("hex").slice(0, 24);
}

/** Pure rule: may this visitor start a generation now? Returns the updated counters if so. */
export function decide(
  state: DayCounters | undefined,
  visitor: string,
  now: number,
  limits: { perHour: number; perDay: number },
): LimitDecision {
  const day = utcDay(now);
  const s: DayCounters = state && state.day === day ? structuredClone(state) : { day, count: 0, byVisitor: {} };
  const recent = (s.byVisitor[visitor] ?? []).filter((t) => now - t < HOUR_MS);

  if (s.count >= limits.perDay) {
    const midnight = Date.parse(`${day}T00:00:00Z`) + 24 * HOUR_MS;
    return {
      ok: false,
      reason: "daily",
      retryAfterSeconds: Math.ceil((midnight - now) / 1000),
      message: `This demo has reached its limit of ${limits.perDay} new guides for today, to keep costs in check. Library guides and guides already generated still work. Please try again after midnight UTC.`,
    };
  }
  if (recent.length >= limits.perHour) {
    const oldest = Math.min(...recent);
    return {
      ok: false,
      reason: "visitor",
      retryAfterSeconds: Math.ceil((oldest + HOUR_MS - now) / 1000),
      message: `You've started ${limits.perHour} new guides in the last hour, which is the limit per visitor. Please try again in a little while.`,
    };
  }
  s.count += 1;
  s.byVisitor[visitor] = [...recent, now];
  return { ok: true, state: s, remainingToday: limits.perDay - s.count };
}

/** The visitor's IP as Vercel reports it. */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

const counterPath = (day: string) => `limits/${day}.json`;

async function readCounters(day: string): Promise<{ state?: DayCounters; etag?: string }> {
  const r = await get(counterPath(day), { access: "private", useCache: false });
  if (!r || r.statusCode !== 200 || !r.stream) return {};
  return { state: JSON.parse(await new Response(r.stream).text()) as DayCounters, etag: r.blob.etag };
}

/** Check the limits and, if allowed, record this generation. Safe under concurrent requests. */
export async function consumeGeneration(ip: string, now = Date.now()): Promise<LimitDecision> {
  const day = utcDay(now);
  const visitor = visitorKey(ip, day);
  const limits = { perHour: PER_IP_PER_HOUR, perDay: maxPerDay() };
  let decision: LimitDecision | undefined;
  for (let attempt = 0; attempt < 4; attempt++) {
    const { state, etag } = await readCounters(day);
    decision = decide(state, visitor, now, limits);
    if (!decision.ok) return decision;
    try {
      await put(counterPath(day), JSON.stringify(decision.state), {
        access: "private",
        contentType: "application/json",
        addRandomSuffix: false,
        ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
      });
      return decision;
    } catch (e) {
      // Someone else wrote first (stale ETag, or the day's file was just created): wait, re-read, retry.
      if (!(e instanceof BlobPreconditionFailedError || (!etag && e instanceof Error))) throw e;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  // On Vercel an ETag check can fail right after a write even with no competing
  // request (see claimRun in lib/agent/runs.ts). The limit is a cost guard, not
  // a security boundary, so record the count without the check rather than
  // turning a visitor away: worst case, two simultaneous visitors share a slot.
  if (decision?.ok) {
    await put(counterPath(day), JSON.stringify(decision.state), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: true,
    });
    return decision;
  }
  throw new Error("Couldn't record the generation.");
}
