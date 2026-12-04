import { EVIDENCE_LABELS, EVIDENCE_MEANINGS } from "@/lib/evidence";
import type { Evidence, EvidenceType } from "@/lib/schema";

/**
 * Evidence labels are everywhere, so they stay quiet: a neutral tag with a
 * coloured dot. The word is always shown (colour is never the only signal).
 * Weak evidence (inferred, unknown) gets coloured text so it can't be missed.
 */
export const EVIDENCE_STYLE: Record<EvidenceType, { label: string; dot: string; text: string; meaning: string }> = {
  tested: { label: EVIDENCE_LABELS.tested, dot: "bg-emerald-500", text: "", meaning: EVIDENCE_MEANINGS.tested },
  official_docs: { label: EVIDENCE_LABELS.official_docs, dot: "bg-sky-500", text: "", meaning: EVIDENCE_MEANINGS.official_docs },
  developer_reports: {
    label: EVIDENCE_LABELS.developer_reports,
    dot: "bg-amber-500",
    text: "",
    meaning: EVIDENCE_MEANINGS.developer_reports,
  },
  inferred: {
    label: EVIDENCE_LABELS.inferred,
    dot: "bg-violet-500",
    text: "text-violet-700 dark:text-violet-300",
    meaning: EVIDENCE_MEANINGS.inferred,
  },
  unknown: {
    label: EVIDENCE_LABELS.unknown,
    dot: "bg-rose-500",
    text: "text-rose-700 dark:text-rose-300",
    meaning: EVIDENCE_MEANINGS.unknown,
  },
};

const BASE =
  "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 align-middle text-[11px] font-medium ring-1 ring-inset ring-zinc-200 dark:ring-zinc-700";

function Dot({ type }: { type: EvidenceType }) {
  return <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${EVIDENCE_STYLE[type].dot}`} />;
}

/** Small label showing where a claim comes from. Links to the source when there is one. */
export function EvidenceChip({ evidence, prefix }: { evidence: Evidence; prefix?: string }) {
  const s = EVIDENCE_STYLE[evidence.type];
  const text = prefix ? `${prefix}: ${s.label}` : s.label;
  const title = [evidence.sourceTitle, evidence.note, `Checked ${evidence.checkedAt}`].filter(Boolean).join(" · ");
  const cls = `${BASE} ${s.text || "text-zinc-600 dark:text-zinc-400"}`;
  if (evidence.url)
    return (
      <a href={evidence.url} target="_blank" rel="noreferrer" title={title} className={`${cls} hover:bg-zinc-100 dark:hover:bg-zinc-800`}>
        <Dot type={evidence.type} />
        {text} ↗
      </a>
    );
  return (
    <span title={title} className={cls}>
      <Dot type={evidence.type} />
      {text}
    </span>
  );
}

export function EvidenceTypeChip({ type }: { type: EvidenceType }) {
  const s = EVIDENCE_STYLE[type];
  return (
    <span title={s.meaning} className={`${BASE} ${s.text || "text-zinc-600 dark:text-zinc-400"}`}>
      <Dot type={type} />
      {s.label}
    </span>
  );
}
