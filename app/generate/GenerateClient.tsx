"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";

type Item = { kind: "search" | "read" | "check" | "note"; text: string; detail?: string };
type StepState = { status: "pending" | "running" | "done" | "error"; startedAt?: number; endedAt?: number; items: Item[] };
type StepId = "identify" | "checks" | "research" | "verify";
type Outcome =
  | { kind: "done"; slug: string }
  | { kind: "cached"; slug: string; appName: string; generatedAt: string; status: string; library: boolean }
  | { kind: "limited"; message: string }
  | { kind: "ambiguous"; note: string; candidates: { name: string; website: string; description: string }[] }
  | { kind: "not_found"; note: string }
  | { kind: "error"; message: string };

const STEPS: { id: StepId; title: string; what: string; path: string }[] = [
  { id: "identify", title: "Identify the app", what: "Find the product, its website and developer docs.", path: "start" },
  { id: "checks", title: "Live checks", what: "Our own requests: sign-in discovery files, developer pages, Composio's directory. No AI.", path: "probe" },
  { id: "research", title: "Research", what: "Read the provider's docs and recent developer reports. Usually 2–4 minutes.", path: "research" },
  { id: "verify", title: "Fact-check and save", what: "A second pass re-reads each cited page and downgrades anything it doesn't support.", path: "finish" },
];

const emptySteps = (): Record<StepId, StepState> => ({
  identify: { status: "pending", items: [] },
  checks: { status: "pending", items: [] },
  research: { status: "pending", items: [] },
  verify: { status: "pending", items: [] },
});

type Line = Record<string, unknown> & { type: string };

