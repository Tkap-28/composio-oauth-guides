# Build plan: OAuth Readiness Guides

Budget: ~7 hours across 6 phases. Each phase ends with something that works and can be shown.

---

## 1. The problem, in one paragraph

A developer adding "Connect your Gmail / Slack / HubSpot" to their AI agent sometimes needs
their own OAuth app with that provider. They need one when Composio has no managed app for
it, or when they outgrow the shared one (rate limits, their own brand on the consent screen,
custom scopes, enterprise security reviews). Setup ranges from a 5-minute form (GitHub) to
months (Gmail read access needs a paid third-party security assessment). The developer's
real question is: **when can I launch, and what could stop me?** Docs are scattered, and
the expensive traps (scope tiers, business verification, partner programs, paid API tiers)
show up halfway through the setup.

## 2. Key product decisions

1. **Ask about the use case first.** The scopes an app requests decide the timeline.
   Example: Gmail `gmail.send` is Sensitive (verification only), while `gmail.readonly`
   is Restricted (verification plus a CASA security assessment, renewed every year). Every
   guide opens with "What does your agent need to do?" and shows a separate path per use case.
2. **Tell the developer whether they need their own app at all.** If Composio already
   manages OAuth for the app, say "start with managed; switch when you hit X."
3. **Show time as a forecast.** Hands-on time and waiting time are shown separately, as a
   range with a typical value, followed by the 2–3 factors that drive the timeline.
4. **Make every claim checkable.** Evidence labels on everything, plus a sources list with dates.
5. **The LLM extracts facts; code scores them.** This keeps difficulty and time
   consistent across 100 apps and auditable.
6. **Draw a clear line between agent and human.** Every step is tagged 🤖 agent / 👤 you.
   When something is unknown, the agent drafts a support email; the human sends it.
7. **Lead with a recommended path.** Before the guide loads, the developer answers 5 quick
   questions about their requirement. The top of the guide then shows a staged plan:
   what to do now, what to start in parallel, what to defer, and what would change the
   recommendation. Uncertain wait times become supporting evidence instead of the headline.
8. **One pipeline.** Library guides are agent-generated, then human-verified. Each
   difference between the agent's claim and reality goes into the verification log and
   becomes a test case for the agent.

## 3. Guide data model (`/lib/schema.ts`)

The schema is the product. Build it first.

```ts
type EvidenceType = "tested" | "official_docs" | "developer_reports" | "inferred" | "unknown";

type Evidence = {
  type: EvidenceType;
  url?: string;
  sourceTitle?: string;
  checkedAt: string;          // ISO date
  note?: string;              // short paraphrase of what the source says
};

type Gate =                    // things that add time or block launch
  | "self_serve"               // form only, no review
  | "developer_account"        // separate dev account / sandbox / workspace needed
  | "app_review"               // provider reviews the app (brand/scope verification)
  | "security_assessment"      // e.g. Google CASA
  | "business_verification"    // registered legal entity proof
  | "partner_program"          // application to a partner/marketplace program
  | "paid_access"              // paid plan or paid API tier required
  | "user_cap_until_approved"; // e.g. limited test users before approval

type Path = {
  id: string;
  label: string;               // "Send email only"
  scopes: { name: string; tier: string; why: string; evidence: Evidence }[];
  gates: { gate: Gate; detail: string; evidence: Evidence }[];
  // computed by code from gates (§4), not by the model:
  difficulty?: 1 | 2 | 3 | 4 | 5;
  handsOnTime?: { minMinutes: number; maxMinutes: number };
  waitTime?: { minDays: number; maxDays: number; typicalDays?: number };
  confidence?: "high" | "medium" | "low";
  drivers: { text: string; evidence: Evidence }[]; // "why it takes this long"
};

type Guide = {
  slug: string;
  appName: string;
  website: string;
  developerDocsUrl?: string;
  generatedAt: string;
  status: "agent_generated" | "human_verified";
  oauth: {
    supported: boolean | "unknown";
    protocol?: "oauth2" | "oauth1a" | "other";
    alternatives?: string[];   // "API key", "Personal access token"
    evidence: Evidence[];
  };
  composio: {
    managedOAuth: boolean | "unknown";
    whenToBringYourOwn: string[];
    evidence: Evidence[];
  };
  paths: Path[];               // one per use case, 1–3
  prerequisites: { text: string; kind: string; evidence: Evidence }[];
  steps: {
    n: number; title: string; detail: string;
    owner: "agent" | "human" | "either";
    agentHelp?: string;        // what the agent can pre-fill or draft
    formValues?: { field: string; value: string }[]; // e.g. redirect URI
    url?: string; estMinutes?: number; pathIds: string[];
    evidence: Evidence;
  }[];
  risks: { risk: string; mitigation: string; evidence: Evidence }[];
  unknowns: { question: string; whyItMatters: string; evidence: Evidence }[];
  supportEmailDraft?: { channel: string; subject: string; body: string };
  probes: { check: string; result: string; at: string }[]; // live checks actually run
  sources: { url: string; title: string; checkedAt: string; type: EvidenceType }[];
};
```

