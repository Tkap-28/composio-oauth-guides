/**
 * Deterministic recommendation rules (PLAN.md §4).
 *
 * Input: a guide (facts only) + the developer's intake answers.
 * Output: the staged plan (now / in parallel / later), blockers, why, and
 * what would change it. Rules choose the structure; all app-specific
 * wording comes from the guide's own fields, which carry evidence.
 */
import { formatDays, formatMinutes } from "./format";
import { describeIntakeChange } from "./intake";
import type {
  Confidence,
  EvidenceType,
  Evidence,
  Guide,
  Intake,
  Path,
  PathGate,
  Recommendation,
} from "./schema";
import { gateLevel, scorePath, type PathScore } from "./score";

type Stage = Recommendation["stages"][number];

/**
 * Rule 7 fallback: generic signals that it's time to leave a shared managed
 * app. Used only when the guide has no app-specific list.
 */
export const DEFAULT_SWITCH_SIGNALS = [
  "you hit the shared app's rate limits",
  "an enterprise customer's security review asks who holds the OAuth tokens",
  "users drop off at a consent screen that shows Composio's name",
  "you need a permission the managed app doesn't request",
];

const CONF_ORDER: Confidence[] = ["low", "medium", "high"];
const lowest = (...cs: Confidence[]): Confidence =>
  cs.reduce((a, b) => (CONF_ORDER.indexOf(a) <= CONF_ORDER.indexOf(b) ? a : b), "high");

function evidenceConfidence(types: EvidenceType[]): Confidence {
  if (types.length === 0 || types.some((t) => t === "inferred" || t === "unknown")) return "low";
  if (types.some((t) => t === "developer_reports")) return "medium";
  return "high";
}

/** "needs a security assessment" */
const GATE_A: Record<PathGate["gate"], string> = {
  self_serve: "a self-serve form",
  developer_account: "a developer account",
  app_review: "an app review",
  user_cap_until_approved: "a user cap until approval",
  security_assessment: "a security assessment",
  business_verification: "business verification",
  partner_program: "a partner program application",
  paid_access: "a paid plan",
};
/** "Start the security assessment today" */
const GATE_THE: Record<PathGate["gate"], string> = {
  self_serve: "the self-serve form",
  developer_account: "the developer account",
  app_review: "the app review",
  user_cap_until_approved: "the user cap",
  security_assessment: "the security assessment",
  business_verification: "business verification",
  partner_program: "the partner program application",
  paid_access: "the paid plan",
};
const gateA = (g: PathGate) => GATE_A[g.gate];

