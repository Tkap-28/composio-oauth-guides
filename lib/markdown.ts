/**
 * Plain-text exports of a guide for the share bar:
 *  - guideMarkdown: the whole guide for one developer's situation, for Slack,
 *    Notion, a pull request or a doc. Evidence labels and links stay attached.
 *  - agentChecklist: a task brief for a coding agent (Claude Code, Cursor...)
 *    that splits what the agent can do from what it must hand to a human.
 * Pure functions: same inputs, same text.
 */
import { EVIDENCE_LABELS } from "./evidence";
import { formatDays, formatMinutes } from "./format";
import { AUDIENCE_LABELS, DEADLINE_LABELS, LAUNCH_USERS_LABELS } from "./intake";
import type { Evidence, Guide, Intake, Owner, Recommendation } from "./schema";
import { DIFFICULTY_LABELS, scorePath } from "./score";

/**
 * Exports are built on the server with this placeholder; the share bar swaps in
 * the page's real link (with the visitor's answers) at copy time. It lives here,
 * not in the client component, because server code can't import values from a
 * "use client" module.
 */
export const URL_PLACEHOLDER = "{{GUIDE_URL}}";

const OWNER_TEXT: Record<Owner, string> = { agent: "🤖 Agent", human: "👤 You", either: "🤖/👤 Either" };

/** "(Official docs: https://...)" */
function ev(e: Evidence): string {
  const label = EVIDENCE_LABELS[e.type];
  return e.url ? `_(${label}: ${e.url})_` : `_(${label})_`;
}

const WHEN_TITLE = { now: "Now", in_parallel: "In parallel", later: "Later" } as const;

export function guideMarkdown(input: { guide: Guide; intake: Intake; rec: Recommendation; url: string }): string {
  const { guide, intake, rec, url } = input;
  const path = guide.paths.find((p) => p.id === intake.pathId) ?? guide.paths[0];
  const s = scorePath(path);
  const steps = guide.steps.filter((st) => st.pathIds.includes(path.id));
  const L: string[] = [];

  L.push(`# ${guide.appName} OAuth app: readiness guide`, "");
  L.push(
    `${guide.status === "human_verified" ? "Setup tested and checked by hand" : "Researched by an AI agent, not yet checked by hand"} · researched ${guide.generatedAt.slice(0, 10)} · [open the live guide](${url})`,
    "",
  );
  L.push("**Situation:** " +
    [
      `agent needs to: ${path.label}`,
      `users: ${AUDIENCE_LABELS[intake.audience].toLowerCase()}`,
      `launch users: ${LAUNCH_USERS_LABELS[intake.launchUsers].toLowerCase()}`,
      `deadline: ${DEADLINE_LABELS[intake.deadline].toLowerCase()}`,
      intake.hasRegisteredCompany ? "registered company" : "no registered company",
      intake.needsOwnBrandOnConsent ? "needs own brand on consent screen" : "Composio's name on the consent screen is fine",
    ].join(" · "),
    "");

  L.push("## Recommended plan", "");
  if (rec.blockers.length) {
    L.push("**Blockers**", "");
    for (const b of rec.blockers) L.push(`- ${b}`);
    L.push("");
  }
  L.push(`**${rec.headline}** (${rec.confidence} confidence)`, "");
  for (const when of ["now", "in_parallel", "later"] as const) {
    const stages = rec.stages.filter((x) => x.when === when);
    if (!stages.length) continue;
    L.push(`**${WHEN_TITLE[when]}**`, "");
    for (const x of stages)
      L.push(`- ${OWNER_TEXT[x.owner]}: ${x.action}${x.trigger ? ` Trigger: ${x.trigger}.` : ""} ${ev(x.evidence)}`);
    L.push("");
  }
  if (rec.whatWouldChangeThis.length) {
    L.push("**What would change this plan**", "");
    for (const w of rec.whatWouldChangeThis) L.push(`- ${w}`);
    L.push("");
  }

  L.push(`## At a glance: ${path.label}`, "");
  L.push(
    `- Difficulty: ${s.difficulty ? `${s.difficulty}/5 (${DIFFICULTY_LABELS[s.difficulty]})` : "unknown"}`,
    `- Your hands-on time: ${s.handsOnTime ? formatMinutes(s.handsOnTime) : "unknown"}`,
    `- Waiting: ${s.waitTime ? formatDays(s.waitTime) : "unknown"}`,
    `- Confidence: ${s.confidence}`,
    "",
  );
  L.push("**Hurdles**", "");
  for (const g of path.gates) L.push(`- ${g.gate.replaceAll("_", " ")}: ${g.detail} ${ev(g.evidence)}`);
  L.push("", "**Permissions**", "");
  for (const sc of path.scopes) L.push(`- \`${sc.name}\` (${sc.tier}): ${sc.why} ${ev(sc.evidence)}`);
  L.push("");

  L.push("## Do you need your own app?", "");
  L.push(
    `Composio-managed OAuth for ${guide.appName}: ${guide.composio.managedOAuth === true ? "yes" : guide.composio.managedOAuth === false ? "no" : "unknown"}. ${guide.composio.evidence.map(ev).join(" ")}`,
    "",
  );

  L.push(`## Setup steps`, "");
  steps.forEach((st, i) => {
    L.push(`${i + 1}. **${st.title}** (${OWNER_TEXT[st.owner]}${st.estMinutes !== undefined ? `, ~${st.estMinutes} min` : ""}): ${st.detail} ${ev(st.evidence)}`);
    if (st.agentHelp) L.push(`   - An agent can help: ${st.agentHelp}`);
    for (const f of formValuesFor(st.formValues, path.id)) L.push(`   - ${f.field}: \`${f.value}\``);
    if (st.url) L.push(`   - ${st.url}`);
  });
  L.push("");

  if (guide.risks.length) {
    L.push("## Risks", "");
    for (const r of guide.risks) L.push(`- ${r.risk} Avoid it: ${r.mitigation} ${ev(r.evidence)}`);
    L.push("");
  }
  if (guide.unknowns.length) {
    L.push("## What we couldn't confirm", "");
    for (const u of guide.unknowns) L.push(`- ${u.question} ${u.whyItMatters}`);
    L.push("");
  }
  L.push("## Sources", "");
  for (const src of guide.sources) L.push(`- ${src.title} (${EVIDENCE_LABELS[src.type]}, checked ${src.checkedAt}): ${src.url}`);
  return L.join("\n").trim() + "\n";
}

