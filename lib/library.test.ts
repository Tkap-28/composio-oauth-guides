import { describe, expect, it } from "vitest";
import { defaultIntake } from "./intake";
import { getLibraryGuide, LIBRARY_SLUGS } from "./library";
import { recommend } from "./recommend";
import { Recommendation } from "./schema";

describe("library guides", () => {
  it.each(LIBRARY_SLUGS)("%s passes the schema and every recommendation is valid", (slug) => {
    const g = getLibraryGuide(slug)!;
    expect(g).toBeDefined();
    for (const p of g.paths) {
      expect(p.difficulty).toBeDefined();
      const r = recommend(g, { ...defaultIntake(g), pathId: p.id });
      expect(Recommendation.safeParse(r).success).toBe(true);
    }
  });

  it("every step belongs to a real path", () => {
    for (const slug of LIBRARY_SLUGS) {
      const g = getLibraryGuide(slug)!;
      const ids = new Set(g.paths.map((p) => p.id));
      for (const s of g.steps) for (const id of s.pathIds) expect(ids.has(id)).toBe(true);
    }
  });
});

describe("Gmail", () => {
  const g = getLibraryGuide("gmail")!;
  const send = g.paths.find((p) => p.id === "send")!;
  const read = g.paths.find((p) => p.id === "read")!;

  it("send is a light review; read is a heavy review", () => {
    expect(send.difficulty).toBe(3);
    expect(read.difficulty).toBe(4);
  });

  it("reading the inbox takes far longer than sending", () => {
    expect(read.waitTime!.minDays).toBeGreaterThan(send.waitTime!.maxDays);
  });

  it("read path confidence is low because the restricted-review time is our interpretation", () => {
    expect(read.confidence).toBe("low");
  });

  it("send-only on managed says the managed app asks for more access than needed", () => {
    const r = recommend(g, { ...defaultIntake(g), pathId: "send" });
    expect(r.headline).toMatch(/managed Gmail app now/);
    expect(r.stages[0].action).toMatch(/broader access than this use case needs \(https:\/\/mail\.google\.com\/\)/);
  });

  it("settings: Composio doesn't cover it, so the plan says so and goes own-app", () => {
    const r = recommend(g, { ...defaultIntake(g), pathId: "settings", deadline: "this_week" });
    expect(r.headline).toMatch(/^Register your own Gmail app now/);
    expect(r.alternativesConsidered[0].whyNot).toMatch(/gmail\.settings\.basic/);
    // no stand-in is named for settings, so it never suggests "Send email only" instead
    expect(r.headline).not.toMatch(/Send email only/);
  });

  it("needing your own brand turns a managed launch into a staged own-app plan", () => {
    const base = { ...defaultIntake(g), pathId: "read", deadline: "this_month" as const };
    expect(recommend(g, base).headline).toMatch(/Composio's managed Gmail app now/);
    expect(recommend(g, { ...base, needsOwnBrandOnConsent: true }).headline).toMatch(
      /^Launch with "Send email only" now and add "Read the inbox" later/,
    );
  });
});

describe("verification log", () => {
  it("passes the schema and has unique ids", async () => {
    const { VerificationLog } = await import("./schema");
    const log = VerificationLog.parse((await import("../data/verification-log.json")).default);
    expect(new Set(log.map((e) => e.id)).size).toBe(log.length);
  });
});
