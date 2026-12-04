import type { EvidenceType } from "./schema";

/** Plain-text names for evidence labels, shared by the page and the Markdown exports. */
export const EVIDENCE_LABELS: Record<EvidenceType, string> = {
  tested: "Tested",
  official_docs: "Official docs",
  developer_reports: "Developer reports",
  inferred: "Inferred",
  unknown: "Unknown",
};

export const EVIDENCE_MEANINGS: Record<EvidenceType, string> = {
  tested: "We ran this check or setup ourselves.",
  official_docs: "Stated in the provider's (or Composio's) own documentation.",
  developer_reports: "Reported by developers in forums, blogs or issues. Small samples.",
  inferred: "Our interpretation or estimate, not stated by a source.",
  unknown: "We couldn't confirm this.",
};
