import { EvidenceChip } from "@/app/components/EvidenceChip";
import { ConfidenceBadge, OwnerTag } from "@/app/components/ui";
import type { Recommendation } from "@/lib/schema";

const STAGE_TITLES = {
  now: { title: "Now", hint: "Do this first." },
  in_parallel: { title: "In parallel", hint: "Start these today so the waiting clock is running." },
  later: { title: "Later", hint: "Only when the trigger happens." },
} as const;

export function RecommendationCard({ rec }: { rec: Recommendation }) {
  return (
    <div className="rounded-xl border-2 border-zinc-900 bg-white p-4 sm:p-6 dark:border-zinc-100 dark:bg-zinc-900">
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
      <p className="mt-2 text-xl font-semibold leading-snug tracking-tight sm:text-2xl">{rec.headline}</p>

      <div className="mt-5 space-y-5">
        {(["now", "in_parallel", "later"] as const).map((when) => {
          const stages = rec.stages.filter((s) => s.when === when);
          if (stages.length === 0) return null;
          return (
            <div key={when}>
              <p className="text-sm font-semibold">
                {STAGE_TITLES[when].title}{" "}
                <span className="font-normal text-zinc-500">· {STAGE_TITLES[when].hint}</span>
              </p>
              <ul className="mt-2 space-y-2">
                {stages.map((s, i) => (
                  <li key={i} className="rounded-lg bg-zinc-50 p-3 text-sm dark:bg-zinc-800/60">
                    <div className="flex flex-wrap items-center gap-2">
                      <OwnerTag owner={s.owner} />
                      <EvidenceChip evidence={s.evidence} />
                    </div>
                    <p className="mt-1.5 leading-relaxed">{s.action}</p>
                    {s.trigger && (
                      <p className="mt-1 text-zinc-600 dark:text-zinc-400">
                        <span className="font-medium">Trigger:</span> {s.trigger}
                      </p>
                    )}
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
                {w.text} <EvidenceChip evidence={w.evidence} />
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
                <span className="font-medium">{a.option}:</span> {a.whyNot}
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
                {w}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
