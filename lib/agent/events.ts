/** Progress events the agent emits; the /generate page renders them live. */

export const STAGES = ["resolve", "probe", "research", "verify", "save"] as const;
export type Stage = (typeof STAGES)[number];

export type AgentEvent =
  | { type: "stage"; stage: Stage; status: "start" | "done" | "error"; detail?: string }
  | { type: "search"; stage: Stage; query: string }
  | { type: "fetch"; stage: Stage; url: string }
  | { type: "probe"; check: string; result: string }
  | { type: "note"; stage: Stage; text: string }
  | { type: "cost"; stage: Stage; estimatedCostUsd: number };

export type Emit = (event: AgentEvent) => void;

/** An error safe to show to the developer (no internals, no keys). */
export class AgentError extends Error {
  constructor(
    message: string,
    readonly stage: Stage,
    /** The stage hit its time limit (callers may fall back to a partial result). */
    readonly timedOut = false,
  ) {
    super(message);
    this.name = "AgentError";
  }
}
