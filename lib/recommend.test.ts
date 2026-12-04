import { describe, expect, it } from "vitest";
import { formatDays, formatMinutes } from "./format";
import { defaultIntake } from "./intake";
import { DEFAULT_SWITCH_SIGNALS, recommend } from "./recommend";
import { Guide as GuideSchema, Recommendation as RecSchema, type Evidence, type Guide, type Intake } from "./schema";

/* A made-up provider shaped like Gmail: a light "send" path and a heavy "read" path. */

const ev = (type: Evidence["type"] = "official_docs"): Evidence => ({
  type,
  checkedAt: "2026-12-04",
  url: "https://example.com/docs",
});

const review = {
  gate: "app_review" as const,
  detail: "Brand and scope verification.",
  evidence: ev(),
  time: { wait: { minDays: 3, maxDays: 5, typicalDays: 4 }, evidence: ev() },
};
const cap = { gate: "user_cap_until_approved" as const, detail: "Up to 100 test users.", evidence: ev(), userCap: 100 };
const casa = {
  gate: "security_assessment" as const,
  detail: "Annual third-party security assessment.",
  evidence: ev(),
  time: { wait: { minDays: 30, maxDays: 90, typicalDays: 45 }, evidence: ev("developer_reports") },
};

function makeGuide(over: Partial<Guide> = {}): Guide {
  return {
    slug: "mailbox",
    appName: "Mailbox",
    website: "https://mailbox.example.com",
    generatedAt: "2026-12-04",
    status: "agent_generated",
    oauth: { supported: true, protocol: "oauth2", evidence: [ev()] },
    composio: {
      managedOAuth: true,
      managedScopes: ["mail.send", "mail.read"],
      whenToBringYourOwn: [],
      evidence: [ev()],
    },
    paths: [
      {
        id: "send",
        label: "Send email only",
        scopes: [{ name: "mail.send", tier: "sensitive", why: "send", evidence: ev() }],
        gates: [review, cap],
        drivers: [{ text: "Sensitive scope needs verification.", evidence: ev() }],
      },
      {
        id: "read",
        label: "Read the inbox",
        scopes: [{ name: "mail.read", tier: "restricted", why: "read", evidence: ev() }],
        gates: [review, casa, cap],
        lighterAlternative: { pathId: "send", whatYouLose: "no inbox reading." },
        drivers: [{ text: "Restricted scope needs a security assessment.", evidence: ev() }],
      },
    ],
    prerequisites: [],
    steps: [],
    risks: [],
    unknowns: [],
    probes: [],
    sources: [],
    ...over,
  };
}

const intake = (g: Guide, over: Partial<Intake> = {}): Intake => ({ ...defaultIntake(g), ...over });
const stagesAt = (r: ReturnType<typeof recommend>, when: string) => r.stages.filter((s) => s.when === when);

it("the fixture guide and every recommendation pass their schemas", () => {
  const g = makeGuide();
  expect(GuideSchema.safeParse(g).success).toBe(true);
  expect(RecSchema.safeParse(recommend(g, intake(g))).success).toBe(true);
});

