import Link from "next/link";

export default function Home() {
  return (
    <div className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <main className="mx-auto w-full max-w-2xl space-y-10 px-4 py-12 sm:py-20">
        <header className="space-y-3 text-center">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">OAuth Readiness Guides</h1>
          <p className="text-zinc-600 dark:text-zinc-400">
            Adding &ldquo;Connect your account&rdquo; to an AI agent? Find out how hard it is to get your own OAuth app
            approved, how long it takes, what can block you, and what an agent can do for you.
          </p>
          <p className="text-sm text-zinc-500">
            Composio manages OAuth for{" "}
            <a href="https://docs.composio.dev/toolkits/managed-auth" target="_blank" rel="noreferrer" className="underline">
              139 apps
            </a>
            ; for the other 548 you need your own. Each guide tells you which, and what it takes.
          </p>
        </header>

        <form action="/generate" method="get" className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <label className="block">
            <span className="text-sm font-medium">App name or website</span>
            <input
              name="app"
              required
              maxLength={100}
              placeholder="e.g. Calendly, HubSpot, xero.com"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:focus:border-zinc-100"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium">
              What should your agent do in this app? <span className="font-normal text-zinc-500">(optional, but it sharpens the guide)</span>
            </span>
            <input
              name="task"
              maxLength={300}
              placeholder="e.g. read new invoices and post a summary to Slack"
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:focus:border-zinc-100"
            />
          </label>
          <button type="submit" className="w-full rounded-lg bg-zinc-900 px-4 py-2.5 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">
            Research it live
          </button>
          <p className="text-xs text-zinc-500">
            An AI agent reads the provider&apos;s docs and fact-checks itself while you watch. Takes about 3–5 minutes.
          </p>
        </form>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Ready-made guides</h2>
          <ul className="mt-3 space-y-2">
            <li>
              <Link href="/guides/gmail" className="block rounded-lg border border-zinc-200 bg-white p-3 hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
                <span className="font-medium">Gmail</span>{" "}
                <span className="text-sm text-zinc-500">· sending: days · reading the inbox: 1–3 months</span>
              </Link>
            </li>
          </ul>
        </section>
      </main>
    </div>
  );
}
