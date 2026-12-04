/**
 * Guide data model (PLAN.md §3). The schema is the product.
 *
 * Every schema here is a zod validator, so agent output and hand-written
 * library JSON can be checked at runtime. TypeScript types are derived from
 * the validators so the two can never drift apart.
 */
import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Evidence                                                            */
/* ------------------------------------------------------------------ */

export const EVIDENCE_TYPES = [
  "tested",
  "official_docs",
  "developer_reports",
  "inferred",
  "unknown",
] as const;
export const EvidenceType = z.enum(EVIDENCE_TYPES);
export type EvidenceType = z.infer<typeof EvidenceType>;

export const Evidence = z.object({
  type: EvidenceType,
  url: z.url().optional(),
  sourceTitle: z.string().optional(),
  /** ISO date, e.g. "2026-12-04" */
  checkedAt: z.iso.date(),
  /** Short paraphrase of what the source says. */
  note: z.string().optional(),
});
export type Evidence = z.infer<typeof Evidence>;

/* ------------------------------------------------------------------ */
/* Gates: things that add time or block launch                         */
/* ------------------------------------------------------------------ */

export const GATES = [
  "self_serve", // form only, no review
  "developer_account", // separate dev account / sandbox / workspace needed
  "app_review", // provider reviews the app (brand/scope verification)
  "security_assessment", // e.g. Google CASA
  "business_verification", // registered legal entity proof
  "partner_program", // application to a partner/marketplace program
  "paid_access", // paid plan or paid API tier required
  "user_cap_until_approved", // e.g. limited test users before approval
] as const;
export const Gate = z.enum(GATES);
export type Gate = z.infer<typeof Gate>;

export const MinuteRange = z
  .object({ minMinutes: z.number().min(0), maxMinutes: z.number().min(0) })
  .refine((r) => r.minMinutes <= r.maxMinutes, "minMinutes must be <= maxMinutes");
export type MinuteRange = z.infer<typeof MinuteRange>;

export const DayRange = z
  .object({
    minDays: z.number().min(0),
    maxDays: z.number().min(0),
    typicalDays: z.number().min(0).optional(),
  })
  .refine((r) => r.minDays <= r.maxDays, "minDays must be <= maxDays")
  .refine(
    (r) => r.typicalDays === undefined || (r.typicalDays >= r.minDays && r.typicalDays <= r.maxDays),
    "typicalDays must sit inside the range",
  );
export type DayRange = z.infer<typeof DayRange>;

/**
 * An app-specific time figure found by research. When present it overrides
 * the generic default for that gate (lib/gate-defaults.ts).
 */
export const GateTimeOverride = z.object({
  handsOn: MinuteRange.optional(),
  wait: DayRange.optional(),
  evidence: Evidence,
});
export type GateTimeOverride = z.infer<typeof GateTimeOverride>;

export const PathGate = z.object({
  gate: Gate,
  detail: z.string(),
  evidence: Evidence,
  /** App-specific time figure, if research found one. */
  time: GateTimeOverride.optional(),
  /**
   * true = this gate's waiting overlaps the main sequence (e.g. you can apply
   * to a partner program while building). Default false = it happens in turn.
   */
  parallel: z.boolean().optional(),
  /** For paid_access: true if paying is not enough and the provider must also approve you. */
  requiresApproval: z.boolean().optional(),
  /** For user_cap_until_approved: how many users can sign in before approval (e.g. 100 test users). */
  userCap: z.number().int().min(0).optional(),
});
export type PathGate = z.infer<typeof PathGate>;

/* ------------------------------------------------------------------ */
/* Paths: one per use case                                             */
/* ------------------------------------------------------------------ */

export const Difficulty = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);
export type Difficulty = z.infer<typeof Difficulty>;

export const Confidence = z.enum(["high", "medium", "low"]);
export type Confidence = z.infer<typeof Confidence>;

export const Path = z.object({
  id: z.string(),
  label: z.string(), // "Send email only"
  scopes: z.array(
    z.object({
      name: z.string(),
      tier: z.string(),
      why: z.string(),
      /** Broader scopes that also grant this permission (e.g. full mailbox access also allows sending). */
      satisfiedBy: z.array(z.string()).optional(),
      evidence: Evidence,
    }),
  ),
  gates: z.array(PathGate),
  /**
   * A lighter use case that still delivers part of this one's value, so the
   * developer can launch with it first (recommendation rule 4). Only paths
   * named here are ever suggested as a stand-in.
   */
  lighterAlternative: z
    .object({ pathId: z.string(), whatYouLose: z.string() }) // "Your agent can send replies but can't read incoming mail."
    .optional(),
  // Computed by code (lib/score.ts), never written by the model:
  difficulty: Difficulty.optional(),
  handsOnTime: MinuteRange.optional(),
  waitTime: DayRange.optional(),
  confidence: Confidence.optional(),
  drivers: z.array(z.object({ text: z.string(), evidence: Evidence })), // "why it takes this long"
});
export type Path = z.infer<typeof Path>;

/* ------------------------------------------------------------------ */
/* Guide                                                               */
/* ------------------------------------------------------------------ */

export const Owner = z.enum(["agent", "human", "either"]);
export type Owner = z.infer<typeof Owner>;

