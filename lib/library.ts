/**
 * Library guides committed as JSON in /data/guides. Every guide is validated
 * against the schema and scored by code when loaded, so a hand-edited JSON
 * file can't skip the rules.
 */
import gmail from "../data/guides/gmail.json";
import { Guide } from "./schema";
import { scoreGuide } from "./score";

const RAW: Record<string, unknown> = { gmail };

export const LIBRARY_SLUGS = Object.keys(RAW);

export function getLibraryGuide(slug: string): Guide | undefined {
  const raw = RAW[slug];
  if (!raw) return undefined;
  return scoreGuide(Guide.parse(raw));
}