describe("rule 2: managed first", () => {
  it("launches on Composio managed when it covers the path and branding doesn't matter", () => {
    const g = makeGuide();
    const r = recommend(g, intake(g));
    expect(r.headline).toMatch(/managed Mailbox app now; you don't need your own app yet/);
    expect(stagesAt(r, "now")[0].action).toMatch(/Composio's managed/);
  });

  it("starts your own app's review in parallel for customers at 100+ users", () => {
    const g = makeGuide();
    const r = recommend(g, intake(g, { launchUsers: "100_to_1000" }));
    expect(r.headline).toMatch(/start your own app's review in parallel/);
    expect(stagesAt(r, "in_parallel")).toHaveLength(1);
  });

  it("does not use managed when you need your own brand on the consent screen", () => {
    const g = makeGuide();
    const r = recommend(g, intake(g, { needsOwnBrandOnConsent: true }));
    expect(r.headline).toMatch(/Register your own Mailbox app/);
    expect(r.alternativesConsidered[0].whyNot).toMatch(/your own brand/);
  });

  it("when the managed app's permissions are unknown, says try-and-check instead of claiming coverage or skipping managed", () => {
    const g = makeGuide({ composio: { managedOAuth: true, whenToBringYourOwn: [], evidence: [ev()] } });
    const r = recommend(g, intake(g));
    expect(r.headline).toMatch(/^Try Composio's managed Mailbox app first; check it grants/);
    expect(r.headline).not.toMatch(/requests the permissions/);
    expect(r.stages[0].action).toMatch(/check that it grants mail\.send/);
    expect(r.confidence).toBe("medium"); // never "high" on an unchecked assumption
    expect(r.alternativesConsidered.some((a) => a.option === "Register your own Mailbox app first")).toBe(true);
  });

  it("names the missing permission when managed doesn't request it", () => {
    const g = makeGuide({
      composio: { managedOAuth: true, managedScopes: ["mail.send"], whenToBringYourOwn: [], evidence: [ev()] },
    });
    const r = recommend(g, intake(g, { pathId: "read", deadline: "flexible" }));
    expect(r.alternativesConsidered[0].whyNot).toMatch(/mail\.read/);
  });
});

describe("scope coverage", () => {
  it("a broader managed scope covers a narrower one only when the guide says so", () => {
    const base = makeGuide({ composio: { ...makeGuide().composio, managedScopes: ["mail.full"] } });
    expect(recommend(base, intake(base)).headline).not.toMatch(/managed/);
    base.paths[0].scopes[0].satisfiedBy = ["mail.full"];
    expect(recommend(base, intake(base)).headline).toMatch(/managed Mailbox app now/);
  });

  it("says when the managed app asks for broader access than the use case needs", () => {
    const g = makeGuide({ composio: { ...makeGuide().composio, managedScopes: ["mail.full"] } });
    g.paths[0].scopes[0].satisfiedBy = ["mail.full"];
    const r = recommend(g, intake(g));
    expect(r.stages[0].action).toMatch(/broader access than this use case needs \(mail\.full\)/);
    expect(r.alternativesConsidered[0].option).toMatch(/only the permissions you need/);
  });

  it("a managed plan's confidence and reasons don't depend on the own-app timeline", () => {
    const g = makeGuide();
    g.paths[0].gates = g.paths[0].gates.map((x) => ({ ...x, evidence: ev("inferred") })); // own-app facts weak
    const r = recommend(g, intake(g));
    expect(r.headline).toMatch(/managed/);
    expect(r.confidence).toBe("high"); // rests on Composio's official docs
    expect(r.why.map((w) => w.text)).not.toContain("Sensitive scope needs verification.");
    // ...but once the plan also says "start your own review", the own-app uncertainty counts
    expect(recommend(g, intake(g, { launchUsers: "100_to_1000" })).confidence).toBe("low");
  });

  it("says nothing about broader access when the managed app requests the exact scope", () => {
    const g = makeGuide();
    expect(recommend(g, intake(g)).stages[0].action).not.toMatch(/broader access/);
  });
});

describe("rule 7: name the switch triggers", () => {
  it("uses generic signals when the guide has none", () => {
    const g = makeGuide();
    const later = stagesAt(recommend(g, intake(g)), "later")[0];
    expect(later.trigger).toContain(DEFAULT_SWITCH_SIGNALS[0]);
    expect(later.trigger).toMatch(/ or you need a permission/); // any one signal is enough: "or", not "and"
    expect(later.trigger).not.toMatch(/ and you need/);
    expect(later.evidence.type).toBe("inferred");
  });

  it("prefers the guide's own app-specific signals", () => {
    const g = makeGuide({
      composio: { ...makeGuide().composio, whenToBringYourOwn: ["you need more than 10 req/s"] },
    });
    const later = stagesAt(recommend(g, intake(g)), "later")[0];
    expect(later.trigger).toBe("when you need more than 10 req/s");
    expect(later.evidence.type).toBe("official_docs");
  });

  it("turns full-sentence reasons into clauses that read after 'when'", () => {
    const g = makeGuide({
      composio: { ...makeGuide().composio, whenToBringYourOwn: ["You want your own app name.", "You need a dedicated quota."] },
    });
    expect(stagesAt(recommend(g, intake(g)), "later")[0].trigger).toBe(
      "when you want your own app name or you need a dedicated quota",
    );
  });
});

describe("rule 8: say when Composio isn't the answer", () => {
  it("says so plainly and gives the own-app path", () => {
    const g = makeGuide({ composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] } });
    const r = recommend(g, intake(g, { deadline: "flexible" }));
    expect(r.alternativesConsidered[0].whyNot).toBe("Composio doesn't manage OAuth for Mailbox, so you need your own app.");
    expect(r.headline).toMatch(/Register your own Mailbox app now/);
  });
});

describe("rule 4: stage heavy permissions", () => {
  const noManaged = () => makeGuide({ composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] } });

  it("with a deadline, launches the light path now and moves the heavy one to later", () => {
    const g = noManaged();
    const r = recommend(g, intake(g, { pathId: "read", deadline: "this_week" }));
    expect(r.headline).toMatch(/Launch with "Send email only" now and add "Read the inbox" later/);
    expect(stagesAt(r, "later")[0].trigger).toBe('when a user needs "Read the inbox"');
  });

  it("PLAN.md demo: launches the light path on Composio managed, starts review in parallel, defers the heavy one", () => {
    const g = makeGuide({ composio: { ...makeGuide().composio, managedScopes: ["mail.send"] } });
    const r = recommend(g, intake(g, { pathId: "read", deadline: "this_week" }));
    expect(r.headline).toBe(
      'Launch "Send email only" on Composio\'s managed Mailbox app now, start your own app\'s review in parallel, and add "Read the inbox" later; it needs a security assessment (1–3 months).', // review 3–5 days + assessment 30–90 days = 33–95 days
    );
    expect(r.stages.map((s) => s.when)).toEqual(["now", "in_parallel", "later"]);
    expect(r.headline).not.toMatch(/Pilot/); // no test-mode pilot needed when launching on managed
  });

  it("only stages onto the lighter use case the guide names, and says what you give up", () => {
    const g = noManaged();
    expect(recommend(g, intake(g, { pathId: "read" })).why.map((w) => w.text)).toContain(
      "What you give up until then: no inbox reading.",
    );
    delete g.paths[1].lighterAlternative;
    const r = recommend(g, intake(g, { pathId: "read", deadline: "this_week" }));
    expect(r.headline).toMatch(/^Register your own Mailbox app now/); // no stand-in named, so no staging
  });

  it("with a flexible deadline, goes straight for the heavy path and starts every slow gate", () => {
    const g = noManaged();
    const r = recommend(g, intake(g, { pathId: "read", deadline: "flexible" }));
    expect(r.headline).toMatch(/Register your own Mailbox app now/);
    const parallel = stagesAt(r, "in_parallel").map((s) => s.action);
    expect(parallel[0]).toMatch(/^Start the app review today/);
    // a sequential gate after the first can't start today: it follows in order
    expect(parallel[1]).toMatch(/^Then the security assessment/);
  });

  it("a gate marked parallel can start today alongside the first", () => {
    const g = noManaged();
    g.paths[1].gates = g.paths[1].gates.map((x) => (x.gate === "security_assessment" ? { ...x, parallel: true } : x));
    const r = recommend(g, intake(g, { pathId: "read", deadline: "flexible" }));
    expect(stagesAt(r, "in_parallel").every((s) => s.action.startsWith("Start "))).toBe(true);
  });
});

