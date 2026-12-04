/** Find a guide by slug: hand-checked library guides first, then agent-generated ones in Blob. */
import { getLibraryGuide, LIBRARY_SLUGS } from "./library";
import type { Guide } from "./schema";
import { loadGuide } from "./storage";

export const FRESH_DAYS = 7;

export async function getGuide(slug: string): Promise<Guide | undefined> {
  return getLibraryGuide(slug) ?? (await loadGuide(slug));
}

/** Rough slug from what the developer typed, for the "already have it?" check before spending anything. */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\.(com|io|ai|co|org|net|app|dev)(\/.*)?$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function ageDays(guide: Guide, now = Date.now()): number {
  return Math.floor((now - Date.parse(guide.generatedAt)) / 86_400_000);
}

/**
 * A guide we can show instead of researching again: any library guide, or a
 * generated one under FRESH_DAYS old that was researched for the same task
 * (or for no particular task, when the developer didn't give one).
 */
export async function findReusable(slug: string, task?: string): Promise<Guide | undefined> {
  if (!slug) return undefined;
  if (LIBRARY_SLUGS.includes(slug)) return getLibraryGuide(slug);
  const g = await loadGuide(slug);
  if (!g || ageDays(g) >= FRESH_DAYS) return undefined;
  const same = (a?: string, b?: string) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
  return !task || same(g.task, task) ? g : undefined;
}
