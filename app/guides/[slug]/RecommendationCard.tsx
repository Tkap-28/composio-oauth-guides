import { EvidenceChip } from "@/app/components/EvidenceChip";
import { ConfidenceBadge, OwnerTag, smartQuotes } from "@/app/components/ui";
import type { Recommendation } from "@/lib/schema";

const STAGE_TITLES = {
  now: { title: "Now", hint: "Do this first." },
  in_parallel: {
    title: "In parallel",
    hint: "Start these today so the waiting clock is running.",
  },
  later: { title: "Later", hint: "Only when the trigger happens." },
} as const;

/**
 * The first sentence is the headline; anything after it (e.g. "Pilot with up
 * to 100 test users meanwhile.") becomes a quieter subtitle, so the main
 * instruction scans in one line of thought.
 */
function HeadlineText({ text }: { text: string }) {
  const m = smartQuotes(text).match(/^(.+?\.)\s+([A-Z][\s\S]*)$/);
  const [title, subtitle] = m ? [m[1], m[2]] : [smartQuotes(text), undefined];
  return (
    <>
      <p className="mt-2 text-xl font-semibold leading-snug tracking-tight text-zinc-900 sm:text-2xl dark:text-zinc-50">
        {title}
      </p>
      {subtitle && <p className="mt-2 text-base leading-relaxed text-zinc-600 dark:text-zinc-400">{subtitle}</p>}
    </>
  );
}

export function RecommendationCard({ rec }: { rec: Recommendation }) {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-lg shadow-zinc-900/5 ring-1 ring-zinc-200 sm:p-7 dark:bg-zinc-900 dark:shadow-none dark:ring-zinc-700">
      {rec.blockers.length > 0 && (
        <div className="mb-4 rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100">
          <p className="font-semibold">Blockers</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {rec.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Recommended plan</p>
        <ConfidenceBadge level={rec.confidence} />
      </div>
      <HeadlineText text={rec.headline} />

      <div className="mt-6 space-y-6">
        {(["now", "in_parallel", "later"] as const).map((when) => {
          const stages = rec.stages.filter((s) => s.when === when);
          if (stages.length === 0) return null;
          return (
            <div key={when}>
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                {STAGE_TITLES[when].title}
                <span className="font-normal normal-case tracking-normal"> · {STAGE_TITLES[when].hint}</span>
              </p>
              <ul className="mt-2 space-y-3 border-l-2 border-zinc-200 pl-4 dark:border-zinc-700">
                {stages.map((s, i) => (
                  <li key={i} className="text-base">
                    <p className="leading-relaxed text-zinc-800 dark:text-zinc-200">{smartQuotes(s.action)}</p>
                    {s.trigger && (
                      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                        <span className="font-medium">Trigger:</span> {smartQuotes(s.trigger)}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <OwnerTag owner={s.owner} />
                      <EvidenceChip evidence={s.evidence} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {rec.why.length > 0 && (
        <details className="mt-5 group" open>
          <summary className="cursor-pointer text-sm font-semibold">Why</summary>
          <ul className="mt-2 space-y-1.5 text-sm">
            {rec.why.map((w, i) => (
              <li key={i} className="leading-relaxed">
                {smartQuotes(w.text)} <EvidenceChip evidence={w.evidence} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {rec.alternativesConsidered.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold">Alternatives considered</summary>
          <ul className="mt-2 space-y-1.5 text-sm">
            {rec.alternativesConsidered.map((a) => (
              <li key={a.option} className="leading-relaxed">
                <span className="font-medium">{a.option}:</span> {smartQuotes(a.whyNot)}
              </li>
            ))}
          </ul>
        </details>
      )}

      {rec.whatWouldChangeThis.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold">What would change this plan</summary>
          <ul className="mt-2 space-y-1.5 text-sm">
            {rec.whatWouldChangeThis.map((w) => (
              <li key={w} className="leading-relaxed">
                {smartQuotes(w)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
