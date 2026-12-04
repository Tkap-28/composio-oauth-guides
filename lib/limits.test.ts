import { afterEach, describe, expect, it } from "vitest";
import { clientIp, decide, DEFAULT_MAX_PER_DAY, maxPerDay, visitorKey } from "./limits";

const T = Date.parse("2026-12-04T15:00:00Z");
const MIN = 60_000;
const limits = { perHour: 3, perDay: 5 };

/** Run n generations for one visitor, a minute apart, carrying state forward. */
function run(n: number, visitor = "v1", start = T, state?: ReturnType<typeof decide> & { ok: true }) {
  let s = state?.state;
  let last: ReturnType<typeof decide> | undefined;
  for (let i = 0; i < n; i++) {
    last = decide(s, visitor, start + i * MIN, limits);
    if (last.ok) s = last.state;
  }
  return { last: last!, state: s };
}

describe("per-visitor limit: 3 per rolling hour", () => {
  it("allows 3, blocks the 4th with a friendly message", () => {
    const { last } = run(4);
    expect(last.ok).toBe(false);
    if (!last.ok) {
      expect(last.reason).toBe("visitor");
      expect(last.message).toMatch(/3 new guides in the last hour/);
      expect(last.retryAfterSeconds).toBe(60 * 60 - 3 * 60); // first one ages out 57 minutes later
    }
  });

  it("allows again once the oldest is more than an hour old", () => {
    const { state } = run(3);
    expect(decide(state, "v1", T + 61 * MIN, limits).ok).toBe(true);
  });

  it("counts visitors separately", () => {
    const { state } = run(3, "v1");
    expect(decide(state, "v2", T + 4 * MIN, limits).ok).toBe(true);
  });
});

describe("global daily cap", () => {
  it("blocks everyone once the day's cap is reached, until midnight UTC", () => {
    let s;
    for (const v of ["a", "b", "c", "d", "e"]) {
      const d = decide(s, v, T, limits);
      expect(d.ok).toBe(true);
      if (d.ok) s = d.state;
    }
    const blocked = decide(s, "f", T, limits);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.reason).toBe("daily");
      expect(blocked.retryAfterSeconds).toBe(9 * 60 * 60); // 15:00 -> midnight
    }
  });

  it("resets on a new UTC day", () => {
    let s;
    for (const v of ["a", "b", "c", "d", "e"]) {
      const d = decide(s, v, T, limits);
      if (d.ok) s = d.state;
    }
    expect(decide(s, "f", Date.parse("2026-12-05T00:00:01Z"), limits).ok).toBe(true);
  });

  it("a cap of 0 turns live generation off", () => {
    expect(decide(undefined, "a", T, { perHour: 3, perDay: 0 }).ok).toBe(false);
  });
});

describe("settings and privacy", () => {
  afterEach(() => delete process.env.MAX_GENERATIONS_PER_DAY);

  it("reads the daily cap from MAX_GENERATIONS_PER_DAY, ignoring junk", () => {
    expect(maxPerDay()).toBe(DEFAULT_MAX_PER_DAY);
    process.env.MAX_GENERATIONS_PER_DAY = "7";
    expect(maxPerDay()).toBe(7);
    process.env.MAX_GENERATIONS_PER_DAY = "lots";
    expect(maxPerDay()).toBe(DEFAULT_MAX_PER_DAY);
  });

  it("never stores the raw IP, and hashes differ by day", () => {
    const k = visitorKey("203.0.113.7", "2026-12-04");
    expect(k).not.toContain("203");
    expect(k).toHaveLength(24);
    expect(visitorKey("203.0.113.7", "2026-12-05")).not.toBe(k);
  });

  it("reads the visitor IP from Vercel's headers", () => {
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
