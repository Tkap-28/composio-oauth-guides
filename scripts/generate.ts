/**
 * Run the agent from the terminal:
 *   npm run generate -- "Calendly" ["what the agent should do"]
 * Prints each stage, search and page read as it happens, then the cost, and
 * saves the guide to the Blob store (guides/<slug>.json) and to ./tmp/.
 * Costs real money (Anthropic API): roughly $1-3 per run.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { formatDays } from "../lib/format";
import { estimateCostUsd } from "../lib/agent/claude";
import type { AgentEvent } from "../lib/agent/events";
import { runAll } from "../lib/agent/pipeline";

// --local: write tmp/<slug>.json only (library drafts go to data/guides after review, not to Blob).
const args = process.argv.slice(2);
const local = args.includes("--local");
const [app, task] = args.filter((a) => a !== "--local");
if (!app) {
  console.error('Usage: npm run generate -- "App name" ["what the agent should do"]');
  process.exit(1);
}

const t0 = Date.now();
const secs = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s`;
const print = (e: AgentEvent) => {
  switch (e.type) {
    case "stage":
      console.log(`${secs()}  ${e.status === "start" ? "▶" : e.status === "done" ? "✓" : "✗"} ${e.stage}${e.detail ? ` (${e.detail})` : ""}`);
      break;
    case "search":
      console.log(`${secs()}      search: ${e.query}`);
      break;
    case "fetch":
      console.log(`${secs()}      read:   ${e.url}`);
      break;
    case "probe":
      console.log(`${secs()}      check:  ${e.check}\n              → ${e.result}`);
      break;
    case "note":
      console.log(`${secs()}      note:   ${e.text}`);
      break;
  }
};

runAll({ app, task }, print, { save: !local })
  .then((out) => {
    console.log(`\nEstimated cost: $${estimateCostUsd(out.usage).toFixed(2)} (${out.usage.inputTokens} in / ${out.usage.outputTokens} out tokens, ${out.usage.webSearches} searches, ${out.usage.webFetches} fetches)`);
    if (out.kind !== "guide") {
      console.log(`\nResult: ${out.kind}. ${out.resolved.note}`);
      for (const c of out.resolved.candidates) console.log(`  - ${c.name} (${c.website}): ${c.description}`);
      return;
    }
    const g = out.guide;
    mkdirSync("tmp", { recursive: true });
    // GENERATE_OUT lets two runs of the same app (e.g. a model comparison) write separate files.
    const file = `tmp/${process.env.GENERATE_OUT || g.slug}.json`;
    writeFileSync(file, JSON.stringify(g, null, 2));
    console.log(local ? `\nSaved: ${file} (not uploaded)` : `\nSaved: guides/${g.slug}.json in Blob, and ${file}`);
    console.log(`Composio manages OAuth: ${g.composio.managedOAuth}`);
    for (const p of g.paths)
      console.log(`  ${p.label}: difficulty ${p.difficulty}/5, wait ${p.waitTime ? formatDays(p.waitTime) : "?"}, confidence ${p.confidence}`);
    console.log(`Fact-check: ${JSON.stringify(g.verification)}`);
  })
  .catch((e) => {
    console.error(`\nFailed: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
