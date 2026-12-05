# OAuth Readiness Guides

Tells a developer adding "Connect your account" to an AI agent what it takes to get their own OAuth app approved by a provider: how hard it is, how long it takes (your work vs. waiting for approval), what can block you, and which steps an agent can do for you. Pick a ready-made guide, or type any app and watch an agent research one live.

**Live:** https://composio-oauth-guides-five.vercel.app

| Page | What it shows |
|---|---|
| [`/`](https://composio-oauth-guides-five.vercel.app) | Ready-made guides, and a box to research any app live |
| [`/guides/gmail`](https://composio-oauth-guides-five.vercel.app/guides/gmail) | A full guide. Answer the questions on the left and the plan changes |
| [`/evidence`](https://composio-oauth-guides-five.vercel.app/evidence) | What we checked by hand, and what the agent got wrong |
| `/generate?app=Calendly` | Live research, streamed step by step (about 3–5 minutes, about $1–1.30 per new app) |

## Scope, and why

**The question this answers:** *"When can I launch, and what could stop me?"* Setup ranges from a 5-minute form (GitHub) to months (reading Gmail needs a paid third-party security assessment). The expensive traps, such as scope tiers, business verification, partner programs and paid API tiers, tend to show up halfway through setup. Docs rarely put them in one place.

**What's in scope:** registering a provider OAuth app and getting it approved, for a developer building on Composio.
- Every guide first says whether you need your own app at all. Composio [manages OAuth](https://docs.composio.dev/toolkits/managed-auth) for 139 apps; for the other 548 you bring your own.
- Every guide also says when to switch from Composio's app to your own.

**What's out of scope:** writing the OAuth code itself, API-key-only integrations (noted, not guided), and keeping guides up to date automatically.

**Five ready-made guides, each picked to show a different kind of difficulty:**

| App | What makes it hard | Composio manages it? | Checked |
|---|---|---|---|
| GitHub | Nothing. The easy baseline: a form, no review | Yes | Setup tested by hand |
| Gmail | Scope tiers: sending needs Google verification; reading the inbox also needs a yearly security assessment (1–3 months) | Yes | Setup tested by hand |
| Slack | No review for private apps; Marketplace listing (7 days – 4 months) brings higher rate limits | Yes | Setup tested by hand |
| X (Twitter) | No managed app, and access is pay-to-use; some actions need an enterprise tier | **No: bring your own** | Agent-generated, sources checked |
| LinkedIn | Company Page access needs a partner program with an uncertain wait | Yes | Agent-generated, sources checked |

## Key decisions

1. **Ask about the use case first.** The permissions an app requests decide the timeline. Gmail "send" and "read the inbox" are different projects, so each guide shows one path per use case, and the plan changes as you answer.
2. **Say whether you need your own app at all.** That includes "start on Composio's managed app; switch when X happens" and "Composio doesn't cover this."
3. **Time is a forecast, split in two.** Hands-on time and waiting-for-approval time are shown separately, as ranges, with what drives them.
4. **Every claim says where it comes from:** `tested` (we did it), `official docs`, `developer reports`, `inferred` or `unknown`, with the source link and the date it was checked. "Unknown" is an allowed answer.
5. **The AI extracts facts; code computes the verdict.** Difficulty, time ranges, confidence and the recommended plan are calculated by fixed rules in [`lib/score.ts`](lib/score.ts) and [`lib/recommend.ts`](lib/recommend.ts). That makes them consistent across apps and testable. The model only writes app-specific wording, with evidence.
6. **A clear line between agent and human.** Every step is tagged 🤖 Agent, 👤 You, or Either. When something important is unknown, the agent drafts a support email for the developer to send.
7. **Lead with a plan:** what to do now, what to start today so the approval clock runs, what to put off, and what would change the plan.
8. **One pipeline for both modes.** Ready-made guides came from the same agent, then were checked by hand. Every difference found went into the [verification log](https://composio-oauth-guides-five.vercel.app/evidence).

## How the live agent works

```
  you type "Xero" (+ optionally what your agent should do there)
        │
  1. Resolve   which product? does it support OAuth?  (asks you to pick if the name is ambiguous)
        │
  2. Probe     free live checks, no credentials: OAuth discovery endpoints, whether the
        │      registration page loads, Composio's public managed-auth directory  → "tested"
        │
  3. Research  Claude (Opus 5.5) with web search + web fetch reads the provider's docs and
        │      recent developer reports, then submits a structured draft (validated with zod)
        │
  4. Verify    a separate pass re-reads each cited page and checks each claim against it.
        │      It can only downgrade a label (to inferred / unknown), never upgrade one.
        │
  5. Score     code computes difficulty, time, confidence and the plan; the guide is saved
               to Vercel Blob and gets its own shareable link
```

- **Four requests, not one.** Each stage runs as its own request (`/api/generate/{start,probe,research,finish}`) so it fits Vercel's 300-second function limit. Progress streams to the page as it happens.
- **Run state:** kept in Blob. A create-only lock file stops a stage from running twice.
- **Reuse:** a guide made in the last 7 days is reused instead of researched again.
- **Limits:** 3 live researches per visitor per hour, 20 per day for the whole site (`MAX_GENERATIONS_PER_DAY`).
- **If research is slow:** if the agent is still searching after about 2 min 20 s, it is told to write up what it has already read, and the gaps are marked unknown. The guide then says it may be incomplete. If the fact-check runs out of time, the guide is saved with those claims shown as "not checked".

## How it was checked

- **Setup attempts.** An agent drove the real registration forms in a browser, and I took over for sign-in, legal agreements and the final "create" clicks.
  - GitHub: created an OAuth app.
  - Google: created a project in Testing and confirmed the sensitive and restricted scope labels, the 100-user lifetime cap, and that Testing mode skips verification.
  - Slack: created an app and installed it in a workspace.
  - X: stopped at the developer agreement, which I chose not to accept.
- **Source checks.** Each claim was compared against the page it cites.
- **Results:** 31 entries on [`/evidence`](https://composio-oauth-guides-five.vercel.app/evidence) (12 from setup attempts): **10 confirmed, 16 corrected, 5 couldn't verify**.
- **A practice run on an unfamiliar app (Zoho CRM)** finished without errors. It said Composio had no managed app, which was wrong: Composio lists Zoho CRM under the shorter name "Zoho", with managed OAuth. The lookup now accepts a broader toolkit name when that toolkit's own Composio page names the app. This was checked on 7 apps against Composio's live docs, including "Notion Calendar", which correctly does not match "Notion".
- **One correction that changed a recommendation:** my first plan said Composio's managed Gmail app couldn't read the inbox. Composio's own docs list full mailbox access among its default scopes, so for many teams the right answer is "you don't need your own Gmail app yet."

## Limitations

- **Live guides have no hands-on setup attempts.** Their `tested` labels come only from the automatic probes; the rest is docs and developer reports.
- **Wait times are the weakest data.** Providers rarely publish them, so they rest on developer reports and on documented defaults in [`lib/gate-defaults.ts`](lib/gate-defaults.ts). Confidence drops when they do.
- **Providers change their policies.** Every claim is dated, but nothing re-checks old guides automatically yet.
- **Five ready-made guides, not hundreds.** Live research covers any other app at about $1–1.30 and 3–5 minutes each.
- **The slow-research fallback hasn't been tested end to end.** Automated tests cover its parts, but no real run has been cut short yet. It also only kicks in while the agent is still searching. If the agent's draft has the wrong format and must be redone late in the run, research can still hit the time limit: the Zoho CRM run finished 37 seconds under it.
- **Only one unfamiliar app was tried in a practice run** (Zoho CRM). Ambiguous names, apps without OAuth, and made-up apps have handling and automated tests, but no real practice run.
- **No Composio API key.** Composio's managed status comes from its public docs (the managed-auth directory and toolkit pages) rather than its API.

## What I'd build next

1. **A setup agent that submits the forms and follows up.** The setup attempts already showed the pattern: the agent fills the forms, and the developer takes over only for sign-in, legal terms and the final click. Waiting for approval is the most expensive part (weeks to months), so the agent would keep it moving:
   - **Prepare everything for review:** register the app, then draft the privacy policy, the reason for each permission, and the demo-video script Google asks for.
   - **Hand over at the 👤 steps the guide already marks:** sign-in, accepting terms, identity or payment details, and the final "submit for review".
   - **Follow up:** watch the review status and the reviewer's emails, draft replies for the developer to approve and send, and flag renewals such as Google's yearly security re-assessment.

   It never accepts terms, pays or sends anything without the developer's approval, and it respects providers' rules on automated sign-ups. Composio could use the same agent to get its own managed apps approved for more providers.
2. **Developers report their actual wait times back.** Guides would get more accurate with use. The same data would also rank which apps Composio should get its own managed approval for next: wait time × demand.
3. **An MCP server,** so coding agents can query guides directly while they set up an integration.
4. **Scheduled re-checks** of each guide's sources, to catch policy changes.

## Run it locally

```bash
git clone https://github.com/Tkap-28/composio-oauth-guides.git
cd composio-oauth-guides
npm install
cp .env.example .env.local   # then fill in the values (see below)
npm run dev                  # open http://localhost:3000
```

`.env.local` needs:

| Name | Needed for |
|---|---|
| `ANTHROPIC_API_KEY` | Live research (required for it) |
| `BLOB_READ_WRITE_TOKEN` | Saving live guides and the rate-limit counters (Vercel Blob) |
| `MAX_GENERATIONS_PER_DAY` | Optional. Site-wide daily cap; default 20, 0 turns live research off |
| `ANTHROPIC_MODEL` | Optional. Default `claude-opus-5-5` |
| `COMPOSIO_API_KEY` | Optional. Without it, Composio's public docs are used |

The ready-made guides work without any keys.

Other commands:

- `npm test`: unit tests (scoring, recommendations, intake, agent helpers, limits, Markdown export).
- `npm run test:live`: tests that call real services.
- `npm run generate -- <app> [what the agent should do]`: research a guide from the terminal.

**Stack:** Next.js 16 (App Router), TypeScript, Tailwind, the Anthropic SDK with server-side web search and web fetch, zod, Vercel Blob, Vitest. Deployed on Vercel.

**Where things live:**
- `lib/schema.ts`: the guide data model.
- `lib/score.ts` and `lib/recommend.ts`: the verdict.
- `lib/agent/`: the pipeline.
- `data/guides/`: the ready-made guides.
- `data/verification-log.json`: the evidence page.
