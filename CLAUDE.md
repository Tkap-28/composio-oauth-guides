# CLAUDE.md — OAuth Readiness Guides (Composio APM take-home)

Read this at the start of every session. The full build plan is in PLAN.md.

## What we're building
A web app that tells a developer building an AI agent how to get a provider OAuth app
(e.g. Google, Slack, HubSpot) registered and approved: how hard it is, how long it will take
(hands-on time vs. waiting for approval), what can block them, and what an agent can do vs.
what they must do themselves.

Two modes:
1. A library of pre-built guides (5 apps for this take-home).
2. Live generation: a developer types any app name or website, an agent researches it in
   real time (progress streamed to the screen) and publishes a shareable guide at a URL.

## About the person you're working with
Tejas is the product owner and is non-technical. Explain every step in plain language,
tell him exactly what to click or run, and say what he should see when it works.
Never assume he knows a command. One step at a time; confirm before moving on.

## Non-negotiable rules
1. Evidence on every claim. Every fact in a guide carries an evidence label:
   `tested` | `official_docs` | `developer_reports` | `inferred` | `unknown`,
   plus a source URL and the date it was checked where one exists.
   Never present an inferred or guessed fact as `official_docs`.
2. "Unknown" is an allowed, honest answer. Prefer it over a confident guess.
3. The LLM extracts facts. Code computes the verdict. Difficulty level, time ranges and the
   structure of the recommended path are calculated deterministically from the extracted
   gates and the developer's intake answers (see PLAN.md §4), never written freehand by the
   model. The model may only write app-specific wording, with evidence.
4. No secrets in the repo. API keys live in `.env.local` (gitignored) and in Vercel
   environment variables. Never print a key. Never commit client secrets from test OAuth apps.
5. Verify current docs before using any external API. Model names, Anthropic tool versions
   (web search / web fetch), Composio SDK methods and Vercel limits change — check the
   current documentation rather than relying on memory.
6. Recommend what is best for the developer, including "you don't need your own app yet"
   and "Composio doesn't cover this". Trust is the product.
7. Keep it a focused working slice. Do not add features outside PLAN.md without asking.

## Tech stack
- Next.js (App Router) + TypeScript + Tailwind, deployed on Vercel
- Anthropic API (Claude) with server-side web search + web fetch tools for the agent
- Vercel Blob for storing generated guides (JSON)
- Composio SDK (optional key) to check whether Composio already manages OAuth for an app
- Library guides committed as JSON in `/data/guides/`