export const Guide = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/, "slug must be lowercase letters, numbers and dashes"),
  appName: z.string(),
  website: z.url(),
  developerDocsUrl: z.url().optional(),
  generatedAt: z.union([z.iso.date(), z.iso.datetime()]),
  status: z.enum(["agent_generated", "human_verified"]),
  oauth: z.object({
    supported: z.union([z.boolean(), z.literal("unknown")]),
    protocol: z.enum(["oauth2", "oauth1a", "other"]).optional(),
    alternatives: z.array(z.string()).optional(), // "API key", "Personal access token"
    evidence: z.array(Evidence),
  }),
  composio: z.object({
    managedOAuth: z.union([z.boolean(), z.literal("unknown")]),
    /** Scopes Composio's managed app requests. Absent = we don't know, so we can't claim it covers a path. */
    managedScopes: z.array(z.string()).optional(),
    whenToBringYourOwn: z.array(z.string()),
    evidence: z.array(Evidence),
  }),
  /**
   * An internal / workspace-only app type that skips review (e.g. Google
   * Workspace "Internal" user type). Used by recommendation rule 3.
   */
  internalApp: z
    .object({
      available: z.union([z.boolean(), z.literal("unknown")]),
      label: z.string(), // "Google Workspace Internal app"
      detail: z.string(), // conditions, e.g. "only users in your Workspace organization"
      evidence: Evidence,
    })
    .optional(),
  paths: z.array(Path).min(1).max(3), // one per use case
  prerequisites: z.array(z.object({ text: z.string(), kind: z.string(), evidence: Evidence })),
  steps: z.array(
    z.object({
      n: z.number().int().min(1),
      title: z.string(),
      detail: z.string(),
      owner: Owner,
      agentHelp: z.string().optional(), // what the agent can pre-fill or draft
      formValues: z
        .array(
          z.object({
            field: z.string(),
            value: z.string(),
            /** Only show this value for these paths (e.g. the scope for one use case). Absent = all paths. */
            pathIds: z.array(z.string()).optional(),
          }),
        )
        .optional(),
      url: z.url().optional(),
      estMinutes: z.number().min(0).optional(),
      pathIds: z.array(z.string()),
      evidence: Evidence,
    }),
  ),
  risks: z.array(z.object({ risk: z.string(), mitigation: z.string(), evidence: Evidence })),
  unknowns: z.array(
    z.object({ question: z.string(), whyItMatters: z.string(), evidence: Evidence }),
  ),
  supportEmailDraft: z
    .object({ channel: z.string(), subject: z.string(), body: z.string() })
    .optional(),
  probes: z.array(z.object({ check: z.string(), result: z.string(), at: z.string() })), // live checks actually run
  /** What the developer said their agent should do, if they described it (live generation). */
  task: z.string().optional(),
  /** Result of the separate fact-checking pass (live generation). */
  verification: z
    .object({
      checkedClaims: z.number().int().min(0),
      supported: z.number().int().min(0),
      partly: z.number().int().min(0).optional(),
      downgraded: z.number().int().min(0),
      couldNotCheck: z.number().int().min(0),
      at: z.string(),
    })
    .optional(),
  /** How this guide was generated: model, time and estimated cost (live generation). */
  generation: z
    .object({
      model: z.string(),
      durationSeconds: z.number().min(0),
      estimatedCostUsd: z.number().min(0),
      webSearches: z.number().int().min(0),
      webFetches: z.number().int().min(0),
    })
    .optional(),
  sources: z.array(
    z.object({ url: z.url(), title: z.string(), checkedAt: z.iso.date(), type: EvidenceType }),
  ),
});
export type Guide = z.infer<typeof Guide>;

/* ------------------------------------------------------------------ */
/* Verification log (/data/verification-log.json → /evidence page)     */
/* ------------------------------------------------------------------ */

export const VerificationEntry = z.object({
  id: z.string(),
  app: z.string(),
  claim: z.string(), // the claim being checked
  agentSaid: z.string(), // what the agent / hypothesis / secondary source said
  found: z.string(), // what we found in the real source or setup attempt
  method: z.enum(["source_check", "setup_attempt"]),
  source: z.object({ url: z.url().optional(), title: z.string() }),
  outcome: z.enum(["confirmed", "corrected", "could_not_verify"]),
  actionTaken: z.string(), // what changed in the guide or the agent because of it
  checkedAt: z.iso.date(),
});
export type VerificationEntry = z.infer<typeof VerificationEntry>;
export const VerificationLog = z.array(VerificationEntry);

/* ------------------------------------------------------------------ */
/* Intake and recommendation                                           */
/* ------------------------------------------------------------------ */

export const Intake = z.object({
  pathId: z.string(), // what the agent needs to do
  audience: z.enum(["own_team", "customers_employees", "public"]),
  launchUsers: z.enum(["under_100", "100_to_1000", "over_1000"]),
  deadline: z.enum(["this_week", "this_month", "flexible"]),
  hasRegisteredCompany: z.boolean(),
  needsOwnBrandOnConsent: z.boolean(),
});
export type Intake = z.infer<typeof Intake>;

export const Recommendation = z.object({
  headline: z.string(), // one sentence a developer can act on
  stages: z.array(
    z.object({
      when: z.enum(["now", "in_parallel", "later"]),
      action: z.string(),
      trigger: z.string().optional(), // for "later": "when a customer needs read access"
      owner: Owner,
      evidence: Evidence,
    }),
  ),
  why: z.array(z.object({ text: z.string(), evidence: Evidence })),
  alternativesConsidered: z.array(z.object({ option: z.string(), whyNot: z.string() })),
  whatWouldChangeThis: z.array(z.string()),
  blockers: z.array(z.string()), // shown first if non-empty
  confidence: Confidence,
  developerReports: z
    .object({ summary: z.string(), sampleSize: z.number().int().min(0), window: z.string() })
    .optional(),
});
export type Recommendation = z.infer<typeof Recommendation>;