### Intake and recommendation

```ts
type Intake = {
  pathId: string;                                   // what the agent needs to do
  audience: "own_team" | "customers_employees" | "public";
  launchUsers: "under_100" | "100_to_1000" | "over_1000";
  deadline: "this_week" | "this_month" | "flexible";
  hasRegisteredCompany: boolean;
  needsOwnBrandOnConsent: boolean;
};

type Recommendation = {
  headline: string;            // one sentence a developer can act on
  stages: {
    when: "now" | "in_parallel" | "later";
    action: string;
    trigger?: string;          // for "later": "when a customer needs read access"
    owner: "agent" | "human" | "either";
    evidence: Evidence;
  }[];
  why: { text: string; evidence: Evidence }[];
  alternativesConsidered: { option: string; whyNot: string }[];
  whatWouldChangeThis: string[];
  blockers: string[];          // shown first if non-empty
  confidence: "high" | "medium" | "low";
  developerReports?: { summary: string; sampleSize: number; window: string }; // e.g. "3 of 5 reports in last 12 months said 2–4 weeks"
};
```

The guide JSON stores facts only. The recommendation is computed per visitor from
Guide + Intake, so the same guide serves every developer.

Validate the agent's output against this schema (use zod). If validation fails, retry once
with the error message. If it fails again, show a partial guide with the gaps marked unknown.

## 4. Scoring rubric (`/lib/score.ts`, deterministic)

Difficulty = the hardest gate on the path:

| Level | Label | Triggered by |
|---|---|---|
| 1 | Instant | only `self_serve` |
| 2 | Account setup | `developer_account` |
| 3 | Light review | `app_review` or `user_cap_until_approved` |
| 4 | Heavy review | `security_assessment` or `business_verification` |
| 5 | Gated access | `partner_program` or `paid_access` with approval |

Time: each gate has a default hands-on range and wait range in `/lib/gate-defaults.ts`.
Each default carries its own evidence note. When the research finds an app-specific figure
with evidence, it overrides the default. Total wait time = the sum of sequential gates.

Confidence = high if most gates are backed by `tested`/`official_docs`; medium if the time
figures rest on `developer_reports`; low if any gate is `inferred`/`unknown`.

Write unit tests for this file. It is small, deterministic and easy to prove correct.

### Recommendation rules (`/lib/recommend.ts`, deterministic)

Rules choose the plan's structure; the model only writes app-specific wording, with evidence.
Starting rules (extend as research shows patterns):

1. **Blockers first.** If the path needs `business_verification` and there is no registered
   company, or needs `paid_access`, put it in `blockers` and say so in the headline.
2. **Managed first.** If Composio manages OAuth for the app, the managed scopes cover the
   path, and the developer doesn't need their own brand: "Now: launch on Composio managed."
   If the audience is customers/public at 100+ users or enterprise: "In parallel: register
   your own app and start review."
3. **Internal shortcut.** If the audience is `own_team` and the provider offers an
   internal/workspace-only app type that skips review, recommend it. (Verify per provider,
   e.g. Google Workspace "Internal" user type.)
