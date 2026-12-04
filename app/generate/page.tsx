import type { Metadata } from "next";
import { Suspense } from "react";
import { GenerateClient } from "./GenerateClient";

export const metadata: Metadata = {
  title: "Live research · OAuth Readiness Guides",
  description: "Watch an AI agent research what it takes to get an OAuth app approved.",
};

/** The search params are URL data, so they're read inside <Suspense> (Next.js 16 Cache Components). */
export default function GeneratePage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <div className="flex-1 bg-zinc-50 dark:bg-zinc-950">
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
        <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-800" />}>
          <GenerateClient searchParams={props.searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
