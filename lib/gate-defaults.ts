/**
 * Generic default time per gate (PLAN.md §4).
 *
 * These are used only when research has NOT found an app-specific figure for
 * a gate. They are deliberately labelled `inferred`: they are our rough
 * cross-provider estimates, not facts about any one provider. When a guide
 * relies on one of these for a gate that involves waiting, scoring caps the
 * path's confidence at "medium" (see lib/score.ts).
 *
 * Override per app by setting `time` on the gate in the guide JSON, with evidence.
 */
import type { DayRange, Evidence, Gate, MinuteRange } from "./schema";

export type GateDefault = {
  label: string;
  /** Difficulty level this gate triggers (PLAN.md §4 table). */
  level: 1 | 2 | 3 | 4 | 5;
  handsOn: MinuteRange;
  wait: DayRange;
  evidence: Evidence;
};

const CHECKED = "2026-12-04";

const inferred = (note: string): Evidence => ({ type: "inferred", checkedAt: CHECKED, note });

export const GATE_DEFAULTS: Record<Gate, GateDefault> = {
  self_serve: {
    label: "Self-serve form",
    level: 1,
    handsOn: { minMinutes: 5, maxMinutes: 15 },
    wait: { minDays: 0, maxDays: 0, typicalDays: 0 },
    evidence: inferred("Typical OAuth app registration form: name, redirect URI, scopes. No review."),
  },
  developer_account: {
    label: "Developer account",
    level: 2,
    handsOn: { minMinutes: 10, maxMinutes: 30 },
    // No wait by default: signing up is instant (an email confirmation takes minutes, not days).
    // A provider that reviews developer accounts should say so, and research sets the figure.
    wait: { minDays: 0, maxDays: 0, typicalDays: 0 },
    evidence: inferred("Creating a separate developer account, sandbox or workspace is usually instant; an email confirmation takes minutes."),
  },
  app_review: {
    label: "App review",
    level: 3,
    handsOn: { minMinutes: 60, maxMinutes: 240 },
    wait: { minDays: 3, maxDays: 30, typicalDays: 7 },
    evidence: inferred("Generic estimate for a provider reviewing branding, privacy policy and scope justification. Varies widely by provider."),
  },
  user_cap_until_approved: {
    label: "User cap until approved",
    level: 3,
    handsOn: { minMinutes: 5, maxMinutes: 15 },
    wait: { minDays: 0, maxDays: 0, typicalDays: 0 },
    evidence: inferred("Adding test users is quick; the cost is a limit on who can sign in, not waiting time."),
  },
  security_assessment: {
    label: "Security assessment",
    level: 4,
    handsOn: { minMinutes: 480, maxMinutes: 2400 },
    wait: { minDays: 30, maxDays: 90, typicalDays: 45 },
    evidence: inferred("Generic estimate for a third-party security assessment: questionnaires, scans, fixes and re-scans. Usually paid."),
  },
  business_verification: {
    label: "Business verification",
    level: 4,
    handsOn: { minMinutes: 30, maxMinutes: 90 },
    wait: { minDays: 2, maxDays: 14, typicalDays: 5 },
    evidence: inferred("Generic estimate for submitting company registration documents and waiting for a check."),
  },
  partner_program: {
    label: "Partner program",
    level: 5,
    handsOn: { minMinutes: 60, maxMinutes: 240 },
    wait: { minDays: 14, maxDays: 180, typicalDays: 60 },
    evidence: inferred("Partner or marketplace applications are often discretionary with no published timeline; this range is a wide guess."),
  },
  paid_access: {
    label: "Paid access",
    level: 5, // only when the gate says requiresApproval; otherwise see PAID_ACCESS_SELF_SERVE_LEVEL
    handsOn: { minMinutes: 10, maxMinutes: 30 },
    wait: { minDays: 0, maxDays: 0, typicalDays: 0 },
    evidence: inferred("Paying for a plan or API tier is usually instant; approval-gated tiers are handled by the requiresApproval flag."),
  },
};

/**
 * paid_access without an approval step is a money problem, not a waiting
 * problem: you pay and go. We score it like account setup (level 2) and the
 * recommendation rules list it as a blocker instead.
 */
export const PAID_ACCESS_SELF_SERVE_LEVEL = 2 as const;