4. **Stage heavy permissions.** If the path includes a `security_assessment` or heavy review
   and the deadline is `this_week`/`this_month`: recommend launching on the lightest path
   that delivers core value now, and move the heavy scope to "later" with a trigger.
5. **Test-mode pilot.** If launch users fit the provider's pre-approval user cap, recommend
   a pilot in test mode now, warning about the "unverified app" screen.
6. **Always start the slow gate today.** Any gate with wait time goes in "in_parallel" so
   the clock starts immediately.
7. **Name the switch triggers.** When the plan says "launch on Composio managed", list the
   concrete signals that mean it's time to move to your own app: hitting shared rate
   limits, an enterprise security review asking who holds the tokens, consent-screen
   drop-off from showing Composio's name, or needing a scope the managed app doesn't request.
8. **Say when Composio isn't the answer.** If Composio has no toolkit for the app, or the
   managed app can't serve the use case, say so plainly and give the full own-app path.

Developer reports: count only the last 12 months, show the sample size, and never let them
raise confidence above "medium".

## 5. Agent pipeline (`/lib/agent/`)

Runs server-side. Streams progress events to the browser as Server-Sent Events.

**Stage 1 — Resolve (≈10s).** Turn "hubspot" or "hubspot.com" into a single app, its
official developer docs domain, and whether it supports OAuth at all. If the name is
ambiguous, ask the user to pick. If the app has no OAuth, return early with a short guide:
"No OAuth: use API key / PAT instead," with evidence.

**Optional task description (decision 2026-12-04).** Next to the app name, the developer can
type what their agent should do in the app (e.g. "read new invoices and post a summary").
The use case decides the timeline, so this is the most valuable context we can collect.
- The research stage uses it to find the exact permissions that task needs, and makes it
  one of the guide's paths (still 1–3 paths in total).
- The model only maps the description to scopes, with evidence; code still computes the
  plan (rule 3). The guide shows the mapping and its reasoning so the developer can check it.
- If the description is empty, research the 1–3 most common use cases, as before.
- Caching: reuse a cached guide only if one of its paths covers the described task;
  otherwise research that task and add it as a path.

**Stage 2 — Probe (≈5s, real checks with no credentials).** These count as `tested` evidence:
- Fetch `/.well-known/openid-configuration` and `/.well-known/oauth-authorization-server`
  on likely domains, and record the endpoints found.
- Check that the developer console and app-registration URLs resolve, and whether they sit
  behind a login.
- Check Composio. Decision (2026-12-04): run without a Composio API key for now. Tejas's
  account only offers `ck_` keys, which appear to be Composio Connect consumer keys and are
  rejected (401) by the developer API. So the agent reads Composio's public
  [managed OAuth app directory](https://docs.composio.dev/toolkits/managed-auth) (is the
  toolkit managed?) and the toolkit's docs page (default scopes, limits), labelled
  `official_docs`. If a valid Platform project key (`ak_`, `x-api-key`) is added later, call
  `GET /api/v3.1/toolkits/{slug}` and read `composio_managed_auth_schemes` (labelled
  `tested`); on any error, fall back to the docs and record the failed call as a probe.
Record every probe in `guide.probes`.

**Stage 3 — Research (≈60–120s).** Claude with web search + web fetch. Instruct it to find,
in priority order:
1. The official "register an app" or "create OAuth app" page.
2. Scope list and any sensitivity tiers.
3. Review, verification, marketplace or partner requirements, and what triggers them.
4. Business verification, paid plan or paid API tier requirements.
5. Limits before approval (test users, unverified warnings, rate limits for unlisted apps).
6. Real wait times reported by developers (forums, GitHub issues, community threads),
   labelled `developer_reports`.
It ends by calling a `submit_guide` tool whose input is the Guide schema (structured output).

**Stage 4 — Verify (≈30s, separate model call).** A second "verifier" call receives the
draft guide and the fetched source text. For each claim it answers: supported by the cited
source, or not? Unsupported claims are downgraded to `inferred` or `unknown`. Stream the
result: "Checked 18 claims — 15 supported, 3 downgraded."

**Stage 5 — Score and save.** Run `score.ts`, save JSON to Vercel Blob at
`guides/<slug>.json`, and redirect to `/guides/<slug>`.

