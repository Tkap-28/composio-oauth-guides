import { describe, expect, it } from "vitest";
import { getLibraryGuide } from "../library";
import { Guide } from "../schema";
import { findBroaderToolkit, findToolkit, pageNamesApp, parseDirectory, toolkitFaq } from "./composio";
import { assembleGuide } from "./pipeline";
import { isSafePublicUrl } from "./probes";
import { appendTurn, completedBlocks } from "./claude";
import { partialNotice, ResearchDraft } from "./research";
import { applyVerdicts, extractClaims } from "./verify";

describe("probe safety: only public https hostnames", () => {
  it.each([
    ["https://auth.calendly.com/.well-known/openid-configuration", true],
    ["https://developer.calendly.com", true],
    ["http://calendly.com", false], // not https
    ["https://localhost/x", false],
    ["https://127.0.0.1/x", false],
    ["https://169.254.169.254/latest/meta-data", false], // cloud metadata
    ["https://[::1]/x", false],
    ["https://intranet/x", false], // single label
    ["https://db.internal/x", false],
    ["https://user:pw@example.com/x", false],
    ["https://example.com:8443/x", false],
    ["not a url", false],
  ])("%s -> %s", (url, ok) => expect(isSafePublicUrl(url)).toBe(ok));
});

const DIRECTORY = `# Managed OAuth apps
## Composio-managed OAuth available (2)
| Toolkit | Slug |
| --- | --- |
| [Calendly](/toolkits/calendly.md) | \`CALENDLY\` |
| [Google Calendar](/toolkits/googlecalendar.md) | \`GOOGLECALENDAR\` |
## Bring your own OAuth app (3)
| Toolkit | Slug |
| --- | --- |
| [Calendly MCP](/toolkits/calendly_mcp.md) | \`CALENDLY_MCP\` |
| [Xero](/toolkits/xero.md) | \`XERO\` |
| [X](/toolkits/x.md) | \`X\` |
`;

describe("Composio directory", () => {
  const entries = parseDirectory(DIRECTORY);
  it("reads both tables", () => {
    expect(entries).toHaveLength(5);
    expect(entries.find((e) => e.slug === "XERO")?.managed).toBe(false);
  });
  it("matches exact names and slugs, preferring the managed toolkit", () => {
    expect(findToolkit(entries, "Calendly")?.slug).toBe("CALENDLY");
    expect(findToolkit(entries, "google calendar")?.slug).toBe("GOOGLECALENDAR");
    expect(findToolkit(entries, "Xero")?.managed).toBe(false);
  });
  it("doesn't guess from short or unlisted names", () => {
    expect(findToolkit(entries, "Zoho CRM")).toBeUndefined();
    expect(findToolkit(entries, "Go")).toBeUndefined();
  });
  it("offers a broader toolkit only as a candidate, confirmed by its page", () => {
    const withZoho = [...entries, { name: "Zoho", slug: "ZOHO", managed: true }, { name: "Notion", slug: "NOTION", managed: true }];
    expect(findBroaderToolkit(withZoho, "Zoho CRM")?.slug).toBe("ZOHO");
    expect(findBroaderToolkit(withZoho, "Zoho")).toBeUndefined(); // exact names are findToolkit's job
    expect(findBroaderToolkit(withZoho, "Xerox")).toBeUndefined(); // whole words only
    const zohoPage = "# Zoho\n### How do I set up custom OAuth credentials for Zoho CRM?";
    expect(pageNamesApp(zohoPage, "Zoho CRM")).toBe(true);
    expect(pageNamesApp("# Notion\nConnect your Notion workspace.", "Notion Calendar")).toBe(false);
    expect(pageNamesApp("zoho-crm setup", "Zoho CRM")).toBe(true);
  });
  it("extracts the FAQ section and drops screenshots", () => {
    const md = "# X\nintro\n## Frequently Asked Questions\nUse your own app.\n![shot](/a.webp)\nMore.\n## Tools\nlots";
    expect(toolkitFaq(md)).toBe("## Frequently Asked Questions\nUse your own app.\nMore.");
  });
});

/** The Gmail library guide, reshaped as if the research agent had submitted it. */
function gmailDraft(): ResearchDraft {
  const g = getLibraryGuide("gmail")!;
  const { slug: _s, generatedAt: _g, status: _st, probes: _p, ...rest } = g;
  return ResearchDraft.parse({
    ...rest,
    paths: g.paths.map(({ difficulty: _d, handsOnTime: _h, waitTime: _w, confidence: _c, ...p }) => p),
  });
}

