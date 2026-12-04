import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyButton } from "@/app/components/CopyButton";
import { OAuthExplainer } from "@/app/components/OAuthExplainer";
import { ShareBar } from "@/app/components/ShareBar";
import { agentChecklist, formValuesFor, guideMarkdown, URL_PLACEHOLDER } from "@/lib/markdown";
import { EVIDENCE_STYLE, EvidenceChip, EvidenceTypeChip } from "@/app/components/EvidenceChip";
import { Card, ConfidenceBadge, DifficultyMeter, OwnerTag, Section } from "@/app/components/ui";
import { formatDays, formatMinutes } from "@/lib/format";
import { parseIntake } from "@/lib/intake";
import { io } from "next/cache";
import { getLibraryGuide, LIBRARY_SLUGS } from "@/lib/library";
import { loadGuide } from "@/lib/storage";
import { recommend } from "@/lib/recommend";
import type { EvidenceType, Guide } from "@/lib/schema";
import { GATE_DEFAULTS } from "@/lib/gate-defaults";
import { DIFFICULTY_LABELS, scorePath } from "@/lib/score";
import { Intake } from "./Intake";
import { RecommendationCard } from "./RecommendationCard";

/**
 * Library guides ship with the build, so they can be prerendered. Generated
 * guides live in Blob and change when regenerated: `io()` tells Next.js to
 * read them at request time (Next.js 16 Cache Components).
 */
async function readGuide(slug: string): Promise<Guide | undefined> {
  const library = getLibraryGuide(slug);
  if (library) return library;
  await io();
  return loadGuide(slug);
}

