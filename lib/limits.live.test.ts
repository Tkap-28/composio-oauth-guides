import { del } from "@vercel/blob";
import { afterAll, expect, it } from "vitest";
import { consumeGeneration } from "./limits";

// Free: Blob reads/writes only. Uses far-future days so real counters are untouched.
const DAY1 = Date.parse("2099-01-01T12:00:00Z");
const DAY2 = Date.parse("2099-01-02T12:00:00Z");
afterAll(async () => {
  await del(["limits/2099-01-01.json", "limits/2099-01-02.json"]);
});

it("5 simultaneous visitors with 3 slots left: exactly 3 get through", async () => {
  process.env.MAX_GENERATIONS_PER_DAY = "3";
  const results = await Promise.all(
    ["198.51.100.1", "198.51.100.2", "198.51.100.3", "198.51.100.4", "198.51.100.5"].map((ip) => consumeGeneration(ip, DAY1)),
  );
  const ok = results.filter((r) => r.ok).length;
  console.log("allowed:", ok, "blocked:", results.filter((r) => !r.ok).map((r) => (!r.ok ? r.reason : "")));
  expect(ok).toBe(3);
  delete process.env.MAX_GENERATIONS_PER_DAY;
}, 60_000);

it("one visitor: 3 per hour, the 4th is told to wait", async () => {
  const ip = "203.0.113.9";
  for (let i = 0; i < 3; i++) expect((await consumeGeneration(ip, DAY2 + i * 1000)).ok).toBe(true);
  const fourth = await consumeGeneration(ip, DAY2 + 4000);
  expect(fourth.ok).toBe(false);
  if (!fourth.ok) expect(fourth.reason).toBe("visitor");
}, 60_000);