describe("fact-check bookkeeping", () => {
  it("only checks claims that cite a source as official docs or developer reports", () => {
    const claims = extractClaims(gmailDraft());
    expect(claims.length).toBeGreaterThan(5);
    expect(claims.length).toBeLessThanOrEqual(30);
    for (const c of claims) {
      expect(c.evidence.url).toBeTruthy();
      expect(["official_docs", "developer_reports"]).toContain(c.evidence.type);
    }
  });

  it("downgrades unsupported claims, annotates partial ones, never upgrades", () => {
    const draft = gmailDraft();
    const claims = extractClaims(draft);
    const [a, b, c, d] = claims;
    const s = applyVerdicts(
      claims,
      [
        { id: a.id, verdict: "supported", note: "ok" },
        { id: b.id, verdict: "not_supported", note: "page says 30 days" },
        { id: c.id, verdict: "partly", note: "only for EU" },
        { id: d.id, verdict: "could_not_fetch", note: "" },
      ],
      new Set(),
    );
    expect(b.evidence.type).toBe("inferred");
    expect(b.evidence.note).toMatch(/Fact-check: the cited page doesn't support this\. page says 30 days/);
    expect(c.evidence.type).not.toBe("inferred");
    expect(c.evidence.note).toMatch(/only partly supported/);
    expect(s.supported).toBe(1);
    expect(s.downgraded).toBe(1);
    expect(s.partly).toBe(1);
    expect(s.checkedClaims).toBe(3);
    expect(s.couldNotCheck).toBe(claims.length - 3); // the unfetched one + every claim without a verdict
  });
});

describe("assembling the final guide", () => {
  it("sets code-owned fields, uses our Composio check, scores, and passes the schema", () => {
    const draft = gmailDraft();
    draft.composio.managedOAuth = false; // what the model said; our check wins
    const g = assembleGuide({
      resolved: {
        status: "found",
        appName: "Gmail",
        slug: "gmail-test",
        website: "https://mail.google.com/",
        oauthSupported: true,
        authAlternatives: [],
        authHosts: [],
        candidates: [],
        note: "",
      },
      draft,
      probes: {
        probes: [{ check: "GET x", result: "HTTP 200", at: "2026-12-04T00:00:00Z" }],
        composio: {
          managedOAuth: true,
          toolkitSlug: "GMAIL",
          evidence: [{ type: "official_docs", url: "https://docs.composio.dev/toolkits/managed-auth", checkedAt: "2026-12-04" }],
          probes: [],
        },
      },
      task: "read invoices",
      verification: { checkedClaims: 10, supported: 8, partly: 1, downgraded: 1, couldNotCheck: 2 },
      usage: { inputTokens: 100_000, outputTokens: 10_000, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 5, webFetches: 8 },
      startedAt: Date.now() - 90_000,
    });
    expect(Guide.safeParse(g).success).toBe(true);
    expect(g.slug).toBe("gmail-test");
    expect(g.status).toBe("agent_generated");
    expect(g.composio.managedOAuth).toBe(true);
    expect(g.paths.every((p) => p.difficulty !== undefined)).toBe(true);
    expect(g.generation?.estimatedCostUsd).toBe(0.65); // 100k*$4 + 10k*$20 per M + 5 searches*$0.01
    expect(g.task).toBe("read invoices");
  });
});

describe("Composio scopes we couldn't read", () => {
  it("an empty managed-scope list becomes unknown, so the plan never claims managed lacks a scope", () => {
    const draft = gmailDraft();
    draft.composio.managedScopes = [];
    const g = assembleGuide({
      resolved: { status: "found", appName: "Gmail", slug: "g", website: "https://mail.google.com/", oauthSupported: true, authAlternatives: [], authHosts: [], candidates: [], note: "" },
      draft,
      probes: { probes: [], composio: { managedOAuth: true, evidence: [], probes: [] } },
      verification: { checkedClaims: 0, supported: 0, partly: 0, downgraded: 0, couldNotCheck: 0 },
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0, webFetches: 0 },
      startedAt: Date.now(),
    });
    expect(g.composio.managedScopes).toBeUndefined();
  });
});

describe("partial research: what an interrupted response may send back", () => {
  const blocks = [
    { type: "thinking", thinking: "", signature: "sig" },
    { type: "server_tool_use", id: "srv_1", name: "web_search", input: { query: "a" } },
    { type: "web_search_tool_result", tool_use_id: "srv_1", content: [] },
    { type: "text", text: "Found the scopes page." },
    { type: "server_tool_use", id: "srv_2", name: "web_fetch", input: { url: "https://x.dev" } }, // result never arrived
    { type: "tool_use", id: "tu_1", name: "submit_guide", input: {} }, // half-written submit
  ] as unknown as Parameters<typeof completedBlocks>[0];

  it("keeps finished blocks and drops calls whose results never arrived", () => {
    expect(completedBlocks(blocks).map((b) => b.type)).toEqual(["thinking", "server_tool_use", "web_search_tool_result", "text"]);
  });

  it("merges into the previous turn when the role repeats (after pause_turn)", () => {
    const messages: Parameters<typeof appendTurn>[0] = [
      { role: "user", content: "research X" },
      { role: "assistant", content: [{ type: "text", text: "a" }] },
    ];
    appendTurn(messages, "assistant", [{ type: "text", text: "b" }]);
    appendTurn(messages, "user", [{ type: "text", text: "wrap up" }]);
    appendTurn(messages, "assistant", []); // nothing to add: no empty turn
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(messages[1].content).toHaveLength(2);
  });

  it("the partial-guide notice is a valid unknown", () => {
    const n = partialNotice("2026-12-05");
    expect(n.evidence.type).toBe("unknown");
    expect(Guide.shape.unknowns.element.safeParse(n).success).toBe(true);
  });
});
