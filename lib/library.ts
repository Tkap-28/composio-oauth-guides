/**
 * Library guides committed as JSON in /data/guides. Every guide is validated
 * against the schema and scored by code when loaded, so a hand-edited JSON
 * file can't skip the rules.
 *
 * Gmail was researched by hand; GitHub, Slack, X and LinkedIn were generated
 * by the live agent and then checked (see /evidence). Order = home page order.
 */
import github from "../data/guides/github.json";
import gmail from "../data/guides/gmail.json";
import linkedin from "../data/guides/linkedin.json";
import slack from "../data/guides/slack.json";
import x from "../data/guides/x.json";
import { Guide } from "./schema";
import { scoreGuide } from "./score";

const RAW: Record<string, unknown> = { github, gmail, slack, x, linkedin };

export const LIBRARY_SLUGS = Object.keys(RAW);

export function getLibraryGuide(slug: string): Guide | undefined {
  const raw = RAW[slug];
  if (!raw) return undefined;
  return scoreGuide(Guide.parse(raw));
}
