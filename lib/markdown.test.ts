import { describe, expect, it } from "vitest";
import { defaultIntake } from "./intake";
import { getLibraryGuide, LIBRARY_SLUGS } from "./library";
import { agentChecklist, formValuesFor, guideMarkdown } from "./markdown";
import { recommend } from "./recommend";

const url = "https://example.test/guides/gmail";

describe("Markdown export", () => {
  const g = getLibraryGuide("gmail")!;
  const intake = { ...defaultIntake(g), pathId: "read", needsOwnBrandOnConsent: true };
  const rec = recommend(g, intake);
  const md = guideMarkdown({ guide: g, intake, rec, url });

  it("leads with the plan for this developer's situation", () => {
    expect(md).toMatch(/^# Gmail OAuth app: readiness guide/);
    expect(md).toContain(`**${rec.headline}**`);
    expect(md).toContain("needs own brand on consent screen");
    expect(md).toContain(url);
  });

  it("keeps evidence labels and links attached to claims", () => {
    expect(md).toMatch(/_\(Tested: https:\/\/console\.cloud\.google\.com\/auth\/scopes\)_/);
    expect(md).toMatch(/_\(Official docs: https:\/\/[^)]+\)_/);
  });

  it("shows only the chosen use case's form values", () => {
    expect(md).toContain("gmail.readonly`");
    expect(md).not.toContain("Scope (send only)");
    expect(md).not.toContain("Scope (settings and filters)");
  });

  it("works for every library guide and every use case", () => {
    for (const slug of LIBRARY_SLUGS) {
      const guide = getLibraryGuide(slug)!;
      for (const p of guide.paths) {
        const i = { ...defaultIntake(guide), pathId: p.id };
        const out = guideMarkdown({ guide, intake: i, rec: recommend(guide, i), url });
        expect(out).toContain(`## At a glance: ${p.label}`);
        expect(out).not.toContain("undefined");
      }
    }
  });
});

describe("coding-agent checklist", () => {
  const g = getLibraryGuide("github")!;
  const intake = defaultIntake(g);
  const out = agentChecklist({ guide: g, intake, rec: recommend(g, intake), url });

  it("separates agent steps from human hand-overs, with ground rules", () => {
    expect(out).toMatch(/^# Task: get a GitHub OAuth app ready for/);
    expect(out).toContain("👤 HAND OVER:");
    expect(out).toContain("- [ ] 🤖");
    expect(out).toContain("Never put client secrets in the repository");
  });
});

it("formValuesFor: untagged values apply to every path", () => {
  const values = [{ field: "a", value: "1" }, { field: "b", value: "2", pathIds: ["x"] }];
  expect(formValuesFor(values, "x").map((v) => v.field)).toEqual(["a", "b"]);
  expect(formValuesFor(values, "y").map((v) => v.field)).toEqual(["a"]);
});