/**
 * Form values can be tagged with the paths they belong to. Untagged values
 * apply to every path. Kept here so the page and the exports agree.
 */
export function formValuesFor<T extends { pathIds?: string[] }>(values: T[] | undefined, pathId: string): T[] {
  return (values ?? []).filter((v) => !v.pathIds || v.pathIds.includes(pathId));
}

export function agentChecklist(input: { guide: Guide; intake: Intake; rec: Recommendation; url: string }): string {
  const { guide, intake, rec, url } = input;
  const path = guide.paths.find((p) => p.id === intake.pathId) ?? guide.paths[0];
  const steps = guide.steps.filter((st) => st.pathIds.includes(path.id));
  const L: string[] = [];
  L.push(`# Task: get a ${guide.appName} OAuth app ready for "${path.label}"`, "");
  L.push(`Guide: ${url}`, "");
  L.push("## Plan", "", rec.headline, "");
  L.push(
    "## Rules for you (the coding agent)",
    "",
    "- Do the 🤖 steps. Stop and hand over at every 👤 step: signing in, paying, accepting terms, uploading identity documents, recording videos, submitting for review.",
    "- Never put client secrets in the repository. Read them from environment variables.",
    "- Treat the facts below as a starting point and re-check anything marked Inferred or Unknown.",
    "",
  );
  L.push("## Steps", "");
  steps.forEach((st) => {
    const mine = st.owner !== "human";
    L.push(`- [ ] ${mine ? "🤖" : "👤 HAND OVER:"} **${st.title}**: ${st.detail}`);
    if (st.agentHelp) L.push(`  - You can: ${st.agentHelp}`);
    for (const f of formValuesFor(st.formValues, path.id)) L.push(`  - ${f.field}: \`${f.value}\``);
    if (st.url) L.push(`  - ${st.url}`);
  });
  L.push("", "## Permissions to request", "");
  for (const sc of path.scopes) L.push(`- \`${sc.name}\` (${sc.tier}): ${sc.why}`);
  const endpoints = guide.probes.filter((p) => /authorization_endpoint|token_endpoint/.test(p.result));
  if (endpoints.length) {
    L.push("", "## Endpoints we found (live check)", "");
    for (const p of endpoints.slice(0, 2)) L.push(`- ${p.check}: ${p.result}`);
  }
  if (guide.risks.length) {
    L.push("", "## Watch out for", "");
    for (const r of guide.risks.slice(0, 6)) L.push(`- ${r.risk} → ${r.mitigation}`);
  }
  if (guide.unknowns.length) {
    L.push("", "## Open questions (ask the human or the provider)", "");
    for (const u of guide.unknowns) L.push(`- ${u.question}`);
  }
  return L.join("\n").trim() + "\n";
}
