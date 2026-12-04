import type { Evidence, EvidenceType } from "@/lib/schema";

export const EVIDENCE_STYLE: Record<EvidenceType, { label: string; className: string; meaning: string }> = {
  tested: {
    label: "Tested",
    className: "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:ring-emerald-800",
    meaning: "We ran this check or setup ourselves.",
  },
  official_docs: {
    label: "Official docs",
    className: "bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-800",
    meaning: "Stated in the provider's (or Composio's) own documentation.",
  },
  developer_reports: {
    label: "Developer reports",
    className: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800",
    meaning: "Reported by developers in forums, blogs or issues. Small samples.",
  },
  inferred: {
    label: "Inferred",
    className: "bg-violet-50 text-violet-800 ring-violet-200 dark:bg-violet-950 dark:text-violet-200 dark:ring-violet-800",
    meaning: "Our interpretation or estimate, not stated by a source.",
  },
  unknown: {
    label: "Unknown",
    className: "bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:ring-rose-800",
    meaning: "We couldn't confirm this.",
  },
};

/** Small colored label showing where a claim comes from. Links to the source when there is one. */
export function EvidenceChip({ evidence, prefix }: { evidence: Evidence; prefix?: string }) {
  const s = EVIDENCE_STYLE[evidence.type];
  const text = prefix ? `${prefix}: ${s.label}` : s.label;
  const title = [evidence.sourceTitle, evidence.note, `Checked ${evidence.checkedAt}`].filter(Boolean).join(" · ");
  const cls = `inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset align-middle ${s.className}`;
  if (evidence.url)
    return (
      <a href={evidence.url} target="_blank" rel="noreferrer" title={title} className={`${cls} hover:underline`}>
        {text} ↗
      </a>
    );
  return (
    <span title={title} className={cls}>
      {text}
    </span>
  );
}

export function EvidenceTypeChip({ type }: { type: EvidenceType }) {
  const s = EVIDENCE_STYLE[type];
  return (
    <span
      title={s.meaning}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${s.className}`}
    >
      {s.label}
    </span>
  );
}