**Caching:** if a guide for that slug is less than 7 days old, show it immediately with a
"Regenerate" button.

**Cost and abuse guard:** the live endpoint is public, so add a per-IP limit (e.g. 3 per
hour) and a daily global cap (`MAX_GENERATIONS_PER_DAY` env var). Show a friendly message
when a limit is hit.

**Function time limits:** research can take 2–3 minutes. Check Vercel's current max
function duration for the account's plan and set `maxDuration` accordingly. If it's too
short, run the job in the background and have the page poll for the result.

## 6. Pages

1. **`/` Home.** Search box ("App name or website") plus an optional "What should your agent
   do in this app?" box, the library grid (app, difficulty badge, wait-time range), and a
   one-line explanation of what this is.
2. **`/generate?app=…&task=…` Live generation.** A stage checklist that fills in as events stream:
   resolving → probing → researching (show the URLs it reads) → verifying → scoring.
   This is the screen they'll watch live in the interview, so make the agent's work visible.
3. **`/guides/[slug]` The guide.** Sections in this order:
   - Intake: 5 quick questions (chips, about 30 seconds, sensible defaults, can skip).
     Answers are stored in the URL query string so a shared link shows the same plan.
   - **Recommended path card:** blockers (if any), headline, Now / In parallel / Later
     stages, why, alternatives considered, "what would change this", confidence.
   - Use-case selector (tabs per path). Everything below updates for the chosen path.
   - Verdict card: difficulty, hands-on time, wait time, confidence, top 2–3 drivers.
   - "Do you need your own app?" (Composio managed status + when to switch), opening with a
     short explainer (decision 2026-12-04): what a provider OAuth app is, how it relates to
     the developer's integration and each user's connection, managed vs. your own app, and
     that switching apps later means users reconnect. Sourced from Composio's docs. The home
     page states the directory split (139 managed / 548 bring-your-own).
   - Prerequisites checklist.
   - Steps, tagged 🤖/👤, with copyable form values.
   - Risks and mitigations.
   - Unknowns, plus the drafted support email (copy button).
   - What we actually checked (probes), and sources with dates.
   - Share bar: copy link · copy as Markdown (for Slack/Notion/PRs) · "copy for your
     coding agent" (Markdown checklist) · print/PDF.
   - Evidence labels shown as small colored chips on each claim.
4. **`/evidence` Verification log.** A table of claim · what the agent said · what we
   found · source or test · outcome (confirmed / corrected / could not verify). This page
   directly answers "check a sample of the guidance against real sources."

## 7. Library apps (5, picked so each has a different challenge)