export function generateStaticParams() {
  return LIBRARY_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata(props: PageProps<"/guides/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const guide = await readGuide(slug);
  if (!guide) return {};
  return {
    title: `${guide.appName} OAuth app: how hard, how long · OAuth Readiness Guides`,
    description: `What it takes to get a ${guide.appName} OAuth app ready for your AI agent: difficulty, time, blockers, and what an agent can do for you.`,
  };
}

/**
 * Next.js 16 (Cache Components + Partial Prefetching): `params` and
 * `searchParams` are URL data, so they must only be read inside <Suspense>.
 * The page frame is the shared shell; the guide (which depends on the slug
 * and the intake answers in the URL) streams in inside the boundary. The
 * promises are passed down un-awaited on purpose.
 */
export default function GuidePage(props: PageProps<"/guides/[slug]">) {
  return (
    <div className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:py-12">
        <Suspense fallback={<PageSkeleton />}>
          <GuideContent params={props.params} searchParams={props.searchParams} />
        </Suspense>
      </main>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the guide" className="space-y-6">
      <div className="h-24 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
      <div className="h-72 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
      <div className="h-48 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />
    </div>
  );
}

async function GuideContent({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const guide = await readGuide(slug);
  if (!guide) notFound();
  return (
    <div className="space-y-10">
      <GuideHeader guide={guide} />
      <GuideBody guide={guide} query={await searchParams} />
    </div>
  );
}

function GuideBody({ guide, query }: { guide: Guide; query: Record<string, string | string[] | undefined> }) {
  const intake = parseIntake(guide, query);
  const rec = recommend(guide, intake);
  const path = guide.paths.find((p) => p.id === intake.pathId)!;
  const score = scorePath(path);
  const steps = guide.steps.filter((s) => s.pathIds.includes(path.id));
  const c = guide.composio;
  const exportInput = { guide, intake, rec, url: URL_PLACEHOLDER };

  return (
    // Wide screens: questions in a sticky left column, so the plan is visible
    // (and changes) right next to them. Narrow screens: questions first.
    <div className="lg:grid lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-start lg:gap-10">
      <aside className="mb-10 print:hidden lg:sticky lg:top-6 lg:mb-0 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto">
        <Section id="your-situation" title="Your situation" intro="About 30 seconds. Your answers stay in the link.">
          <Card>
            <Intake guide={guide} intake={intake} />
          </Card>
        </Section>
      </aside>

      <div className="min-w-0 space-y-16">
        {/* Recommendation */}
        <div className="space-y-3">
          <RecommendationCard rec={rec} />
          <ShareBar markdown={guideMarkdown(exportInput)} agent={agentChecklist(exportInput)} />
        </div>

        {/* Verdict */}
        <Section id="verdict" title={`At a glance: “${path.label}”`}>
          <Card>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <dt className="text-xs text-zinc-500">Difficulty</dt>
                <dd className="mt-1 text-lg font-semibold">{score.difficulty ? `${score.difficulty}/5` : "Unknown"}</dd>
                {score.difficulty && (
                  <dd className="mt-1">
                    <DifficultyMeter level={score.difficulty} />
                  </dd>
                )}
                {score.difficulty && (
                  <dd className="text-sm text-zinc-600 dark:text-zinc-400">{DIFFICULTY_LABELS[score.difficulty]}</dd>
                )}
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Your hands-on time</dt>
                <dd className="mt-1 text-lg font-semibold">{score.handsOnTime ? formatMinutes(score.handsOnTime) : "Unknown"}</dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">Waiting for approval</dt>
                <dd className="mt-1 text-lg font-semibold">{score.waitTime ? formatDays(score.waitTime) : "Unknown"}</dd>
              </div>
              <div>
                <dt className="text-xs text-zinc-500">How sure we are</dt>
                <dd className="mt-1.5">
                  <ConfidenceBadge level={score.confidence} />
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-zinc-500">
              This is for registering your own {guide.appName} app. Difficulty and times are calculated by fixed rules from the
              hurdles below, not written by an AI.
            </p>

            <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <p className="text-sm font-semibold">What drives the timeline</p>
              <ul className="mt-2 space-y-1.5 text-sm">
                {path.drivers.map((d, i) => (
                  <li key={i} className="leading-relaxed">
                    {d.text} <EvidenceChip evidence={d.evidence} />
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <p className="text-sm font-semibold">Hurdles on this path</p>
              <ul className="mt-2 space-y-3 text-sm">
                {path.gates.map((g, i) => {
                  const b = score.breakdown[i];
                  return (
                    <li key={i}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{GATE_DEFAULTS[g.gate].label}</span>
                        <span className="text-zinc-500">
                          · {formatMinutes(b.handsOn)} hands-on · {formatDays(b.wait)}
                          {b.timeSource === "default" && b.wait.maxDays > 0 ? " (our generic estimate)" : ""}
                        </span>
                        <EvidenceChip evidence={g.evidence} prefix="Requirement" />
                        {g.time && <EvidenceChip evidence={g.time.evidence} prefix="Time" />}
                      </div>
                      <p className="mt-0.5 leading-relaxed text-zinc-700 dark:text-zinc-300">{g.detail}</p>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <p className="text-sm font-semibold">Permissions requested</p>
              <ul className="mt-2 space-y-2 text-sm">
                {path.scopes.map((s) => (
                  <li key={s.name}>
                    <code className="break-all rounded bg-zinc-100 px-1 py-0.5 text-xs dark:bg-zinc-800">{s.name}</code>{" "}
                    <span className="font-medium">{s.tier}</span> <EvidenceChip evidence={s.evidence} />
                    <p className="mt-0.5 text-zinc-600 dark:text-zinc-400">{s.why}</p>
                  </li>
                ))}
              </ul>
            </div>

            <details className="mt-5 border-t border-zinc-200 pt-4 text-sm dark:border-zinc-800">
              <summary className="cursor-pointer font-semibold">Why this confidence level</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-700 dark:text-zinc-300">
                {score.confidenceReasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </details>
          </Card>
        </Section>

        {/* Composio */}
        <Section id="own-app" title="Do you need your own app?">
          <div className="mb-3">
            <OAuthExplainer appName={guide.appName} />
          </div>
          <Card>
            <p className="text-sm">
              <span className="font-semibold">Composio-managed OAuth for {guide.appName}: </span>
              {c.managedOAuth === true ? "Yes" : c.managedOAuth === false ? "No" : "Unknown"}{" "}
              <span className="inline-flex flex-wrap gap-1 align-middle">
                {c.evidence.map((e, i) => (
                  <EvidenceChip key={i} evidence={e} />
                ))}
              </span>
            </p>
            {c.managedOAuth === true && (
              <p className="mt-2 text-sm text-zinc-700 dark:text-zinc-300">
                With Composio&apos;s managed app you don&apos;t register anything with {guide.appName}; your users connect through
                Composio&apos;s app and see Composio&apos;s name on the consent screen. The plan above already checks whether it
                covers what your agent needs to do.
              </p>
            )}
            {c.managedScopes && (
              <div className="mt-3 text-sm">
                <p className="font-medium">Permissions the managed app requests</p>
                <ul className="mt-1 space-y-1">
                  {c.managedScopes.map((s) => (
                    <li key={s}>
                      <code className="break-all rounded bg-zinc-100 px-1 py-0.5 text-xs dark:bg-zinc-800">{s}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {c.whenToBringYourOwn.length > 0 && (
              <div className="mt-3 text-sm">
                <p className="font-medium">Switch to your own app when</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-zinc-700 dark:text-zinc-300">
                  {c.whenToBringYourOwn.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        </Section>

        {/* Prerequisites */}
        <Section id="prerequisites" title="Before you start">
          <ul className="space-y-2">
            {guide.prerequisites.map((p, i) => (
              <li
                key={i}
                className="flex gap-3 rounded-lg border border-zinc-200 bg-white p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900"
              >
                <span aria-hidden className="mt-0.5 h-4 w-4 shrink-0 rounded border border-zinc-400" />
                <span className="leading-relaxed">
                  {p.text} <EvidenceChip evidence={p.evidence} />
                </span>
              </li>
            ))}
          </ul>
        </Section>

        {/* Steps */}
        <Section
          id="steps"
          title={`Setup steps for “${path.label}”`}
          intro="🤖 Agent = an AI agent can do or draft this. 👤 You = needs you (sign-in, payment, legal acceptance or a judgment call)."
        >
          <ol className="space-y-3">
            {steps.map((s, i) => (
              <li key={s.n}>
                <Card>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
                      {i + 1}
                    </span>
                    <p className="font-semibold">{s.title}</p>
                    <OwnerTag owner={s.owner} />
                    {s.estMinutes !== undefined && <span className="text-xs text-zinc-500">~{s.estMinutes} min</span>}
                    <EvidenceChip evidence={s.evidence} />
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{s.detail}</p>
                  {s.agentHelp && (
                    <p className="mt-2 rounded-md bg-indigo-50 p-2 text-sm text-indigo-900 dark:bg-indigo-950 dark:text-indigo-100">
                      🤖 An agent can help: {s.agentHelp}
                    </p>
                  )}
                  {formValuesFor(s.formValues, path.id).length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {formValuesFor(s.formValues, path.id).map((f) => (
                        <li
                          key={f.field}
                          className="flex items-start justify-between gap-3 rounded-md bg-zinc-50 p-2 dark:bg-zinc-800/60"
                        >
                          <div className="min-w-0 text-sm">
                            <p className="text-xs text-zinc-500">{f.field}</p>
                            <code className="break-all text-xs">{f.value}</code>
                          </div>
                          <CopyButton text={f.value} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-medium underline">
                      Open {new URL(s.url).hostname} ↗
                    </a>
                  )}
                </Card>
              </li>
            ))}
          </ol>
        </Section>

        {/* Risks */}
        <Section id="risks" title="Risks and how to avoid them">
          <ul className="space-y-3">
            {guide.risks.map((r, i) => (
              <li key={i}>
                <Card>
                  <p className="text-sm font-medium leading-relaxed">
                    {r.risk} <EvidenceChip evidence={r.evidence} />
                  </p>
                  <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
                    <span className="font-medium">Avoid it:</span> {r.mitigation}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        </Section>

        {/* Unknowns */}
        <Section
          id="unknowns"
          title="What we couldn't confirm"
          intro="Open questions that could change your plan. Ask before you rely on them."
        >
          <ul className="space-y-3">
            {guide.unknowns.map((u, i) => (
              <li key={i}>
                <Card>
                  <p className="text-sm font-medium leading-relaxed">
                    {u.question} <EvidenceChip evidence={u.evidence} />
                  </p>
                  <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">{u.whyItMatters}</p>
                </Card>
              </li>
            ))}
          </ul>
          {guide.supportEmailDraft && (
            <Card className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">
                  🤖 Drafted question for {guide.supportEmailDraft.channel}{" "}
                  <span className="font-normal text-zinc-500">· 👤 you send it</span>
                </p>
                <CopyButton
                  label="Copy email"
                  text={`Subject: ${guide.supportEmailDraft.subject}\n\n${guide.supportEmailDraft.body}`}
                />
              </div>
              <p className="mt-3 text-sm font-medium">Subject: {guide.supportEmailDraft.subject}</p>
              <pre className="mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-md bg-zinc-50 p-3 font-sans text-sm text-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300">
                {guide.supportEmailDraft.body}
              </pre>
            </Card>
          )}
        </Section>

        {/* Probes and sources */}
        <Section
          id="sources"
          title="What we checked"
          intro="Live checks we ran ourselves, then every source this guide relies on."
        >
          <Card>
            <details>
              <summary className="cursor-pointer text-sm font-semibold">Live checks ({guide.probes.length})</summary>
              <ul className="mt-3 space-y-3 text-sm">
                {guide.probes.map((p, i) => (
                  <li key={i}>
                    <code className="break-all text-xs">{p.check}</code>
                    <p className="text-zinc-700 dark:text-zinc-300">{p.result}</p>
                    <p className="text-xs text-zinc-500">{p.at}</p>
                  </li>
                ))}
              </ul>
            </details>
          </Card>
          <Card className="mt-4">
            <details>
              <summary className="cursor-pointer text-sm font-semibold">Sources ({guide.sources.length})</summary>
              <ul className="mt-3 space-y-2 text-sm">
                {guide.sources.map((s) => (
                  <li key={s.url} className="flex flex-wrap items-center gap-2">
                    <EvidenceTypeChip type={s.type} />
                    <a href={s.url} target="_blank" rel="noreferrer" className="underline">
                      {s.title}
                    </a>
                    <span className="text-xs text-zinc-500">checked {s.checkedAt}</span>
                  </li>
                ))}
              </ul>
            </details>
          </Card>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-zinc-600 dark:text-zinc-400">
            {(Object.keys(EVIDENCE_STYLE) as EvidenceType[]).map((t) => (
              <span key={t} className="flex items-center gap-1.5">
                <EvidenceTypeChip type={t} /> {EVIDENCE_STYLE[t].meaning}
              </span>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}

/** "an Xero"? No: by sound. Vowel sounds, plus letters said with a vowel sound ("an X", "an HR tool"). */
function articleFor(name: string): "a" | "an" {
  if (/^(uni|use|eu|one|uber|ufo)/i.test(name)) return "a";
  if (/^[aeiou]/i.test(name)) return "an";
  if (/^[fhlmnrsx]([^a-z]|$)/i.test(name) || /^[FHLMNRSX][A-Z]/.test(name)) return "an";
  return "a";
}

/** Five small bars, filled up to the level: readable at a glance and in greyscale. */
function GuideHeader({ guide }: { guide: Guide }) {
  return (
    <header className="max-w-3xl">
      <p className="text-sm text-zinc-500">
        <Link href="/" className="hover:underline">
          OAuth Readiness Guides
        </Link>{" "}
        / {guide.appName}
      </p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
        Getting {articleFor(guide.appName)} {guide.appName} OAuth app ready for your agent
      </h1>
      <p className="mt-3 text-zinc-600 dark:text-zinc-400">
        How hard it is, how long it takes (your work vs. waiting for approval), what can block you, and what an agent can do for
        you. Answer a few questions to get a plan for your situation.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
        <span
          className={`rounded-full px-2 py-0.5 font-medium ${
            guide.status === "human_verified"
              ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100"
              : "bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"
          }`}
        >
          {guide.status === "human_verified" ? "Human-verified" : "Agent-researched · not yet human-verified"}
        </span>
        <span>Researched {guide.generatedAt.slice(0, 10)}</span>
        {guide.developerDocsUrl && (
          <a href={guide.developerDocsUrl} target="_blank" rel="noreferrer" className="underline">
            {guide.appName} developer docs ↗
          </a>
        )}
      </div>
      {guide.task && (
        <p className="mt-3 text-sm text-zinc-700 dark:text-zinc-300">
          Researched for an agent that will: <span className="font-medium">“{guide.task}”</span>
        </p>
      )}
      <HowMade guide={guide} />
      <p className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
        Every fact carries a label showing where it comes from:
        {(Object.keys(EVIDENCE_STYLE) as EvidenceType[]).map((t) => (
          <EvidenceTypeChip key={t} type={t} />
        ))}
        <a href="#sources" className="underline">
          key and sources
        </a>
      </p>
      <nav aria-label="On this page" className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm print:hidden">
        {[
          ["your-situation", "Your situation"],
          ["verdict", "At a glance"],
          ["own-app", "Your own app?"],
          ["steps", "Steps"],
          ["risks", "Risks"],
          ["unknowns", "Unknowns"],
          ["sources", "Sources"],
        ].map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="text-zinc-600 underline decoration-zinc-300 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            {label}
          </a>
        ))}
      </nav>
      {guide.status === "agent_generated" && guide.generation && (
        <a
          href={`/generate?${new URLSearchParams({ app: guide.appName, ...(guide.task ? { task: guide.task } : {}), regenerate: "1" })}`}
          className="mt-2 inline-block text-xs font-medium underline print:hidden"
        >
          Research it again (uses one of today&apos;s live generations)
        </a>
      )}
    </header>
  );
}

/** For agent-generated guides: fact-check result and what the research cost. */
function HowMade({ guide }: { guide: Guide }) {
  const v = guide.verification;
  const g = guide.generation;
  if (!v && !g) return null;
  return (
    <p className="mt-2 text-xs text-zinc-500">
      {v && (
        <>
          Fact-checked against the cited pages: {v.supported} supported, {v.partly ?? 0} partly, {v.downgraded} downgraded
          {v.couldNotCheck ? `, ${v.couldNotCheck} not re-checked` : ""}.{" "}
        </>
      )}
      {g && (
        <>
          Researched live by {g.model} in about {Math.max(1, Math.round(g.durationSeconds / 60))} min ({g.webSearches} searches,{" "}
          {g.webFetches} pages read, about ${g.estimatedCostUsd.toFixed(2)}).
        </>
      )}
    </p>
  );
}
