import { EvidenceChip } from "@/app/components/EvidenceChip";
import type { Evidence } from "@/lib/schema";

const checkedAt = "2026-12-04";
const ev = (url: string, sourceTitle: string, note: string): Evidence => ({
  type: "official_docs",
  url,
  sourceTitle,
  checkedAt,
  note,
});

const OAUTH_SPEC = ev(
  "https://datatracker.ietf.org/doc/html/rfc6749",
  "The OAuth 2.0 Authorization Framework (RFC 6749)",
  "A client (app) must be registered with the provider and gets a client ID; the user grants it access, and it receives tokens.",
);
const MANAGED_VS_CUSTOM = ev(
  "https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app",
  "Composio: Managed vs custom auth",
  "Composio registers and maintains OAuth apps for popular toolkits; you don't register one. Managed connections share provider quota and only request scopes Composio's app is set up for.",
);
const WHITE_LABEL = ev(
  "https://docs.composio.dev/docs/authentication/white-labeling-authentication",
  "Composio: White-labeling authentication",
  "To use your own OAuth app, create an auth config with your client ID and secret. Existing connected accounts stay on their old config; users reconnect to move to the new app.",
);
const DIRECTORY = ev(
  "https://docs.composio.dev/toolkits/managed-auth",
  "Composio: Managed OAuth apps",
  "139 toolkits listed under Composio-managed OAuth, 548 under bring your own OAuth app (checked 2026-12-04).",
);

/** Plain-language background: what a provider OAuth app is and how it relates to your integration and your users. */
export function OAuthExplainer({ appName }: { appName: string }) {
  return (
    <details className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-950">
      <summary className="cursor-pointer font-semibold">New to this? How OAuth apps fit in</summary>
      <ol className="mt-3 list-decimal space-y-2 pl-5 leading-relaxed text-zinc-700 dark:text-zinc-300">
        <li>
          Your agent can only act in a user&apos;s {appName} account after that user approves it on {appName}&apos;s
          consent screen. The consent screen belongs to an <span className="font-medium">OAuth app</span>: a
          registration with {appName} (a client ID and secret) that says who is asking and for which permissions.{" "}
          <EvidenceChip evidence={OAUTH_SPEC} />
        </li>
        <li>
          <span className="font-medium">Composio&apos;s managed app:</span> Composio has registered the app, so you
          register nothing and can start today. Users see Composio&apos;s name, you share Composio&apos;s rate limits,
          and you only get the permissions Composio&apos;s app requests. <EvidenceChip evidence={MANAGED_VS_CUSTOM} />
        </li>
        <li>
          <span className="font-medium">Your own app:</span> your name on the consent screen, the exact permissions you
          choose, and your own quota. The cost is registering it yourself and passing whatever review {appName}{" "}
          requires: that&apos;s what this guide measures.
        </li>
        <li>
          Each user&apos;s connection belongs to the app they approved. If you start on the managed app and switch to
          your own later, users have to reconnect. <EvidenceChip evidence={WHITE_LABEL} />
        </li>
        <li>
          Composio manages OAuth for 139 apps; for the other 548 OAuth apps in its catalog, you bring your own.{" "}
          <EvidenceChip evidence={DIRECTORY} />
        </li>
      </ol>
    </details>
  );
}
