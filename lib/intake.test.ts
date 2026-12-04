import { describe, expect, it } from "vitest";
import { defaultIntake, intakeToQuery, parseIntake } from "./intake";
import { getLibraryGuide } from "./library";

const g = getLibraryGuide("gmail")!;

describe("intake in the URL", () => {
  it("an empty link gives the defaults", () => {
    expect(parseIntake(g, {})).toEqual(defaultIntake(g));
  });

  it("round-trips: answers -> link -> same answers", () => {
    const i = { pathId: "read", audience: "public", launchUsers: "over_1000", deadline: "flexible", hasRegisteredCompany: false, needsOwnBrandOnConsent: true } as const;
    expect(parseIntake(g, intakeToQuery(i))).toEqual(i);
  });

  it("ignores junk values and unknown use cases", () => {
    const i = parseIntake(g, { use: "hack", audience: "<script>", users: ["over_1000", "x"], company: "maybe" });
    expect(i.pathId).toBe(defaultIntake(g).pathId);
    expect(i.audience).toBe(defaultIntake(g).audience);
    expect(i.launchUsers).toBe("over_1000");
    expect(i.hasRegisteredCompany).toBe(defaultIntake(g).hasRegisteredCompany);
  });
});
