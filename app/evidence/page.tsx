import type { Metadata } from "next";
import Link from "next/link";
import log from "@/data/verification-log.json";
import { VerificationLog, type VerificationEntry } from "@/lib/schema";

export const metadata: Metadata = {
  title: "Verification log · OAuth Readiness Guides",
  description: "Every claim we checked against real sources or setup attempts: what the agent said, what we found, and what changed.",
};

const entries = VerificationLog.parse(log);

const OUTCOME: Record<VerificationEntry["outcome"], { label: string; className: string }> = {
  confirmed: { label: "Confirmed", className: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100" },
  corrected: { label: "Corrected", className: "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100" },
  could_not_verify: { label: "Couldn't verify", className: "bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200" },
};

const METHOD: Record<VerificationEntry["method"], string> = {
  source_check: "Checked against the source",
  setup_attempt: "Setup attempt",
};

export default function EvidencePage() {
  const count = (o: VerificationEntry["outcome"]) => entries.filter((e) => e.outcome === o).length;
  const apps = [...new Set(entries.map((e) => e.app))];
  return (
    <div className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <main className="mx-auto w-full max-w-4xl space-y-8 px-4 py-8 sm:py-12">
        <header>
          <p className="text-sm text-zinc-500">
            <Link href="/" className="hover:underline">OAuth Readiness Guides</Link> / Verification log
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">What we checked, and what we got wrong</h1>
          <p className="mt-3 text-zinc-600 dark:text-zinc-400">
            Every claim below was checked against the real source or a real setup attempt. Corrections changed the
            guides, the agent&apos;s instructions, or the rules that build each plan.
          </p>
          <div className="mt-4 flex flex-wrap gap-2 text-sm">
            <span className={`rounded-full px-3 py-1 font-medium ${OUTCOME.confirmed.className}`}>{count("confirmed")} confirmed</span>
            <span className={`rounded-full px-3 py-1 font-medium ${OUTCOME.corrected.className}`}>{count("corrected")} corrected</span>
            <span className={`rounded-full px-3 py-1 font-medium ${OUTCOME.could_not_verify.className}`}>{count("could_not_verify")} couldn&apos;t verify</span>
            <span className="rounded-full bg-white px-3 py-1 text-zinc-600 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-800">
              {apps.length} {apps.length === 1 ? "app" : "apps"}: {apps.join(", ")}
            </span>
          </div>
        </header>

        <ol className="space-y-4">
          {entries.map((e) => (
            <li key={e.id} id={e.id} className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`rounded-full px-2 py-0.5 font-semibold ${OUTCOME[e.outcome].className}`}>{OUTCOME[e.outcome].label}</span>
                <span className="font-medium">{e.app}</span>
                <span className="text-zinc-500">· {METHOD[e.method]} · {e.checkedAt}</span>
              </div>
              <p className="mt-2 font-medium leading-snug">{e.claim}</p>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">What was claimed</dt>
                  <dd className="mt-1 leading-relaxed text-zinc-700 dark:text-zinc-300">{e.agentSaid}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">What we found</dt>
                  <dd className="mt-1 leading-relaxed text-zinc-700 dark:text-zinc-300">{e.found}</dd>
                </div>
              </dl>
              <p className="mt-3 text-sm">
                <span className="font-medium">What changed:</span> <span className="text-zinc-700 dark:text-zinc-300">{e.actionTaken}</span>
              </p>
              <p className="mt-2 text-xs text-zinc-500">
                Source:{" "}
                {e.source.url ? (
                  <a href={e.source.url} target="_blank" rel="noreferrer" className="underline">{e.source.title} ↗</a>
                ) : (
                  e.source.title
                )}
              </p>
            </li>
          ))}
        </ol>
      </main>
    </div>
  );
}