/** POST to a stage and read its newline-delimited JSON stream. Resolves with the final result line. */
async function callStage(path: string, body: unknown, onLine: (l: Line) => void): Promise<Line> {
  const res = await fetch(`/api/generate/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) throw new Error(`The server returned ${res.status}.`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: Line | undefined;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const raw = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!raw) continue;
      const line = JSON.parse(raw) as Line;
      if (line.type === "result") result = line;
      else if (line.type === "error") throw new Error(String(line.message));
      else onLine(line);
    }
  }
  if (!result) throw new Error("The connection closed before this step finished. Please try again.");
  return result;
}

function itemFor(l: Line): Item | undefined {
  if (l.type === "search") return { kind: "search", text: String(l.query) };
  if (l.type === "fetch") return { kind: "read", text: String(l.url) };
  if (l.type === "probe") return { kind: "check", text: String(l.check), detail: String(l.result) };
  if (l.type === "note") return { kind: "note", text: String(l.text) };
  return undefined;
}

const secs = (s: StepState, now: number) =>
  s.startedAt ? `${Math.round(((s.endedAt ?? now) - s.startedAt) / 1000)}s` : "";

export function GenerateClient({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = use(searchParams);
  const app = (Array.isArray(params.app) ? params.app[0] : params.app)?.trim() ?? "";
  const task = (Array.isArray(params.task) ? params.task[0] : params.task)?.trim() || undefined;
  const regenerate = params.regenerate === "1";

  const router = useRouter();
  const [steps, setSteps] = useState(emptySteps);
  const [outcome, setOutcome] = useState<Outcome>();
  const [costUsd, setCostUsd] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const started = useRef(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!app || started.current) return; // run once, even in React dev's double effects
    started.current = true;

    const update = (id: StepId, fn: (s: StepState) => StepState) => setSteps((all) => ({ ...all, [id]: fn(all[id]) }));
    const begin = (id: StepId) => update(id, (s) => ({ ...s, status: "running", startedAt: Date.now() }));
    const end = (id: StepId, status: "done" | "error") => update(id, (s) => ({ ...s, status, endedAt: Date.now() }));
    const onLine = (id: StepId) => (l: Line) => {
      const item = itemFor(l);
      if (item) update(id, (s) => ({ ...s, items: [...s.items, item] }));
    };

    (async () => {
      let current: StepId = "identify";
      try {
        begin("identify");
        const start = await callStage("start", { app, task, regenerate }, onLine("identify"));
        if (typeof start.costUsd === "number") setCostUsd(start.costUsd);
        if (start.outcome !== "run") {
          end("identify", "done");
          if (start.outcome === "cached")
            setOutcome({
              kind: "cached",
              slug: String(start.slug),
              appName: String(start.appName),
              generatedAt: String(start.generatedAt),
              status: String(start.status),
              library: start.library === true,
            });
          else if (start.outcome === "limited") setOutcome({ kind: "limited", message: String(start.message) });
          else if (start.outcome === "ambiguous")
            setOutcome({ kind: "ambiguous", note: String(start.note), candidates: start.candidates as Extract<Outcome, { kind: "ambiguous" }>["candidates"] });
          else setOutcome({ kind: "not_found", note: String(start.note) });
          return;
        }
        end("identify", "done");
        const runId = start.runId;
        for (const step of STEPS.slice(1)) {
          current = step.id;
          begin(step.id);
          const r = await callStage(step.path, { runId }, onLine(step.id));
          if (typeof r.costUsd === "number") setCostUsd(r.costUsd);
          end(step.id, "done");
          if (step.id === "verify") {
            setOutcome({ kind: "done", slug: String(r.slug) });
            setTimeout(() => router.push(`/guides/${r.slug}`), 2500);
          }
        }
      } catch (e) {
        end(current, "error");
        setOutcome({ kind: "error", message: e instanceof Error ? e.message : "Something went wrong." });
      }
    })();
  }, [app, task, regenerate, router]);

  if (!app)
    return (
      <p className="text-zinc-600 dark:text-zinc-400">
        No app given. <Link href="/" className="underline">Go back and type one.</Link>
      </p>
    );

  const retryHref = (opts: { app?: string; regenerate?: boolean } = {}) =>
    `/generate?${new URLSearchParams({ app: opts.app ?? app, ...(task ? { task } : {}), ...(opts.regenerate ? { regenerate: "1" } : {}) })}`;

  return (
    <div className="space-y-6">
      <header>
        <p className="text-sm text-zinc-500">
          <Link href="/" className="hover:underline">OAuth Readiness Guides</Link> / Live research
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Researching {app}</h1>
        {task && <p className="mt-2 text-zinc-600 dark:text-zinc-400">For an agent that will: “{task}”</p>}
        <p className="mt-2 text-sm text-zinc-500">
          An AI agent reads the provider&apos;s own docs, runs live checks, then fact-checks itself. Estimated cost so far: ${costUsd.toFixed(2)}
        </p>
      </header>

      <ol className="space-y-3">
        {STEPS.map((step, i) => {
          const s = steps[step.id];
          // Once the run has ended early (cached, limited, ambiguous...), steps that will never run are noise.
          if (s.status === "pending" && outcome && outcome.kind !== "done") return null;
          return (
            <li key={step.id} className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center gap-3">
                <span
                  aria-label={s.status}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                    s.status === "done"
                      ? "bg-emerald-600 text-white"
                      : s.status === "error"
                        ? "bg-rose-600 text-white"
                        : s.status === "running"
                          ? "animate-pulse bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                          : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                  }`}
                >
                  {s.status === "done" ? "✓" : s.status === "error" ? "!" : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{step.title}</p>
                  <p className="text-sm text-zinc-500">{step.what}</p>
                </div>
                <span className="text-sm tabular-nums text-zinc-500">{secs(s, now)}</span>
              </div>
              {s.items.length > 0 && (
                <ul className="mt-3 max-h-72 space-y-1.5 overflow-y-auto border-t border-zinc-100 pt-3 text-sm dark:border-zinc-800">
                  {s.items.map((it, j) => (
                    <li key={j} className="flex gap-2">
                      <span className="w-14 shrink-0 text-xs font-medium uppercase tracking-wide text-zinc-400">{it.kind}</span>
                      <span className="min-w-0 break-words">
                        {it.kind === "read" ? (
                          <a href={it.text} target="_blank" rel="noreferrer" className="underline decoration-zinc-300">{it.text}</a>
                        ) : (
                          it.text
                        )}
                        {it.detail && <span className="block text-zinc-500">→ {it.detail}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      {outcome && (
        <div className="rounded-xl border-2 border-zinc-900 bg-white p-5 dark:border-zinc-100 dark:bg-zinc-900">
          {outcome.kind === "done" && (
            <p>
              Done. Opening the guide…{" "}
              <Link href={`/guides/${outcome.slug}`} className="font-medium underline">Open it now</Link>
            </p>
          )}
          {outcome.kind === "cached" && (
            <div className="space-y-3">
              <p>
                {outcome.library
                  ? `${outcome.appName} is one of our ready-made guides${outcome.status === "human_verified" ? ", checked by hand" : ""}, so there's nothing to research and nothing was spent.`
                  : `We already have a recent guide for ${outcome.appName} (researched ${outcome.generatedAt.slice(0, 10)}), so nothing was spent.`}
              </p>
              <div className="flex flex-wrap gap-3">
                <Link href={`/guides/${outcome.slug}`} className="rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">Open the guide</Link>
                {!outcome.library && (
                  <a href={retryHref({ regenerate: true })} className="rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium dark:border-zinc-700">Research it again</a>
                )}
              </div>
            </div>
          )}
          {outcome.kind === "limited" && <p>{outcome.message}</p>}
          {outcome.kind === "not_found" && (
            <p>
              We couldn&apos;t find an app called “{app}”. {outcome.note}{" "}
              <Link href="/" className="underline">Try another name or its website.</Link>
            </p>
          )}
          {outcome.kind === "ambiguous" && (
            <div className="space-y-3">
              <p>“{app}” could mean more than one product. Which one?</p>
              <div className="flex flex-col gap-2">
                {outcome.candidates.map((c) => (
                  <a key={c.website} href={retryHref({ app: `${c.name} (${c.website})` })} className="rounded-lg border border-zinc-300 p-3 text-sm hover:border-zinc-500 dark:border-zinc-700">
                    <span className="font-medium">{c.name}</span> <span className="text-zinc-500">{c.website}</span>
                    <span className="block text-zinc-600 dark:text-zinc-400">{c.description}</span>
                  </a>
                ))}
              </div>
            </div>
          )}
          {outcome.kind === "error" && (
            <p>
              {outcome.message} <a href={retryHref({ regenerate: true })} className="underline">Start again</a>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
