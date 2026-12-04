/** The 5 intake questions: options, plain-language labels and defaults. */
import type { Guide, Intake } from "./schema";

export const AUDIENCE_LABELS: Record<Intake["audience"], string> = {
  own_team: "Only my own team",
  customers_employees: "Our customers' employees",
  public: "The public",
};

export const LAUNCH_USERS_LABELS: Record<Intake["launchUsers"], string> = {
  under_100: "Under 100",
  "100_to_1000": "100–1,000",
  over_1000: "Over 1,000",
};

export const DEADLINE_LABELS: Record<Intake["deadline"], string> = {
  this_week: "This week",
  this_month: "This month",
  flexible: "Flexible",
};

/** Sensible defaults: a startup launching to customers soon (the common case). */
export function defaultIntake(guide: Guide): Intake {
  return {
    pathId: guide.paths[0].id,
    audience: "customers_employees",
    launchUsers: "under_100",
    deadline: "this_month",
    hasRegisteredCompany: true,
    needsOwnBrandOnConsent: false,
  };
}

/** "If <this>: …" phrases used by the what-would-change-this list. */
export function describeIntakeChange<K extends keyof Intake>(
  guide: Guide,
  field: K,
  value: Intake[K],
): string {
  switch (field) {
    case "pathId": {
      const p = guide.paths.find((x) => x.id === value);
      return `your agent needed to "${p?.label ?? String(value)}"`;
    }
    case "audience":
      return {
        own_team: "only your own team used it",
        customers_employees: "your customers' employees used it",
        public: "it were open to the public",
      }[value as Intake["audience"]];
    case "launchUsers":
      return {
        under_100: "you launched with under 100 users",
        "100_to_1000": "you launched with 100–1,000 users",
        over_1000: "you launched with over 1,000 users",
      }[value as Intake["launchUsers"]];
    case "deadline":
      return {
        this_week: "you had to launch this week",
        this_month: "you had to launch this month",
        flexible: "your deadline were flexible",
      }[value as Intake["deadline"]];
    case "hasRegisteredCompany":
      return value ? "you had a registered company" : "you didn't have a registered company";
    case "needsOwnBrandOnConsent":
      return value
        ? "you needed your own brand on the consent screen"
        : "showing Composio's name on the consent screen were fine";
  }
  return String(value);
}

/* ------------------------------------------------------------------ */
/* URL query <-> intake. Answers live in the link, so a shared link    */
/* shows the same plan. Unknown or invalid values fall back to the     */
/* default for that question.                                          */
/* ------------------------------------------------------------------ */

type Query = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const pick = <T extends string>(v: string | undefined, allowed: readonly T[], fallback: T): T =>
  v !== undefined && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
const yesNo = (v: string | undefined, fallback: boolean) => (v === "yes" ? true : v === "no" ? false : fallback);

export function parseIntake(guide: Guide, query: Query): Intake {
  const d = defaultIntake(guide);
  return {
    pathId: pick(first(query.use), guide.paths.map((p) => p.id), d.pathId),
    audience: pick(first(query.audience), Object.keys(AUDIENCE_LABELS) as Intake["audience"][], d.audience),
    launchUsers: pick(first(query.users), Object.keys(LAUNCH_USERS_LABELS) as Intake["launchUsers"][], d.launchUsers),
    deadline: pick(first(query.deadline), Object.keys(DEADLINE_LABELS) as Intake["deadline"][], d.deadline),
    hasRegisteredCompany: yesNo(first(query.company), d.hasRegisteredCompany),
    needsOwnBrandOnConsent: yesNo(first(query.brand), d.needsOwnBrandOnConsent),
  };
}

export function intakeToQuery(i: Intake): Record<string, string> {
  return {
    use: i.pathId,
    audience: i.audience,
    users: i.launchUsers,
    deadline: i.deadline,
    company: i.hasRegisteredCompany ? "yes" : "no",
    brand: i.needsOwnBrandOnConsent ? "yes" : "no",
  };
}