| App | Expected challenge (hypothesis — verify) | Why include |
|---|---|---|
| GitHub | Self-serve, minutes | Baseline: the easy case |
| Gmail (Google) | Scope tiers: send = sensitive, read = restricted + CASA | Shows the use-case selector changing the timeline |
| Slack | Distribution, plus Marketplace vs. non-Marketplace rate limits | Links to Composio's own Standard/Legacy managed apps |
| X (Twitter) | Not Composio-managed; paid API tier (verify on X's current docs) | The common case: bring your own app, and it costs money |
| LinkedIn | Partner program for some APIs | Gated access with uncertain timing |

Decision (2026-12-04): X replaces HubSpot. Composio's [managed OAuth directory](https://docs.composio.dev/toolkits/managed-auth)
lists 139 toolkits with Composio-managed OAuth and 548 where the developer must bring their own app,
but all five original picks were managed. X is BYO, so the library now shows the case most developers
actually face. HubSpot's challenge (a developer account) was the mildest of the five.

Alternates if one is blocked: Xero (BYO), Meta/Instagram (business verification), HubSpot.

## 8. Human verification (Tejas does this, ~1.5h)

Free accounts only. Do not submit anything for real approval. Keep secrets out of screenshots.
1. **GitHub:** create an OAuth app. Time it. Note every field.
2. **Google Cloud:** create a project and configure the OAuth consent screen. Add
   `gmail.send` and `gmail.readonly` and screenshot how the console labels each tier.
   Note the test-user limit and the "unverified app" behaviour.
3. **Slack:** create an app and look at the distribution / Marketplace requirements.
4. **X:** create a developer account and an app; record which API tier is needed and its price.
5. **Required: agent attempts first.** For every app above, a browser agent (Claude in Chrome)
   drives the real setup forms before Tejas does anything by hand. Tejas only signs in, and
   only he clicks final submit/create buttons. Record for each step: did the agent complete it,
   where did it stop, and why (login, CAPTCHA, payment, legal acceptance, a judgment call).
   This becomes `tested` evidence and is the ground truth for each step's 🤖/👤 owner tag.
   (Assignment: "Use agents to investigate and attempt as much of the setup process as practical.")

For each one, compare the agent's guide with what actually happened. Log every difference
in `/data/verification-log.json`, fix the guide, and mark it `human_verified`. If the agent
was wrong, adjust the research prompt and note the change.

## 9. Phases

| # | Phase | Time | Done when |
|---|---|---|---|
| 0 | Accounts + project setup: GitHub repo, Vercel, Anthropic API key, optional Composio key, Next.js app deployed as "hello world" | 30m | A live URL loads |
| 1 | Schema + scoring + recommendation rules (with tests) + one hand-written Gmail guide rendered on `/guides/gmail` with intake | 1.5h | Changing intake answers changes the recommended plan |
| 2 | Agent pipeline (resolve → probe → research → verify → score) + streaming `/generate` page | 2h | Typing "Calendly" produces a saved guide at a URL |
| 3 | Generate the 5 library guides with the agent; agent setup attempts + human verification (§8); verification log | 1.5h | `/evidence` shows real corrections and where the agent handed over |
| 4 | Home page, share bar, Markdown export, evidence chips, polish (cut "copy for coding agent" and print if short on time). Stretch: on library guides, an optional "describe it in your own words" box that maps the description to a use case and shows the mapping for the developer to confirm | 45m | Guide can be shared and read without explanation |
| 5 | Dry-run 8 unfamiliar apps (e.g. Calendly, Zoho CRM, Xero, Canva, Strava, Airtable, an API-key-only app, a nonexistent app); fix failures; README | 1h | No crashes; honest failure messages |

## 10. Edge cases the agent must handle

- The app has no OAuth (API key only) → say so clearly and point to the alternative.
- The name is ambiguous ("Notion" vs "Notion Calendar") → ask the user to pick.
- The app doesn't exist or has no public developer program → say so.
- Enterprise-only access ("contact sales" / partner agreement) → difficulty 5, low confidence,
  support email drafted.
- Docs contradict each other → show both, mark as unknown, explain.
- The research hits the time limit → return a partial guide with the gaps marked unknown.

## 11. README (required by the assignment)

1. What it is (2 lines) + live link.
2. Setup: clone, `.env.local` keys needed (names only), `npm install`, `npm run dev`.
3. Key decisions: the 7 items in §2, one line each.
4. How the agent works (stages diagram).
5. Evidence approach + link to `/evidence`.
6. Limitations: no logged-in setup attempts for live guides; wait times rest on developer
   reports; provider policies change; 5 library apps, not 100; cost per generation.
7. What I'd build next: developers report actual wait times back, so the library improves
   with use. That data also ranks which apps Composio should get its own managed approval
   for next (wait time × developer demand). Also: an MCP server so coding agents can query
   guides directly; scheduled re-checks to catch policy changes.

## 12. Interview demo script (5 min)

1. Gmail guide, "Read the inbox", a startup launching this month to customers: the plan
   says "launch on Composio's managed Gmail app now; you don't need your own app yet"
   (Composio's managed app already requests full mailbox access). Change one answer, "must
   users see your own brand?" to yes, and the plan jumps to "launch send-only now, add
   inbox reading later; it needs a security assessment (1–3 months)". Then pick "Manage
   settings and filters" to show "Composio doesn't cover this". (Corrected 2026-12-04: the
   original script assumed managed couldn't read the inbox; see /evidence.)
2. `/evidence`: one claim the agent got right, one it got wrong, and how that was caught.
3. Live: they type an app. Narrate the stages as they stream.
4. Open the generated guide: point to the unknowns and the drafted support email.
