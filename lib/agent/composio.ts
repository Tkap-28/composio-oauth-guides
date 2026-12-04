/**
 * "Does Composio manage OAuth for this app?" (PLAN.md §5 Stage 2).
 *
 * Without a Composio Platform key we read Composio's public docs, which are
 * official_docs evidence: the managed OAuth directory (139 managed / 548
 * bring-your-own at the time of writing) and the toolkit's own page, which
 * states "Composio-managed OAuth available? Yes/No" and describes default
 * scopes in prose. If COMPOSIO_API_KEY is a valid Platform key we also call
 * the API (tested evidence); any error falls back to the docs.
 */
import type { Evidence } from "../schema";
import type { Emit } from "./events";
import { safeFetch, type Probe } from "./probes";

const DIRECTORY_URL = "https://docs.composio.dev/toolkits/managed-auth";
const DIRECTORY_MD = `${DIRECTORY_URL}.md`;

export type DirectoryEntry = { name: string; slug: string; managed: boolean };

/** Parse the directory's two tables: "Composio-managed OAuth available" and "Bring your own OAuth app". */
export function parseDirectory(md: string): DirectoryEntry[] {
  const out: DirectoryEntry[] = [];
  let section: "managed" | "byo" | undefined;
  for (const line of md.split("\n")) {
    if (/^##\s+Composio-managed OAuth available/i.test(line)) section = "managed";
    else if (/^##\s+Bring your own OAuth app/i.test(line)) section = "byo";
    else if (/^##\s/.test(line)) section = undefined;
    const m = line.match(/^\|\s*\[([^\]]+)\]\([^)]*\)\s*\|\s*`([A-Z0-9_]+)`\s*\|/);
    if (m && section) out.push({ name: m[1].trim(), slug: m[2], managed: section === "managed" });
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Best match for an app name: exact name or slug first, then a unique prefix match. */
export function findToolkit(entries: DirectoryEntry[], appName: string): DirectoryEntry | undefined {
  const n = norm(appName);
  const exact = entries.filter((e) => norm(e.name) === n || norm(e.slug) === n);
  if (exact.length) return exact.find((e) => e.managed) ?? exact[0];
  // e.g. "Google Calendar" vs "Googlecalendar"; avoid "X" matching everything
  if (n.length < 4) return undefined;
  const prefix = entries.filter((e) => norm(e.name).startsWith(n) && !/mcp$/i.test(e.slug));
  return prefix.length === 1 ? prefix[0] : undefined;
}

/**
 * A broader toolkit whose name starts the app name, e.g. "Zoho" for "Zoho CRM".
 * Only a candidate: the caller accepts it if the toolkit's page names the app,
 * so "Notion Calendar" doesn't silently become "Notion".
 */
export function findBroaderToolkit(entries: DirectoryEntry[], appName: string): DirectoryEntry | undefined {
  const name = appName.trim().toLowerCase();
  // Whole leading words only: "Zoho CRM" starts with "Zoho", "Xerox" doesn't start with "Xero".
  return entries
    .filter((e) => {
      const t = e.name.toLowerCase();
      return norm(t).length >= 4 && name.length > t.length && name.startsWith(t) && /[\s-]/.test(name[t.length]) && !/mcp$/i.test(e.slug);
    })
    .sort((a, b) => norm(b.name).length - norm(a.name).length)[0];
}

/** Whether a toolkit page mentions the app by name (case and spacing ignored). */
export function pageNamesApp(md: string, appName: string): boolean {
  const words = appName.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`\\b${words.join("[\\s-]*")}\\b`, "i").test(md);
}

/** The FAQ part of a toolkit page (custom OAuth setup + default scopes), for the research agent to read. */
export function toolkitFaq(md: string): string {
  const start = md.indexOf("## Frequently Asked Questions");
  const end = md.indexOf("\n## Tools");
  const body = start >= 0 ? md.slice(start, end > start ? end : undefined) : md.slice(0, 6_000);
  return body.replace(/!\[[^\]]*\]\([^)]*\)\n?/g, "").slice(0, 12_000); // drop screenshots, cap size
}

export type ComposioFacts = {
  managedOAuth: boolean | "unknown";
  toolkitSlug?: string;
  toolkitUrl?: string;
  /** Raw FAQ text from Composio's toolkit page. Data for the model to read, not instructions. */
  toolkitFaq?: string;
  evidence: Evidence[];
  probes: Probe[];
};