describe("rule 5: test-mode pilot", () => {
  const noManaged = () => makeGuide({ composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] } });

  it("suggests a pilot when launch users fit the cap", () => {
    const g = noManaged();
    const r = recommend(g, intake(g, { launchUsers: "under_100" }));
    expect(r.headline).toMatch(/Pilot with up to 100 test users/);
    expect(r.stages.some((s) => /unverified app/.test(s.action))).toBe(true);
  });

  it("does not suggest a pilot when launch users exceed the cap", () => {
    const g = noManaged();
    const r = recommend(g, intake(g, { launchUsers: "over_1000" }));
    expect(r.headline).not.toMatch(/Pilot/);
  });
});

describe("rule 3: internal shortcut", () => {
  it("recommends the internal app type for your own team", () => {
    const g = makeGuide({
      composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] },
      internalApp: { available: true, label: "Mailbox Internal app", detail: "Only your org.", evidence: ev() },
    });
    expect(recommend(g, intake(g, { audience: "own_team" })).headline).toBe(
      "Use a Mailbox Internal app for your team; no review needed.",
    );
    expect(recommend(g, intake(g, { audience: "public" })).headline).not.toMatch(/Internal/);
  });

  it("does not recommend it when availability is unknown", () => {
    const g = makeGuide({
      composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] },
      internalApp: { available: "unknown", label: "Mailbox Internal app", detail: "?", evidence: ev("unknown") },
    });
    expect(recommend(g, intake(g, { audience: "own_team" })).headline).not.toMatch(/Internal/);
  });
});

describe("rule 1: blockers first", () => {
  const bvGuide = () => {
    const g = makeGuide({ composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] } });
    g.paths[0].gates = [...g.paths[0].gates, { gate: "business_verification", detail: "Upload registration documents.", evidence: ev() }];
    return g;
  };

  it("business verification without a registered company is a blocker and leads the headline", () => {
    const g = bvGuide();
    const r = recommend(g, intake(g, { hasRegisteredCompany: false }));
    expect(r.blockers).toHaveLength(1);
    expect(r.headline).toMatch(/^Blocked: your own Mailbox app needs business verification/);
    expect(r.stages.some((s) => /business verification today/.test(s.action))).toBe(false);
  });

  it("is not a blocker when you have a registered company", () => {
    const g = bvGuide();
    expect(recommend(g, intake(g, { hasRegisteredCompany: true })).blockers).toHaveLength(0);
  });

  it("paid access is always a blocker", () => {
    const g = makeGuide({ composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] } });
    g.paths[0].gates = [{ gate: "paid_access", detail: "Basic tier, $100/month.", evidence: ev() }];
    const r = recommend(g, intake(g));
    expect(r.blockers[0]).toMatch(/\$100\/month/);
    expect(r.headline).toMatch(/^Blocked:/);
  });
});

