/**
 * Deterministic scoring (PLAN.md §4). The model extracts gates; this file
 * turns them into difficulty, time ranges and confidence. Same input, same
 * output, every time.
 */
import { GATE_DEFAULTS, PAID_ACCESS_SELF_SERVE_LEVEL } from "./gate-defaults";
import type {
  Confidence,
  DayRange,
  Difficulty,
  EvidenceType,
  Guide,
  MinuteRange,
  Path,
  PathGate,
} from "./schema";

export type GateBreakdown = {
  gate: PathGate["gate"];
  level: Difficulty;
  handsOn: MinuteRange;
  wait: Required<DayRange>;
  /** Where the time figure came from. */
  timeSource: "app_specific" | "default";
  timeEvidenceType: EvidenceType;
  parallel: boolean;
};

export type PathScore = {
  difficulty?: Difficulty;
  handsOnTime?: MinuteRange;
  waitTime?: Required<DayRange>;
  confidence: Confidence;
  /** Plain-language reasons for the confidence level, for display and debugging. */
  confidenceReasons: string[];
  breakdown: GateBreakdown[];
};

const STRONG: EvidenceType[] = ["tested", "official_docs"];
const WEAK: EvidenceType[] = ["inferred", "unknown"];

/** Difficulty level a single gate triggers. */
export function gateLevel(g: PathGate): Difficulty {
  if (g.gate === "paid_access" && !g.requiresApproval) return PAID_ACCESS_SELF_SERVE_LEVEL;
  return GATE_DEFAULTS[g.gate].level;
}

function typical(r: DayRange): number {
  return r.typicalDays ?? Math.round((r.minDays + r.maxDays) / 2);
}

/**
 * A paid tier the provider must also approve (e.g. an enterprise contract) is
 * an approval with an unknown timeline, not "pay and go": without a figure
 * for this app, use the same generic estimate as a partner program.
 * (Found on X: likes/follows needed an Enterprise contract but showed "no wait".)
 */
function defaultsFor(g: PathGate) {
  if (g.gate === "paid_access" && g.requiresApproval)
    return { ...GATE_DEFAULTS.paid_access, wait: GATE_DEFAULTS.partner_program.wait, evidence: GATE_DEFAULTS.partner_program.evidence };
  return GATE_DEFAULTS[g.gate];
}

function breakdownFor(g: PathGate): GateBreakdown {
  const d = defaultsFor(g);
  const handsOn = g.time?.handsOn ?? d.handsOn;
  const waitRange = g.time?.wait ?? d.wait;
  // The time is app-specific only if the override actually supplied a figure.
  const appSpecific = Boolean(g.time && (g.time.handsOn || g.time.wait));
  return {
    gate: g.gate,
    level: gateLevel(g),
    handsOn,
    wait: { minDays: waitRange.minDays, maxDays: waitRange.maxDays, typicalDays: typical(waitRange) },
    timeSource: appSpecific ? "app_specific" : "default",
    timeEvidenceType: appSpecific ? g.time!.evidence.type : d.evidence.type,
    parallel: Boolean(g.parallel),
  };
}

/**
 * Total wait: gates that happen in turn add up; a gate marked `parallel`
 * overlaps that chain, so the total is whichever is longer.
 */
function totalWait(parts: GateBreakdown[]): Required<DayRange> {
  const seq = parts.filter((p) => !p.parallel);
  const par = parts.filter((p) => p.parallel);
  const sum = (k: keyof Required<DayRange>) => seq.reduce((n, p) => n + p.wait[k], 0);
  const longest = (k: keyof Required<DayRange>) => par.reduce((n, p) => Math.max(n, p.wait[k]), 0);
  const pick = (k: keyof Required<DayRange>) => Math.max(sum(k), longest(k));
  return { minDays: pick("minDays"), maxDays: pick("maxDays"), typicalDays: pick("typicalDays") };
}

function confidenceFor(path: Path, parts: GateBreakdown[]): { confidence: Confidence; reasons: string[] } {
  if (path.gates.length === 0) {
    return { confidence: "low", reasons: ["No gates were found for this path."] };
  }

  const low: string[] = [];
  for (const g of path.gates) {
    if (WEAK.includes(g.evidence.type)) low.push(`The "${g.gate}" gate is ${g.evidence.type}, not confirmed.`);
    // An unconfirmed "no wait" on a gate that never waits (a form, a sign-up) changes nothing,
    // so it shouldn't drag confidence down (found on the GitHub run: every path showed "low").
    const zeroOnZero = g.time?.wait?.maxDays === 0 && GATE_DEFAULTS[g.gate].wait.maxDays === 0;
    if (g.time && WEAK.includes(g.time.evidence.type) && !zeroOnZero)
      low.push(`The time figure for "${g.gate}" is ${g.time.evidence.type}.`);
  }
  if (low.length) return { confidence: "low", reasons: low };

  const medium: string[] = [];
  for (const p of parts) {
    if (p.timeSource === "app_specific" && p.timeEvidenceType === "developer_reports")
      medium.push(`The time for "${p.gate}" rests on developer reports.`);
    if (p.timeSource === "default" && p.wait.maxDays > 0)
      medium.push(`The wait for "${p.gate}" uses our generic estimate, not a figure for this app.`);
  }
  const strong = path.gates.filter((g) => STRONG.includes(g.evidence.type)).length;
  if (strong * 2 <= path.gates.length)
    medium.push(`Only ${strong} of ${path.gates.length} gates are backed by official docs or our own tests.`);
  if (medium.length) return { confidence: "medium", reasons: medium };

  return {
    confidence: "high",
    reasons: ["Every gate and time figure is backed by official docs or our own tests."],
  };
}

export function scorePath(path: Path): PathScore {
  const breakdown = path.gates.map(breakdownFor);
  const { confidence, reasons } = confidenceFor(path, breakdown);
  if (breakdown.length === 0) return { confidence, confidenceReasons: reasons, breakdown };

  const difficulty = breakdown.reduce<Difficulty>((m, p) => (p.level > m ? p.level : m), 1);
  const handsOnTime = {
    minMinutes: breakdown.reduce((n, p) => n + p.handsOn.minMinutes, 0),
    maxMinutes: breakdown.reduce((n, p) => n + p.handsOn.maxMinutes, 0),
  };
  return {
    difficulty,
    handsOnTime,
    waitTime: totalWait(breakdown),
    confidence,
    confidenceReasons: reasons,
    breakdown,
  };
}

/** Returns a copy of the path with the computed fields filled in (any model-written values are replaced). */
export function applyScore(path: Path): Path {
  const s = scorePath(path);
  return {
    ...path,
    difficulty: s.difficulty,
    handsOnTime: s.handsOnTime,
    waitTime: s.waitTime,
    confidence: s.confidence,
  };
}

export function scoreGuide(guide: Guide): Guide {
  return { ...guide, paths: guide.paths.map(applyScore) };
}

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  1: "Instant",
  2: "Account setup",
  3: "Light review",
  4: "Heavy review",
  5: "Gated access",
};