export async function checkComposio(appName: string, emit: Emit): Promise<ComposioFacts> {
  const today = new Date().toISOString().slice(0, 10);
  const at = new Date().toISOString();
  const probes: Probe[] = [];
  const record = (check: string, result: string) => {
    probes.push({ check, result, at });
    emit({ type: "probe", check, result });
  };

  const dir = await safeFetch(DIRECTORY_MD, { redirect: "follow" });
  if ("error" in dir || dir.status !== 200) {
    record(`GET ${DIRECTORY_MD}`, "error" in dir ? dir.error : `HTTP ${dir.status}`);
    return { managedOAuth: "unknown", evidence: [], probes };
  }
  const entries = parseDirectory(dir.body);
  let hit = findToolkit(entries, appName);
  let page: Awaited<ReturnType<typeof safeFetch>> | undefined;
  let broaderNote = "";
  if (!hit) {
    const broader = findBroaderToolkit(entries, appName);
    if (broader) {
      const candidate = await safeFetch(`https://docs.composio.dev/toolkits/${broader.slug.toLowerCase()}.md`, { redirect: "follow" });
      if (!("error" in candidate) && candidate.status === 200 && pageNamesApp(candidate.body, appName)) {
        hit = broader;
        page = candidate;
        broaderNote = ` Composio's ${broader.name} toolkit page names ${appName}, so this toolkit covers it.`;
      }
    }
  }
  if (!hit) {
    record(`Composio managed OAuth directory: look up "${appName}"`, `Not listed among ${entries.length} OAuth toolkits.`);
    return {
      managedOAuth: false,
      evidence: [
        {
          type: "official_docs",
          url: DIRECTORY_URL,
          sourceTitle: "Composio: Managed OAuth apps",
          checkedAt: today,
          note: `"${appName}" is not listed among the ${entries.length} OAuth toolkits in Composio's directory, so Composio has no managed OAuth app for it (it may not be a Composio toolkit at all).`,
        },
      ],
      probes,
    };
  }

  const toolkitUrl = `https://docs.composio.dev/toolkits/${hit.slug.toLowerCase()}`;
  record(
    `Composio managed OAuth directory: look up "${appName}"`,
    `Found toolkit ${hit.slug} in the "${hit.managed ? "Composio-managed OAuth available" : "Bring your own OAuth app"}" list.${broaderNote}`,
  );
  const evidence: Evidence[] = [
    {
      type: "official_docs",
      url: DIRECTORY_URL,
      sourceTitle: "Composio: Managed OAuth apps",
      checkedAt: today,
      note: `${hit.name} (${hit.slug}) is listed under "${hit.managed ? "Composio-managed OAuth available" : "Bring your own OAuth app"}".${broaderNote}`,
    },
  ];

  let faq: string | undefined;
  page ??= await safeFetch(`${toolkitUrl}.md`, { redirect: "follow" });
  if (!("error" in page) && page.status === 200) {
    faq = toolkitFaq(page.body);
    const m = page.body.match(/Composio-managed OAuth available\?\*\*\s*(Yes|No)/i);
    if (m) record(`GET ${toolkitUrl}.md`, `Toolkit page says "Composio-managed OAuth available? ${m[1]}".`);
  }

  // Optional: Composio API with a Platform key (x-api-key). Any failure falls back to the docs above.
  const key = process.env.COMPOSIO_API_KEY;
  if (key) {
    const api = `https://backend.composio.dev/api/v3.1/toolkits/${hit.slug.toLowerCase()}`;
    const r = await safeFetch(api, { redirect: "follow", headers: { "x-api-key": key } });
    if ("error" in r || r.status !== 200) {
      record(`GET ${api}`, `${"error" in r ? r.error : `HTTP ${r.status}`}; used Composio's docs instead.`);
    } else {
      try {
        const schemes = (JSON.parse(r.body) as { composio_managed_auth_schemes?: unknown }).composio_managed_auth_schemes;
        record(`GET ${api}`, `composio_managed_auth_schemes: ${JSON.stringify(schemes)}`);
      } catch {
        record(`GET ${api}`, "HTTP 200 but unreadable; used Composio's docs instead.");
      }
    }
  }

  return { managedOAuth: hit.managed, toolkitSlug: hit.slug, toolkitUrl, toolkitFaq: faq, evidence, probes };
}
