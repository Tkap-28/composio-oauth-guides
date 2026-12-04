/**
 * The agent pipeline: resolve → probe → research → verify → score & save.
 * Each stage is a separate function so the web app can run them as separate
 * requests (Vercel Hobby functions stop at 5 minutes). runAll() chains them
 * for the command line.
 */
import { Guide, type Evidence } from "../schema";
import { scoreGuide } from "../score";
import { saveGuide } from "../storage";
import { addUsage, emptyUsage, estimateCostUsd, MODEL, type Usage } from "./claude";
import { checkComposio, type ComposioFacts } from "./composio";
import { AgentError, type Emit } from "./events";
import { probeDiscovery, probePage, type Probe } from "./probes";
import { research, type ResearchDraft } from "./research";
import { resolveApp, type Resolved } from "./resolve";
import { verify, type VerificationSummary } from "./verify";

export type ProbeResult = { probes: Probe[]; composio: ComposioFacts };

export async function runProbes(resolved: Resolved, emit: Emit): Promise<ProbeResult> {
  emit({ type: "stage", stage: "probe", status: "start" });
  const hostOf = (u?: string) => (u ? new URL(u).hostname : undefined);
  const hosts = [...resolved.authHosts, hostOf(resolved.website), hostOf(resolved.developerDocsUrl)].filter(
    (h): h is string => Boolean(h),
  );
  const [discovery, composio, regPage, docsPage] = await Promise.all([
    probeDiscovery(hosts, emit),
    checkComposio(resolved.appName, emit),
    probePage("App registration page", resolved.registrationUrl, emit),
    probePage("Developer docs", resolved.developerDocsUrl, emit),
  ]);
  const probes = [...discovery, ...[regPage, docsPage].filter((p): p is Probe => Boolean(p)), ...composio.probes];
  emit({ type: "stage", stage: "probe", status: "done", detail: `${probes.length} checks` });
  return { probes, composio };
}

/** Put the guide together: code-owned fields, Composio facts from our check, then score it. */
export function assembleGuide(input: {
  resolved: Resolved;
  draft: ResearchDraft;
  probes: ProbeResult;
  task?: string;
  verification: VerificationSummary;
  usage: Usage;
  startedAt: number;
}): Guide {
  const { resolved, draft, probes, task, verification, usage } = input;
  const c = probes.composio;
  const composioDocEvidence = draft.composio.evidence.filter((e: Evidence) => e.url?.includes("composio.dev"));
  const sources = [...draft.sources];
  for (const e of c.evidence)
    if (e.url && !sources.some((s) => s.url === e.url))
      sources.push({ url: e.url, title: e.sourceTitle ?? e.url, checkedAt: e.checkedAt, type: e.type });

  const guide: Guide = {
    ...draft,
    slug: resolved.slug,
    appName: draft.appName || resolved.appName,
    website: draft.website || resolved.website,
    generatedAt: new Date().toISOString(),
    status: "agent_generated",
    composio: {
      managedOAuth: c.managedOAuth,
      // An empty list means "Composio's page didn't name them", not "requests nothing":
      // keep it unknown so the plan never claims managed can't cover a use case.
      managedScopes:
        c.managedOAuth === true && (draft.composio.managedScopes?.length ?? 0) > 0 ? draft.composio.managedScopes : undefined,
      whenToBringYourOwn: c.managedOAuth === true ? draft.composio.whenToBringYourOwn : [],
      evidence: [...c.evidence, ...composioDocEvidence],
    },
    probes: probes.probes,
    sources,
    task: task || undefined,
    verification: { ...verification, at: new Date().toISOString() },
    generation: {
      model: MODEL,
      durationSeconds: Math.round((Date.now() - input.startedAt) / 1000),
      estimatedCostUsd: estimateCostUsd(usage),
      webSearches: usage.webSearches,
      webFetches: usage.webFetches,
    },
  };
  return scoreGuide(Guide.parse(guide));
}

export type RunOutcome =
  | { kind: "guide"; guide: Guide; usage: Usage }
  | { kind: "ambiguous"; resolved: Resolved; usage: Usage }
  | { kind: "not_found"; resolved: Resolved; usage: Usage };

/** All stages in one process (command line). The web app calls the stages one request at a time. */
export async function runAll(input: { app: string; task?: string }, emit: Emit, opts: { save?: boolean } = {}): Promise<RunOutcome> {
  const startedAt = Date.now();
  let usage = emptyUsage();
  const stage = async <T>(name: "resolve" | "research" | "verify" | "save", fn: () => Promise<T>): Promise<T> => {
    emit({ type: "stage", stage: name, status: "start" });
    try {
      const out = await fn();
      emit({ type: "stage", stage: name, status: "done" });
      return out;
    } catch (e) {
      emit({ type: "stage", stage: name, status: "error", detail: e instanceof AgentError ? e.message : "Unexpected error" });
      throw e;
    }
  };

  const { resolved, usage: u1 } = await stage("resolve", () => resolveApp(input, emit));
  usage = addUsage(usage, u1);
  if (resolved.status !== "found") return { kind: resolved.status, resolved, usage };

  const probes = await runProbes(resolved, emit);
  const { draft, usage: u2 } = await stage("research", () => research({ resolved, composio: probes.composio, probes: probes.probes, task: input.task }, emit));
  usage = addUsage(usage, u2);
  const v = await stage("verify", () => verify(draft, emit));
  if (v.usage) usage = addUsage(usage, v.usage);
  emit({ type: "note", stage: "verify", text: `Checked ${v.summary.checkedClaims} claims: ${v.summary.supported} supported, ${v.summary.partly} partly, ${v.summary.downgraded} downgraded, ${v.summary.couldNotCheck} not re-checked.` });

  const guide = await stage("save", async () => {
    const g = assembleGuide({ resolved, draft: v.draft, probes, task: input.task, verification: v.summary, usage, startedAt });
    if (opts.save !== false) await saveGuide(g);
    return g;
  });
  return { kind: "guide", guide, usage };
}
