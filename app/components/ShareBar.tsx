"use client";

import { useState } from "react";
import { URL_PLACEHOLDER } from "@/lib/markdown";

type Action = "link" | "markdown" | "agent";

export function ShareBar({ markdown, agent }: { markdown: string; agent: string }) {
  const [done, setDone] = useState<Action>();
  const copy = async (action: Action, text: string) => {
    try {
      await navigator.clipboard.writeText(text.replaceAll(URL_PLACEHOLDER, window.location.href));
      setDone(action);
      setTimeout(() => setDone(undefined), 1800);
    } catch {
      // clipboard blocked: nothing else to do from here
    }
  };
  const btn =
    "rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 hover:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200";
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden" aria-label="Share this guide">
      <button type="button" className={btn} onClick={() => copy("link", URL_PLACEHOLDER)}>
        {done === "link" ? "Link copied ✓" : "Copy link"}
      </button>
      <button type="button" className={btn} onClick={() => copy("markdown", markdown)} title="For Slack, Notion, a pull request or a doc">
        {done === "markdown" ? "Markdown copied ✓" : "Copy as Markdown"}
      </button>
      <button type="button" className={btn} onClick={() => copy("agent", agent)} title="A task brief for Claude Code, Cursor or another coding agent">
        {done === "agent" ? "Checklist copied ✓" : "Copy for your coding agent"}
      </button>
      <button type="button" className={btn} onClick={() => window.print()}>
        Print / PDF
      </button>
      <span className="text-xs text-zinc-500">The link and copies keep your answers.</span>
    </div>
  );
}
