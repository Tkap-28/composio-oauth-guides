/**
 * What each live-generation request does. The API routes are thin wrappers:
 *   start    → limit check, identify the app, create a run   (AI, ~5-30 s)
 *   probe    → live checks                                   (free, ~5 s)
 *   research → research the provider                         (AI, ~2-4 min)
 *   finish   → fact-check, score, save the guide             (AI, ~1 min)
 */
import { z } from "zod";
import { findReusable, slugify } from "../guides";
import { LIBRARY_SLUGS } from "../library";
import type { Guide } from "../schema";
import { clientIp, consumeGeneration } from "../limits";
import { saveGuide } from "../storage";
import { addUsage, emptyUsage, estimateCostUsd } from "./claude";
import { AgentError, type Emit, type Stage } from "./events";
import { assembleGuide, runProbes } from "./pipeline";
import { research } from "./research";
import { resolveApp } from "./resolve";
import { claimRun, createRun, saveRun, type RunState, type RunStatus } from "./runs";
import { verify } from "./verify";

export const StartInput = z.object({
  app: z.string().trim().min(1).max(100),
  task: z.string().trim().max(300).optional(),
  regenerate: z.boolean().optional(),
});

export async function startStage(body: unknown, headers: Headers, emit: Emit): Promise<Record<string, unknown>> {
  const parsed = StartInput.safeParse(body);
  if (!parsed.success) throw new AgentError("Please enter an app name (up to 100 characters).", "resolve");
  const { app, regenerate } = parsed.data;
  const task = parsed.data.task || undefined;

  // Already have it? Check before spending anything. Library guides are never
  // regenerated: a generated copy would be hidden behind the library one anyway.
  const reusable = (g: Guide, extra: Record<string, unknown> = {}) => ({
    outcome: "cached",
    slug: g.slug,
    appName: g.appName,
    generatedAt: g.generatedAt,
    status: g.status,
    library: LIBRARY_SLUGS.includes(g.slug),
    ...extra,
  });
  const naive = slugify(app);
  if (!regenerate || LIBRARY_SLUGS.includes(naive)) {
    const cached = await findReusable(naive, task);
    if (cached) return reusable(cached);
  }

  const limit = await consumeGeneration(clientIp(headers));
  if (!limit.ok) return { outcome: "limited", message: limit.message, retryAfterSeconds: limit.retryAfterSeconds };

  const startedAt = Date.now();
  emit({ type: "stage", stage: "resolve", status: "start" });
  const { resolved, usage } = await resolveApp({ app, task }, emit);
  emit({ type: "stage", stage: "resolve", status: "done", detail: resolved.note });
  const costUsd = estimateCostUsd(usage);

  if (resolved.status !== "found")
    return { outcome: resolved.status, note: resolved.note, candidates: resolved.candidates, costUsd };

  if (!regenerate || LIBRARY_SLUGS.includes(resolved.slug)) {
    const cached = await findReusable(resolved.slug, task);
    if (cached) return reusable(cached, { costUsd });
  }

  const run = await createRun({ app, task }, resolved, addUsage(emptyUsage(), usage), startedAt);
  return { outcome: "run", runId: run.id, appName: resolved.appName, slug: resolved.slug, costUsd };
}

/** Claim the run for one stage, do the work, save; on failure mark the run failed. */
async function advance(
  runId: unknown,
  stage: Stage,
  from: RunStatus,
  during: RunStatus,
  emit: Emit,
  work: (run: RunState) => Promise<RunState>,
): Promise<Record<string, unknown>> {
  const run = await claimRun(runId, from, during);
  emit({ type: "stage", stage, status: "start" });
  try {
    const next = await work(run);
    await saveRun(next);
    emit({ type: "stage", stage, status: "done" });
    return { outcome: next.status, costUsd: estimateCostUsd(next.usage), slug: next.slug };
  } catch (e) {
    const message = e instanceof AgentError ? e.message : "Unexpected error";
    await saveRun({ ...run, status: "failed", error: message });
    emit({ type: "stage", stage, status: "error", detail: message });
    throw e;
  }
}

const runIdOf = (body: unknown) => (body as { runId?: unknown } | null)?.runId;

export const probeStage = (body: unknown, emit: Emit) =>
  advance(runIdOf(body), "probe", "resolved", "probing", emit, async (run) => ({
    ...run,
    // runProbes announces its own stage start/done; advance() already does, so pass everything else through live.
    probes: await runProbes(run.resolved, (e) => e.type !== "stage" && emit(e)),
    status: "probed",
  }));

export const researchStage = (body: unknown, emit: Emit) =>
  advance(runIdOf(body), "research", "probed", "researching", emit, async (run) => {
    const { draft, usage } = await research(
      { resolved: run.resolved, composio: run.probes!.composio, probes: run.probes!.probes, task: run.input.task },
      emit,
    );
    return { ...run, draft, usage: addUsage(run.usage, usage), status: "researched" };
  });

export const finishStage = (body: unknown, emit: Emit) =>
  advance(runIdOf(body), "verify", "researched", "finishing", emit, async (run) => {
    const v = await verify(run.draft!, emit);
    const usage = v.usage ? addUsage(run.usage, v.usage) : run.usage;
    emit({
      type: "note",
      stage: "verify",
      text: `Checked ${v.summary.checkedClaims} claims: ${v.summary.supported} supported, ${v.summary.partly} partly, ${v.summary.downgraded} downgraded.`,
    });
    const guide = assembleGuide({
      resolved: run.resolved,
      draft: v.draft,
      probes: run.probes!,
      task: run.input.task,
      verification: v.summary,
      usage,
      startedAt: run.startedAt,
    });
    await saveGuide(guide);
    return { ...run, draft: undefined, usage, status: "done", slug: guide.slug };
  });
