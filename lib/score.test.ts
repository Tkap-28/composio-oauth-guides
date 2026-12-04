import { describe, expect, it } from "vitest";
import { GATE_DEFAULTS } from "./gate-defaults";
import { Path as PathSchema, type Evidence, type Path, type PathGate } from "./schema";
import { applyScore, gateLevel, scorePath } from "./score";

const ev = (type: Evidence["type"] = "official_docs"): Evidence => ({
  type,
  checkedAt: "2026-12-04",
  url: "https://example.com/docs",
});

const gate = (g: PathGate["gate"], extra: Partial<PathGate> = {}): PathGate => ({
  gate: g,
  detail: `${g} detail`,
  evidence: ev(),
  ...extra,
});

const path = (gates: PathGate[]): Path => ({
  id: "p",
  label: "Test path",
  scopes: [],
  gates,
  drivers: [],
});

describe("difficulty = the hardest gate on the path", () => {
  it.each([
    [["self_serve"], 1],
    [["self_serve", "developer_account"], 2],
    [["developer_account", "app_review"], 3],
    [["user_cap_until_approved"], 3],
    [["app_review", "security_assessment"], 4],
    [["business_verification"], 4],
    [["self_serve", "partner_program"], 5],
  ] as const)("%j -> level %i", (gates, level) => {
    expect(scorePath(path(gates.map((g) => gate(g)))).difficulty).toBe(level);
  });

  it("paid_access is level 5 only when the provider must also approve you", () => {
    expect(gateLevel(gate("paid_access", { requiresApproval: true }))).toBe(5);
    expect(gateLevel(gate("paid_access"))).toBe(2);
  });

  it("an approval-gated paid tier with no figure gets the partner-program estimate, not 'no wait'", () => {
    const s = scorePath(path([gate("paid_access", { requiresApproval: true })]));
    expect(s.waitTime).toEqual(GATE_DEFAULTS.partner_program.wait);
    expect(s.confidence).toBe("medium"); // rests on our generic estimate
    expect(scorePath(path([gate("paid_access")])).waitTime?.maxDays).toBe(0); // just paying: no wait
  });

  it("a path with no gates has no difficulty and low confidence", () => {
    const s = scorePath(path([]));
    expect(s.difficulty).toBeUndefined();
    expect(s.handsOnTime).toBeUndefined();
    expect(s.waitTime).toBeUndefined();
    expect(s.confidence).toBe("low");
  });
});

describe("time", () => {
  it("uses the generic default when there is no app-specific figure", () => {
    const s = scorePath(path([gate("app_review")]));
    expect(s.handsOnTime).toEqual(GATE_DEFAULTS.app_review.handsOn);
    expect(s.waitTime).toEqual(GATE_DEFAULTS.app_review.wait);
    expect(s.breakdown[0].timeSource).toBe("default");
  });

  it("an app-specific figure with evidence overrides the default", () => {
    const s = scorePath(
      path([
        gate("app_review", {
          time: { wait: { minDays: 3, maxDays: 5 }, evidence: ev("official_docs") },
        }),
      ]),
    );
    expect(s.waitTime).toEqual({ minDays: 3, maxDays: 5, typicalDays: 4 });
    // hands-on time was not overridden, so it still comes from the default
    expect(s.handsOnTime).toEqual(GATE_DEFAULTS.app_review.handsOn);
    expect(s.breakdown[0].timeSource).toBe("app_specific");
  });

  it("an override with no figures in it counts as default, not app-specific", () => {
    const s = scorePath(path([gate("app_review", { time: { evidence: ev("official_docs") } })]));
    expect(s.breakdown[0].timeSource).toBe("default");
  });

  it("hands-on time adds up across all gates", () => {
    const s = scorePath(path([gate("self_serve"), gate("developer_account")]));
    expect(s.handsOnTime).toEqual({ minMinutes: 5 + 10, maxMinutes: 15 + 30 });
  });

  it("waits that happen in turn add up", () => {
    const s = scorePath(
      path([
        gate("app_review", { time: { wait: { minDays: 3, maxDays: 5, typicalDays: 4 }, evidence: ev() } }),
        gate("security_assessment", {
          time: { wait: { minDays: 20, maxDays: 60, typicalDays: 30 }, evidence: ev() },
        }),
      ]),
    );
    expect(s.waitTime).toEqual({ minDays: 23, maxDays: 65, typicalDays: 34 });
  });

  it("a parallel gate overlaps the chain: total is whichever is longer", () => {
    const review = gate("app_review", {
      time: { wait: { minDays: 3, maxDays: 5, typicalDays: 4 }, evidence: ev() },
    });
    const shortParallel = gate("business_verification", {
      parallel: true,
      time: { wait: { minDays: 1, maxDays: 10, typicalDays: 2 }, evidence: ev() },
    });
    expect(scorePath(path([review, shortParallel])).waitTime).toEqual({
      minDays: 3,
      maxDays: 10,
      typicalDays: 4,
    });
  });
});

describe("confidence", () => {
  const instant = (type: Evidence["type"] = "official_docs") =>
    gate("self_serve", { evidence: ev(type) });

  it("high when every gate is backed by docs or tests and no wait uses a generic estimate", () => {
    expect(scorePath(path([instant(), instant("tested")])).confidence).toBe("high");
  });

  it("low if any gate is inferred or unknown", () => {
    expect(scorePath(path([instant(), instant("inferred")])).confidence).toBe("low");
    expect(scorePath(path([instant(), instant("unknown")])).confidence).toBe("low");
  });

  it("low if an app-specific time figure is itself inferred", () => {
    const g = gate("app_review", { time: { wait: { minDays: 1, maxDays: 2 }, evidence: ev("inferred") } });
    expect(scorePath(path([g])).confidence).toBe("low");
  });

  it("an inferred 'no wait' on a gate that never waits doesn't lower confidence", () => {
    const g = gate("self_serve", { time: { wait: { minDays: 0, maxDays: 0 }, evidence: ev("inferred") } });
    expect(scorePath(path([g])).confidence).toBe("high");
    // ...but an inferred "no wait" on a gate that normally waits (a review) still does
    const r = gate("app_review", { time: { wait: { minDays: 0, maxDays: 0 }, evidence: ev("inferred") } });
    expect(scorePath(path([r])).confidence).toBe("low");
  });

  it("medium if a time figure rests on developer reports (never higher)", () => {
    const g = gate("app_review", {
      time: { wait: { minDays: 7, maxDays: 28 }, evidence: ev("developer_reports") },
    });
    expect(scorePath(path([g])).confidence).toBe("medium");
  });

  it("medium if a waiting gate relies on our generic estimate", () => {
    const s = scorePath(path([gate("app_review")]));
    expect(s.confidence).toBe("medium");
    expect(s.confidenceReasons.join(" ")).toMatch(/generic estimate/);
  });

  it("medium if only half the gates are backed by docs or tests", () => {
    expect(scorePath(path([instant(), instant("developer_reports")])).confidence).toBe("medium");
  });
});

describe("applyScore", () => {
  it("replaces any model-written computed fields and still passes the schema", () => {
    const p: Path = { ...path([gate("self_serve")]), difficulty: 5, confidence: "high" };
    const scored = applyScore(p);
    expect(scored.difficulty).toBe(1);
    expect(PathSchema.safeParse(scored).success).toBe(true);
  });

  it("is deterministic", () => {
    const p = path([gate("app_review"), gate("security_assessment", { parallel: true })]);
    expect(scorePath(p)).toEqual(scorePath(p));
  });
});