function listJoin(items: string[], conj: "and" | "or" = "and"): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} ${conj} ${items[items.length - 1]}`;
}

const WHEN_ORDER: Stage["when"][] = ["now", "in_parallel", "later"];

/** Gates where the provider reviews or approves something (as opposed to sign-up, forms or payment). */
const APPROVAL_GATES: PathGate["gate"][] = ["app_review", "security_assessment", "business_verification", "partner_program"];

function capFits(launchUsers: Intake["launchUsers"], cap: number): boolean {
  if (launchUsers === "under_100") return cap >= 100;
  if (launchUsers === "100_to_1000") return cap >= 1000;
  return false;
}

const ZERO_WAIT = { minDays: 0, maxDays: 0, typicalDays: 0 };
const ZERO_HANDS = { minMinutes: 0, maxMinutes: 0 };

type Core = Omit<Recommendation, "whatWouldChangeThis">;

function recommendCore(guide: Guide, intake: Intake): Core {
  const app = guide.appName;
  const day = guide.generatedAt.slice(0, 10);
  const reasoning = (note: string): Evidence => ({ type: "inferred", checkedAt: day, note });

  const path = guide.paths.find((p) => p.id === intake.pathId) ?? guide.paths[0];
  const score = scorePath(path);
  const wait = score.waitTime ?? ZERO_WAIT;
  const handsOn = score.handsOnTime ?? ZERO_HANDS;

  const stages: Stage[] = [];
  const why: Recommendation["why"] = [];
  const alternativesConsidered: Recommendation["alternativesConsidered"] = [];
  const blockers: string[] = [];
  const blockerShort: string[] = [];
  const confidences: Confidence[] = [score.confidence];

  /* Rule 1: blockers first ------------------------------------------ */
  const bv = path.gates.find((g) => g.gate === "business_verification");
  const bvBlocked = Boolean(bv) && !intake.hasRegisteredCompany;
  if (bv && bvBlocked) {
    blockers.push(
      `Your own ${app} app needs business verification for this use case, which requires a registered company: ${bv.detail}`,
    );
    blockerShort.push("business verification (a registered company)");
  }
  for (const paid of path.gates.filter((g) => g.gate === "paid_access")) {
    blockers.push(
      `This use case needs a paid plan or API tier${paid.requiresApproval ? " and the provider's approval" : ""}: ${paid.detail}`,
    );
    blockerShort.push(paid.requiresApproval ? "an approved paid tier" : "a paid plan");
  }

  /* Rules 2 and 8: Composio managed or not -------------------------- */
  const c = guide.composio;
  const cEvidence = c.evidence[0] ?? reasoning(`No source was recorded for Composio's ${app} support.`);
  const missingFor = (p: Path) => {
    const managed = c.managedScopes;
    if (!managed) return undefined;
    return p.scopes
      .filter((s) => !managed.includes(s.name) && !(s.satisfiedBy ?? []).some((b) => managed.includes(b)))
      .map((s) => s.name);
  };
  /**
   * Composio's managed app can serve this path for this developer: Composio
   * manages OAuth, branding doesn't matter, and the managed app either covers
   * the path's scopes or we don't know its scopes (then the plan says "try it
   * and check" rather than skipping managed: Composio's docs often don't list
   * them, and "you don't need your own app yet" is the most valuable answer).
   */
  const managedServes = (p: Path) => {
    const missing = missingFor(p);
    return c.managedOAuth === true && (missing === undefined || missing.length === 0) && !intake.needsOwnBrandOnConsent;
  };
  const missingScopes = missingFor(path);
  const managedUsable = managedServes(path);
  const coverageUnknown = c.managedOAuth === true && missingScopes === undefined;
  const scopeList = (p: Path) => listJoin(p.scopes.map((s) => s.name)) || "the permissions you need";

  /**
   * When the managed app covers a scope only through a broader one (e.g. full
   * mailbox access instead of send-only), users are asked for more than the
   * use case needs. Say so in the plan, not just in the risks.
   */
  const broaderNote = (p: Path): string => {
    const managed = c.managedScopes ?? [];
    const broader = p.scopes
      .filter((s) => !managed.includes(s.name))
      .map((s) => (s.satisfiedBy ?? []).find((b) => managed.includes(b)))
      .filter((b): b is string => Boolean(b));
    if (broader.length === 0) return "";
    return ` It asks users for broader access than this use case needs (${listJoin([...new Set(broader)])}); if that puts users off, your own app can ask for less.`;
  };

  if (!managedUsable) {
    const option = `Composio's managed ${app} app`;
    if (c.managedOAuth === false)
      alternativesConsidered.push({ option, whyNot: `Composio doesn't manage OAuth for ${app}, so you need your own app.` });
    else if (c.managedOAuth === "unknown")
      alternativesConsidered.push({ option, whyNot: `We couldn't confirm whether Composio manages OAuth for ${app}, so plan for your own app.` });
    else if (missingScopes !== undefined && missingScopes.length > 0)
      alternativesConsidered.push({ option, whyNot: `It doesn't request ${listJoin(missingScopes)}, which this use case needs.` });
    else
      alternativesConsidered.push({ option, whyNot: "Its consent screen shows Composio's name, and you need your own brand there." });
  }

  /* Rule 3: internal shortcut ---------------------------------------- */
  const internal = guide.internalApp;
  const internalUsable = intake.audience === "own_team" && internal?.available === true;

  /*
   * Rule 4 inputs: heavy permissions + a lighter path that still delivers
   * core value. Only the path the guide names as this one's lighter
   * alternative qualifies, and only if it really is lighter.
   */
  const heavy = (score.difficulty ?? 0) >= 4;
  const urgent = intake.deadline !== "flexible";
  const altPath = path.lighterAlternative
    ? guide.paths.find((p) => p.id === path.lighterAlternative!.pathId && p.id !== path.id)
    : undefined;
  const altScore = altPath ? scorePath(altPath) : undefined;
  const lighter =
    altPath && altScore?.difficulty !== undefined && altScore.difficulty < (score.difficulty ?? 0)
      ? { p: altPath, s: altScore, whatYouLose: path.lighterAlternative!.whatYouLose }
      : undefined;

  /*
   * Rule 6: start the slow gate today. Only the first waiting gate in the
   * sequence (and any gate marked parallel) can start now; later sequential
   * gates follow in order (e.g. Google starts the security assessment after
   * the review), so they're listed as "then …".
   */
  const startWaitingGates = (p: Path, s: PathScore) => {
    let chainStarted = false;
    p.gates.forEach((g, i) => {
      const b = s.breakdown[i];
      if (b.wait.maxDays === 0) return;
      if (g.gate === "business_verification" && bvBlocked) return; // can't start it yet
      const startsNow = b.parallel || !chainStarted;
      if (!b.parallel) chainStarted = true;
      const name = GATE_THE[g.gate];
      stages.push({
        when: "in_parallel",
        action: startsNow
          ? `Start ${name} today so the clock starts (${formatDays(b.wait)}): ${g.detail}`
          : `Then ${name} (${formatDays(b.wait)}): ${g.detail}`,
        owner: "human",
        evidence: g.time?.evidence ?? g.evidence,
      });
    });
  };

  /* Rule 7: name the switch triggers. */
  // Guide text may be full sentences ("You want X."); make each one a clause that reads after "when".
  const asClause = (s: string) => {
    const t = s.trim().replace(/[.;]+$/, "");
    return /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
  };
  const switchStage = (): Stage => {
    const own = c.whenToBringYourOwn.length > 0;
    return {
      when: "later",
      action: `Move to your own ${app} app.`,
      trigger: `when ${listJoin((own ? c.whenToBringYourOwn : DEFAULT_SWITCH_SIGNALS).map(asClause), "or")}`,
      owner: "human",
      evidence: own ? cEvidence : reasoning("General signals for outgrowing a shared OAuth app; not specific to this provider."),
    };
  };

  let headline: string;
  /** Whether the plan involves registering your own app for this path (so its timeline drivers matter). */
  let ownAppInPlan = true;
  let nowOnManaged = managedUsable;
  let nowPath: Path = path;
  let nowScore: PathScore = score;

  if (path.gates.length === 0 && !managedUsable) {
    /* Nothing found: say so honestly. */
    headline = `We couldn't confirm what ${app} requires for this use case; ask ${app} before you plan around it.`;
    stages.push({
      when: "now",
      action: guide.supportEmailDraft
        ? `Send the drafted question to ${app} (${guide.supportEmailDraft.channel}).`
        : `Ask ${app}'s developer support what registering an app for this use case requires.`,
      owner: "human",
      evidence: reasoning("No gates were found for this path."),
    });
  } else if (managedUsable) {
    /* Rule 2: managed first. The plan rests on Composio's facts, not on the
       own-app timeline, unless we also tell them to start their own review. */
    ownAppInPlan = false;
    confidences.length = 0;
    confidences.push(evidenceConfidence(c.evidence.map((e) => e.type)));
    if (coverageUnknown) {
      // We know Composio manages OAuth, not which permissions its app requests: a 2-minute check settles it.
      confidences.push("medium");
      stages.push({
        when: "now",
        action: `Connect a test account through Composio's managed ${app} app and check that it grants ${scopeList(path)}. Composio's docs don't list the permissions it requests. If it does, launch on it: there's nothing to register, and users will see Composio's name on the consent screen.`,
        owner: "either",
        evidence: cEvidence,
      });
      why.push({
        text: `Composio manages OAuth for ${app}, but its docs don't say which permissions its managed app requests, so check it covers this use case before you rely on it.`,
        evidence: cEvidence,
      });
    } else {
      stages.push({
        when: "now",
        action: `Launch on Composio's managed ${app} app. There's nothing to register; users will see Composio's name on the consent screen.${broaderNote(path)}`,
        owner: "either",
        evidence: cEvidence,
      });
      why.push({
        text: `Composio already manages OAuth for ${app}, and its managed app requests the permissions this use case needs.`,
        evidence: cEvidence,
      });
    }
    if (broaderNote(path))
      alternativesConsidered.push({
        option: `Your own ${app} app with only the permissions you need`,
        whyNot: `Users would see a narrower permission request, but it takes about ${formatMinutes(handsOn)} of hands-on work${wait.maxDays > 0 ? ` and ${formatDays(wait)} of waiting` : ""}. Switch if the broad request hurts sign-ups.`,
      });
    const scaleUp = intake.audience !== "own_team" && intake.launchUsers !== "under_100";
    if (scaleUp && wait.maxDays > 0) {
      ownAppInPlan = true;
      confidences.push(score.confidence);
      stages.push({
        when: "in_parallel",
        action: `Register your own ${app} app and start its review now (${formatDays(wait)} of waiting), so it's ready when you outgrow the shared app.`,
        owner: "human",
        evidence: path.gates.find((g) => g.gate === "app_review")?.evidence ?? path.gates[0]?.evidence ?? cEvidence,
      });
    }
    stages.push(switchStage());
    alternativesConsidered.push({
      option: `Register your own ${app} app first`,
      whyNot:
        wait.maxDays > 0
          ? `About ${formatMinutes(handsOn)} of hands-on work and ${formatDays(wait)} of waiting before launch, with no benefit yet.`
          : `About ${formatMinutes(handsOn)} of hands-on work with no benefit until you hit one of the switch signals.`,
    });
    headline = coverageUnknown
      ? `Try Composio's managed ${app} app first; check it grants the permissions you need, and if it does you don't need your own app yet.`
      : scaleUp && wait.maxDays > 0
        ? `Launch on Composio's managed ${app} app now, and start your own app's review in parallel.`
        : `Launch on Composio's managed ${app} app now; you don't need your own app yet.`;
    if (coverageUnknown && scaleUp && wait.maxDays > 0) headline += " Start your own app's review in parallel.";
  } else if (internalUsable && internal) {
    /* Rule 3: internal shortcut. */
    confidences.push(evidenceConfidence([internal.evidence.type]));
    stages.push({ when: "now", action: `Register a ${internal.label}. ${internal.detail}`, owner: "human", evidence: internal.evidence });
    stages.push({
      when: "later",
      action: `Make the app external and go through ${app}'s review.`,
      trigger: "when people outside your organization need to connect",
      owner: "human",
      evidence: internal.evidence,
    });
    why.push({ text: `Only your own team will use it, and ${app} offers an internal app type that skips review.`, evidence: internal.evidence });
    if (wait.maxDays > 0)
      alternativesConsidered.push({ option: `A public ${app} app`, whyNot: `Needs review (${formatDays(wait)}) that an internal app avoids.` });
    headline = `Use a ${internal.label} for your team; no review needed.`;
  } else if (heavy && urgent && lighter) {
    /* Rule 4: stage heavy permissions. */
    nowPath = lighter.p;
    nowScore = lighter.s;
    confidences.push(lighter.s.confidence);
    const heavyGates = path.gates.filter((g) => gateLevel(g) >= 4 && !lighter.p.gates.some((lg) => lg.gate === g.gate));
    const heavyText = listJoin(heavyGates.map(gateA)) || "a heavier review";
    const heavyEvidence = heavyGates[0]?.evidence ?? path.gates[0].evidence;
    const lightWait = lighter.s.waitTime ?? ZERO_WAIT;
    const lightOnManaged = managedServes(lighter.p);
    nowOnManaged = lightOnManaged;
    if (lightOnManaged) {
      confidences.push(evidenceConfidence(c.evidence.map((e) => e.type)));
      stages.push({
        when: "now",
        action: `Launch "${lighter.p.label}" on Composio's managed ${app} app. There's nothing to register; users will see Composio's name on the consent screen.${broaderNote(lighter.p)}`,
        owner: "either",
        evidence: cEvidence,
      });
      if (lightWait.maxDays > 0)
        stages.push({
          when: "in_parallel",
          action: `Register your own ${app} app and start its review today (${formatDays(lightWait)}), so the clock is running when you need more than the managed app gives you.`,
          owner: "human",
          evidence: lighter.p.gates.find((g) => g.gate === "app_review")?.evidence ?? lighter.p.gates[0]?.evidence ?? cEvidence,
        });
    } else {
      stages.push({
        when: "now",
        action: `Launch with "${lighter.p.label}" first: about ${formatMinutes(lighter.s.handsOnTime ?? ZERO_HANDS)} of hands-on work and ${formatDays(lightWait)} of waiting.`,
        owner: "human",
        evidence: lighter.p.gates[0]?.evidence ?? heavyEvidence,
      });
      startWaitingGates(lighter.p, lighter.s);
    }
    stages.push({
      when: "later",
      action: `Add "${path.label}". It needs ${heavyText} (${formatDays(wait)} in total), so start it as soon as you're sure you need it.`,
      trigger: `when a user needs "${path.label}"`,
      owner: "human",
      evidence: heavyEvidence,
    });
    why.push({ text: `"${path.label}" needs ${heavyText}, which takes ${formatDays(wait)}: longer than your deadline allows.`, evidence: heavyEvidence });
    why.push({ text: `What you give up until then: ${lighter.whatYouLose}`, evidence: reasoning("Follows from the permissions each use case requests.") });
    alternativesConsidered.push({
      option: `Wait for "${path.label}" approval before launching`,
      whyNot: `That's ${formatDays(wait)} of waiting, and you need to launch ${intake.deadline === "this_week" ? "this week" : "this month"}.`,
    });
    headline = lightOnManaged
      ? `Launch "${lighter.p.label}" on Composio's managed ${app} app now${lightWait.maxDays > 0 ? ", start your own app's review in parallel," : ""} and add "${path.label}" later; it needs ${heavyText} (${formatDays(wait)}).`
      : `Launch with "${lighter.p.label}" now and add "${path.label}" later; it needs ${heavyText} (${formatDays(wait)}).`;
  } else {
    /* Own app, straight through. */
    stages.push({
      when: "now",
      action: `Register your own ${app} app (about ${formatMinutes(handsOn)} of hands-on work).`,
      owner: "human",
      evidence: path.gates[0].evidence,
    });
    startWaitingGates(path, score);
    if (heavy && !urgent && lighter)
      alternativesConsidered.push({
        option: `Launch with "${lighter.p.label}" first`,
        whyNot: "Your deadline is flexible, so you can wait for full approval. Pick this if you need to launch sooner.",
      });
    // Only call it "waiting for approval" when the provider actually reviews something.
    const reviewed = path.gates.some(
      (g) => APPROVAL_GATES.includes(g.gate) || (g.gate === "paid_access" && g.requiresApproval),
    );
    headline =
      wait.maxDays > 0
        ? `Register your own ${app} app now: about ${formatMinutes(handsOn)} of hands-on work, then ${formatDays(wait)} of waiting${reviewed ? " for approval" : ""}.`
        : `Register your own ${app} app now: about ${formatMinutes(handsOn)} of hands-on work${reviewed ? "" : " and no review"}.`;
  }

  /* Rule 5: test-mode pilot ------------------------------------------ */
  if (!nowOnManaged && !internalUsable && nowPath.gates.length > 0) {
    const cap = nowPath.gates.find((g) => g.gate === "user_cap_until_approved" && g.userCap !== undefined);
    if (cap && capFits(intake.launchUsers, cap.userCap!) && (nowScore.waitTime?.maxDays ?? 0) > 0) {
      stages.push({
        when: "now",
        action: `Pilot in test mode with up to ${cap.userCap} users while you wait. They'll see an "unverified app" warning until approval. ${cap.detail}`,
        owner: "human",
        evidence: cap.evidence,
      });
      headline += ` Pilot with up to ${cap.userCap} test users meanwhile.`;
    }
  }

  /* Rule 1 again: blockers lead the headline ------------------------- */
  if (blockerShort.length > 0) {
    headline = managedUsable
      ? `${headline} Your own app is blocked until you have ${listJoin(blockerShort)}.`
      : `Blocked: your own ${app} app needs ${listJoin(blockerShort)}. ${headline}`;
  }

  if (ownAppInPlan && !(internalUsable && !managedUsable)) why.push(...path.drivers.slice(0, 3));

  return {
    headline,
    // stable sort: now, then in parallel, then later
    stages: stages
      .map((s, i) => ({ s, i }))
      .sort((a, b) => WHEN_ORDER.indexOf(a.s.when) - WHEN_ORDER.indexOf(b.s.when) || a.i - b.i)
      .map((x) => x.s),
    why,
    alternativesConsidered,
    blockers,
    confidence: lowest(...confidences),
  };
}

