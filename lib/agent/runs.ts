/**
 * A live generation runs as several requests (one per stage) because Vercel
 * Hobby functions stop at 5 minutes. Between requests, the run's state lives
 * in the private Blob store at runs/<id>.json.
 *
 * Only /start creates a run (after the rate limit), and each later stage
 * moves the run forward exactly once: the status change is written with the
 * file's ETag, so a stage can't be run twice in parallel or out of order.
 */
import { randomUUID } from "node:crypto";
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import type { Usage } from "./claude";
import type { ProbeResult } from "./pipeline";
import type { ResearchDraft } from "./research";
import type { Resolved } from "./resolve";

export type RunStatus = "resolved" | "probing" | "probed" | "researching" | "researched" | "finishing" | "done" | "failed";

export type RunState = {
  id: string;
  createdAt: string;
  startedAt: number;
  input: { app: string; task?: string };
  status: RunStatus;
  resolved: Resolved;
  probes?: ProbeResult;
  draft?: ResearchDraft;
  usage: Usage;
  error?: string;
  slug?: string;
};

const runPath = (id: string) => `runs/${id}.json`;
const validId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);

async function write(run: RunState, etag?: string): Promise<void> {
  await put(runPath(run.id), JSON.stringify(run), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
  });
}

async function read(id: string): Promise<{ run: RunState; etag: string } | undefined> {
  const r = await get(runPath(id), { access: "private", useCache: false });
  if (!r || r.statusCode !== 200 || !r.stream) return undefined;
  return { run: JSON.parse(await new Response(r.stream).text()) as RunState, etag: r.blob.etag };
}

export async function createRun(input: RunState["input"], resolved: Resolved, usage: Usage, startedAt: number): Promise<RunState> {
  const run: RunState = { id: randomUUID(), createdAt: new Date().toISOString(), startedAt, input, status: "resolved", resolved, usage };
  await write(run);
  return run;
}

export class RunStateError extends Error {}

/**
 * Move a run from `from` to `to` (e.g. "probed" -> "researching"), at most once.
 *
 * The guarantee comes from a create-only lock file per (run, stage): only one
 * request can create runs/<id>/<to>.lock. (An earlier version used ETag
 * `ifMatch` on the run file; on Vercel that failed right after the previous
 * stage's save even with no competing request, so every live run stalled.)
 * Throws RunStateError if the run doesn't exist, is in another state, or
 * another request claimed this stage first.
 */
export async function claimRun(id: unknown, from: RunStatus, to: RunStatus): Promise<RunState> {
  if (!validId(id)) throw new RunStateError("Unknown run.");
  const found = await read(id);
  if (!found) throw new RunStateError("Unknown run.");
  if (found.run.status !== from)
    throw new RunStateError(`This run is already ${found.run.status === "failed" ? "finished with an error" : found.run.status}.`);
  try {
    await put(`runs/${id}/${to}.lock`, new Date().toISOString(), {
      access: "private",
      contentType: "text/plain",
      addRandomSuffix: false,
      allowOverwrite: false,
    });
  } catch (e) {
    if (e instanceof BlobPreconditionFailedError || (e instanceof Error && /exist/i.test(e.message)))
      throw new RunStateError("This step is already running.");
    throw e;
  }
  const next = { ...found.run, status: to };
  await saveRun(next);
  return next;
}

/** Save the run after a stage (last writer wins: only the request that claimed the stage gets here). */
export async function saveRun(run: RunState): Promise<void> {
  await put(runPath(run.id), JSON.stringify(run), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
}
