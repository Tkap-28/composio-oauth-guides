import { del } from "@vercel/blob";
import { expect, it } from "vitest";
import { getLibraryGuide } from "./library";
import { guidePath, loadGuide, saveGuide } from "./storage";

it("saves a guide to the private Blob store and reads it back", async () => {
  const gmail = getLibraryGuide("gmail")!;
  const probe = { ...gmail, slug: "zz-storage-smoke-test" };
  await saveGuide(probe);
  const back = await loadGuide("zz-storage-smoke-test");
  expect(back?.appName).toBe("Gmail");
  expect(back?.paths.length).toBe(gmail.paths.length);
  await del(guidePath("zz-storage-smoke-test"));
  expect(await loadGuide("zz-storage-smoke-test")).toBeUndefined();
  expect(await loadGuide("../etc/passwd")).toBeUndefined();
}, 30_000);