const WHAT_IF_ORDER: (keyof Intake)[] = [
  "pathId",
  "deadline",
  "needsOwnBrandOnConsent",
  "hasRegisteredCompany",
  "audience",
  "launchUsers",
];

function alternativesFor(guide: Guide, field: keyof Intake): Intake[keyof Intake][] {
  switch (field) {
    case "pathId":
      return guide.paths.map((p) => p.id);
    case "audience":
      return ["own_team", "customers_employees", "public"];
    case "launchUsers":
      return ["under_100", "100_to_1000", "over_1000"];
    case "deadline":
      return ["this_week", "this_month", "flexible"];
    default:
      return [true, false];
  }
}

/**
 * "What would change this": re-run the rules with one answer changed at a
 * time, and keep the changes that lead to a different plan.
 */
function whatIf(guide: Guide, intake: Intake, headline: string, max = 4): string[] {
  const out: string[] = [];
  const seen = new Set([headline]);
  for (const field of WHAT_IF_ORDER) {
    for (const value of alternativesFor(guide, field)) {
      if (value === intake[field]) continue;
      const alt = recommendCore(guide, { ...intake, [field]: value } as Intake).headline;
      if (seen.has(alt)) continue;
      seen.add(alt);
      out.push(`If ${describeIntakeChange(guide, field, value as never)}: ${alt}`);
      if (out.length >= max) return out;
    }
  }
  return out;
}

export function recommend(guide: Guide, intake: Intake): Recommendation {
  const core = recommendCore(guide, intake);
  return { ...core, whatWouldChangeThis: whatIf(guide, intake, core.headline) };
}
