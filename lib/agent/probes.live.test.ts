import { expect, it } from "vitest";
import type { AgentEvent } from "./events";
import { checkComposio } from "./composio";
import { runProbes } from "./pipeline";

// Free: plain HTTP only, no AI calls.
it("Composio directory: Calendly managed, Xero bring-your-own", async () => {
  const cal = await checkComposio("Calendly", () => {});
  const xero = await checkComposio("Xero", () => {});
  console.log({ calendly: cal.managedOAuth, xero: xero.managedOAuth, faqChars: cal.toolkitFaq?.length });
  expect(cal.managedOAuth).toBe(true);
  expect(xero.managedOAuth).toBe(false);
  expect(cal.toolkitFaq).toMatch(/Calendly/);
}, 30_000);

it("probes Calendly's live endpoints", async () => {
  const events: AgentEvent[] = [];
  const r = await runProbes(
    {
      status: "found", appName: "Calendly", slug: "calendly", website: "https://calendly.com",
      developerDocsUrl: "https://developer.calendly.com", registrationUrl: "https://developer.calendly.com/console/apps",
      oauthSupported: true, authAlternatives: [], authHosts: ["auth.calendly.com"], candidates: [], note: "",
    },
    (e) => events.push(e),
  );
  for (const p of r.probes) console.log(`${p.check}\n   -> ${p.result}`);
  expect(r.probes.length).toBeGreaterThan(4);
}, 60_000);
