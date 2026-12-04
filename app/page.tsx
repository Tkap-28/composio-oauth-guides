import Link from "next/link";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">
        OAuth Readiness Guides
      </h1>
      <p className="max-w-md text-zinc-600 dark:text-zinc-400">
        How long it really takes to get your OAuth app approved, and what can
        stop you.
      </p>
      <Link href="/guides/gmail" className="mt-2 rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">
        Read the Gmail guide →
      </Link>
    </main>
  );
}
