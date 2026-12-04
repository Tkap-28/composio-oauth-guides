import type { ReactNode } from "react";
import type { Confidence, Owner } from "@/lib/schema";

export function Section({
  id,
  title,
  intro,
  children,
  className = "",
}: {
  id: string;
  title: string;
  intro?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={`scroll-mt-6 ${className}`}>
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {intro && <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{intro}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-zinc-900 ${className}`}>
      {children}
    </div>
  );
}

const OWNER: Record<Owner, { label: string; className: string }> = {
  agent: {
    label: "🤖 Agent",
    className: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200",
  },
  human: {
    label: "👤 You",
    className: "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200",
  },
  either: {
    label: "🤖/👤 Either",
    className: "bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200",
  },
};

export function OwnerTag({ owner }: { owner: Owner }) {
  const o = OWNER[owner];
  return (
    <span className={`inline-flex whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${o.className}`}>
      {o.label}
    </span>
  );
}

const CONF: Record<Confidence, string> = {
  high: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100",
  medium: "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100",
  low: "bg-rose-100 text-rose-900 dark:bg-rose-900 dark:text-rose-100",
};

export function ConfidenceBadge({ level }: { level: Confidence }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${CONF[level]}`}>
      {level[0].toUpperCase() + level.slice(1)} confidence
    </span>
  );
}

/** Five small bars filled up to the level: readable at a glance and in greyscale. */
export function DifficultyMeter({ level, size = "md" }: { level: number; size?: "sm" | "md" }) {
  const w = size === "sm" ? "w-3" : "w-5";
  return (
    <span className="inline-flex gap-1" role="img" aria-label={`Difficulty ${level} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={`h-1.5 ${w} rounded-full ${n <= level ? "bg-zinc-800 dark:bg-zinc-200" : "bg-zinc-200 dark:bg-zinc-700"}`}
        />
      ))}
    </span>
  );
}

/** Straight double quotes around a phrase become curly ones: "Read the inbox" -> “Read the inbox”. */
export function smartQuotes(text: string): string {
  return text.replace(/"([^"]+)"/g, "“$1”");
}