describe("no invented approval waits (Xero live run)", () => {
  const noManaged = () => makeGuide({ composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] } });

  it("signing up for a developer account adds no wait, and nothing is 'waiting for approval'", () => {
    const g = noManaged();
    g.paths[0].gates = [
      { gate: "developer_account", detail: "Free developer login.", evidence: ev() },
      { gate: "self_serve", detail: "Create the app.", evidence: ev() },
    ];
    const r = recommend(g, intake(g));
    expect(r.headline).toMatch(/hands-on work and no review\.$/);
    expect(r.stages.some((s) => s.action.includes("so the clock starts"))).toBe(false);
  });

  it("a wait with no review step isn't called 'waiting for approval'", () => {
    const g = noManaged();
    g.paths[0].gates = [
      { gate: "developer_account", detail: "Account check.", evidence: ev(), time: { wait: { minDays: 1, maxDays: 2 }, evidence: ev() } },
    ];
    const h = recommend(g, intake(g)).headline;
    expect(h).toMatch(/then 1–2 days of waiting\.$/);
    expect(h).not.toMatch(/approval/);
  });

  it("a real review still says 'waiting for approval'", () => {
    const g = noManaged();
    expect(recommend(g, intake(g, { launchUsers: "over_1000" })).headline).toMatch(/of waiting for approval\.$/);
  });
});

describe("honest fallbacks", () => {
  it("says it couldn't confirm the requirements when a path has no gates", () => {
    const g = makeGuide({ composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] } });
    g.paths[0].gates = [];
    const r = recommend(g, intake(g));
    expect(r.headline).toMatch(/couldn't confirm/);
    expect(r.confidence).toBe("low");
  });
});

describe("the Phase 1 promise: changing intake answers changes the plan", () => {
  it("each answer can change the headline", () => {
    const g = makeGuide({ composio: { ...makeGuide().composio, managedScopes: ["mail.send"] } });
    const base = intake(g, { pathId: "send", deadline: "this_week" });
    const h = (over: Partial<Intake>) => recommend(g, { ...base, ...over }).headline;
    const baseline = h({});
    expect(h({ pathId: "read" })).not.toBe(baseline);
    expect(h({ needsOwnBrandOnConsent: true })).not.toBe(baseline);
    expect(h({ launchUsers: "100_to_1000" })).not.toBe(baseline);
  });

  it("lists what would change the plan, each leading to a different headline", () => {
    const g = makeGuide();
    const r = recommend(g, intake(g));
    expect(r.whatWouldChangeThis.length).toBeGreaterThan(0);
    expect(r.whatWouldChangeThis.length).toBeLessThanOrEqual(4);
    for (const line of r.whatWouldChangeThis) {
      expect(line).toMatch(/^If /);
      expect(line).not.toContain(r.headline);
    }
  });

  it("is deterministic", () => {
    const g = makeGuide();
    expect(recommend(g, intake(g))).toEqual(recommend(g, intake(g)));
  });

  it("always lists stages in order: now, in parallel, later", () => {
    const g = makeGuide({ composio: { managedOAuth: false, whenToBringYourOwn: [], evidence: [ev()] } });
    const order = ["now", "in_parallel", "later"];
    for (const pathId of ["send", "read"])
      for (const deadline of ["this_week", "flexible"] as const) {
        const whens = recommend(g, intake(g, { pathId, deadline })).stages.map((s) => order.indexOf(s.when));
        expect(whens).toEqual([...whens].sort());
      }
  });
});

describe("format", () => {
  it.each([
    [{ minDays: 0, maxDays: 0 }, "no wait"],
    [{ minDays: 3, maxDays: 5 }, "3–5 days"],
    [{ minDays: 1, maxDays: 1 }, "1 day"],
    [{ minDays: 14, maxDays: 28 }, "2–4 weeks"],
    [{ minDays: 30, maxDays: 90 }, "1–3 months"],
    [{ minDays: 3, maxDays: 90 }, "3 days – 3 months"],
    [{ minDays: 1, maxDays: 15 }, "1 day – 2 weeks"],
  ])("formatDays(%j) = %s", (r, s) => expect(formatDays(r)).toBe(s));

  it.each([
    [{ minMinutes: 5, maxMinutes: 15 }, "5–15 min"],
    [{ minMinutes: 60, maxMinutes: 240 }, "1–4 hours"],
    [{ minMinutes: 20, maxMinutes: 90 }, "20 min – 1.5 hours"],
    [{ minMinutes: 20, maxMinutes: 60 }, "20 min – 1 hour"],
    [{ minMinutes: 545, maxMinutes: 2670 }, "9–45 hours"],
  ])("formatMinutes(%j) = %s", (r, s) => expect(formatMinutes(r)).toBe(s));
});
