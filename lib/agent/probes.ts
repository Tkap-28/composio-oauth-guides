/**
 * Stage 2: real checks with no credentials (PLAN.md §5). Everything here is
 * plain HTTP from our server, so each result counts as `tested` evidence.
 *
 * Safety: hosts come from user input and model output, so we only call public
 * https hostnames (no IPs, no localhost/internal names), with short timeouts,
 * and read at most a small amount of each response.
 */
import type { Emit } from "./events";

export type Probe = { check: string; result: string; at: string };

const TIMEOUT_MS = 6_000;
const MAX_BODY = 200_000;

/** Only public https hostnames: blocks IP literals, single-label and internal-looking names. */
export function isSafePublicUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  if (u.port && u.port !== "443") return false;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".")) return false;
  if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return false; // IPv4 / IPv6 literals
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain)$/.test(host)) return false;
  return true;
}

export async function safeFetch(
  url: string,
  init: { redirect?: RequestRedirect; headers?: Record<string, string> } = {},
): Promise<{ status: number; finalUrl: string; location?: string; body: string } | { error: string }> {
  if (!isSafePublicUrl(url)) return { error: "skipped: not a public https URL" };
  try {
    const res = await fetch(url, {
      redirect: init.redirect ?? "manual",
      headers: { "user-agent": "oauth-readiness-guides/0.1 (+research bot)", ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = (await res.text()).slice(0, MAX_BODY);
    return { status: res.status, finalUrl: res.url, location: res.headers.get("location") ?? undefined, body: text };
  } catch (e) {
    return { error: e instanceof Error && e.name === "TimeoutError" ? "timed out" : "could not connect" };
  }
}

const now = () => new Date().toISOString();

/** Look for OAuth/OIDC discovery documents on likely hosts. */
export async function probeDiscovery(hosts: string[], emit: Emit): Promise<Probe[]> {
  const probes: Probe[] = [];
  const unique = [...new Set(hosts.map((h) => h.toLowerCase().replace(/^https?:\/\//, "").split("/")[0]))].slice(0, 6);
  for (const host of unique) {
    for (const path of ["/.well-known/openid-configuration", "/.well-known/oauth-authorization-server"]) {
      const url = `https://${host}${path}`;
      const r = await safeFetch(url, { redirect: "follow" });
      let result: string;
      if ("error" in r) result = r.error;
      else if (r.status !== 200) result = `HTTP ${r.status}: no discovery document`;
      else {
        try {
          const d = JSON.parse(r.body) as Record<string, unknown>;
          const pick = ["issuer", "authorization_endpoint", "token_endpoint"]
            .filter((k) => typeof d[k] === "string")
            .map((k) => `${k} ${d[k]}`);
          const pkce = Array.isArray(d.code_challenge_methods_supported) ? `; PKCE ${d.code_challenge_methods_supported.join("/")}` : "";
          result = pick.length ? `HTTP 200. ${pick.join(", ")}${pkce}` : "HTTP 200 but not an OAuth discovery document";
        } catch {
          result = "HTTP 200 but not JSON";
        }
      }
      const probe = { check: `GET ${url}`, result, at: now() };
      probes.push(probe);
      emit({ type: "probe", check: probe.check, result });
    }
  }
  return probes;
}

/** Does a developer page resolve, and does it sit behind a login? */
export async function probePage(label: string, url: string | undefined, emit: Emit): Promise<Probe | undefined> {
  if (!url) return undefined;
  let current = url;
  let result = "";
  for (let hop = 0; hop < 5; hop++) {
    const r = await safeFetch(current);
    if ("error" in r) {
      result = r.error;
      break;
    }
    if (r.status >= 300 && r.status < 400 && r.location) {
      const next = new URL(r.location, current).toString();
      if (/(login|signin|sign-in|sign_in|auth|accounts|sso)/i.test(new URL(next).pathname + new URL(next).hostname)) {
        result = `HTTP ${r.status} redirect to a sign-in page (${new URL(next).hostname}): needs an account`;
        break;
      }
      current = next;
      continue;
    }
    result = r.status === 200 ? `HTTP 200: page loads without signing in` : `HTTP ${r.status}`;
    break;
  }
  if (!result) result = "too many redirects";
  const probe = { check: `${label}: GET ${url}`, result, at: now() };
  emit({ type: "probe", check: probe.check, result });
  return probe;
}
