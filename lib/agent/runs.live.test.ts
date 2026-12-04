import { del } from "@vercel/blob";
import { expect, it } from "vitest";
import { emptyUsage } from "./claude";
import { claimRun, createRun, saveRun } from "./runs";

// Free: Blob reads/writes only.
const resolved = { status: "found" as const, appName: "T", slug: "t", website: "https://example.com", oauthSupported: true as const, authAlternatives: [], authHosts: [], candidates: [], note: "" };
const cleanup = (id: string, locks: string[]) => del([`runs/${id}.json`, ...locks.map((l) => `runs/${id}/${l}.lock`)]);

it("a stage can be claimed right after the previous stage saved (the live-site bug)", async () => {
  const run = await createRun({ app: "T" }, resolved, emptyUsage(), Date.now());
  const claimed = await claimRun(run.id, "resolved", "probing");
  await saveRun({ ...claimed, status: "probed" });
  await expect(claimRun(run.id, "probed", "researching")).resolves.toMatchObject({ status: "researching" });
  await cleanup(run.id, ["probing", "researching"]);
}, 60_000);

it("two requests racing for the same stage: exactly one wins", async () => {
  const run = await createRun({ app: "T" }, resolved, emptyUsage(), Date.now());
  const results = await Promise.allSettled([1, 2, 3].map(() => claimRun(run.id, "resolved", "probing")));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  await cleanup(run.id, ["probing"]);
}, 60_000);

it("stages can't be skipped or run on an unknown run", async () => {
  const run = await createRun({ app: "T" }, resolved, emptyUsage(), Date.now());
  await expect(claimRun(run.id, "probed", "researching")).rejects.toThrow(/already resolved/);
  await expect(claimRun("00000000-0000-0000-0000-000000000000", "probed", "researching")).rejects.toThrow(/Unknown run/);
  await cleanup(run.id, []);
}, 60_000);
