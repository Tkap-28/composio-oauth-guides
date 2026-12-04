/**
 * Generated guides live in a private Vercel Blob store as JSON at
 * guides/<slug>.json. Only server code reads them (the BLOB_READ_WRITE_TOKEN
 * locally, or the store connection on Vercel), so raw JSON is never public.
 */
import { get, put } from "@vercel/blob";
import { Guide } from "./schema";

export const guidePath = (slug: string) => `guides/${slug}.json`;

export async function saveGuide(guide: Guide): Promise<void> {
  const valid = Guide.parse(guide); // never store something the page can't render
  await put(guidePath(valid.slug), JSON.stringify(valid, null, 2), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true, // "Regenerate" replaces the old guide
  });
}

/** Returns the stored guide, or undefined if there is none (or it no longer passes the schema). */
export async function loadGuide(slug: string): Promise<Guide | undefined> {
  if (!/^[a-z0-9-]+$/.test(slug)) return undefined;
  const result = await get(guidePath(slug), { access: "private", useCache: false });
  if (!result || !result.stream) return undefined;
  const text = await new Response(result.stream).text();
  const parsed = Guide.safeParse(JSON.parse(text));
  return parsed.success ? parsed.data : undefined;
}
