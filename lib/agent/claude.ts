/**
 * One reusable agent loop for every AI stage.
 *
 * - Model: Claude Opus 5.5 (override with ANTHROPIC_MODEL).
 * - Server tools: web search / web fetch (`_20260318`, dynamic filtering),
 *   run by Anthropic; we only stream them and resume on `pause_turn`.
 * - The stage's answer comes back through one "submit" client tool. Opus 5.5
 *   can't be forced to call a tool, so the prompt asks for it, we validate the
 *   input with zod, and we give the model one chance to fix invalid input.
 * - Refusal fallbacks are on (`fallbacks: "default"`), per Anthropic's guidance.
 */
import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlock,
  BetaMessage,
  BetaMessageParam,
  BetaTool,
  BetaToolResultBlockParam,
  BetaToolUnion,
  BetaUsage,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";
import { AgentError, type Emit, type Stage } from "./events";

export const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";

/**
 * List prices (USD per million tokens) for the cost estimate shown with each
 * guide. Cache writes are 1.25x input. Web search is $10 per 1,000 searches.
 * Unknown models fall back to Opus 5.5 prices (the higher estimate).
 */
const PRICES: Record<string, { inputPerM: number; outputPerM: number; cacheReadPerM: number; cacheWritePerM: number }> = {
  "claude-opus-5-5": { inputPerM: 4, outputPerM: 20, cacheReadPerM: 0.2, cacheWritePerM: 5 },
  "claude-sonnet-5-5": { inputPerM: 2, outputPerM: 10, cacheReadPerM: 0.1, cacheWritePerM: 2.5 },
};
const PER_SEARCH = 0.01;
const PRICE = PRICES[MODEL] ?? PRICES["claude-opus-5-5"];

let client: Anthropic | undefined;
const anthropic = () => (client ??= new Anthropic());

export type Usage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
  webFetches: number;
};
export const emptyUsage = (): Usage => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  webSearches: 0,
  webFetches: 0,
});
export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    webSearches: a.webSearches + b.webSearches,
    webFetches: a.webFetches + b.webFetches,
  };
}
function fromApiUsage(u: BetaUsage): Usage {
  return {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
    webSearches: u.server_tool_use?.web_search_requests ?? 0,
    webFetches: u.server_tool_use?.web_fetch_requests ?? 0,
  };
}
export function estimateCostUsd(u: Usage): number {
  const usd =
    (u.inputTokens * PRICE.inputPerM +
      u.outputTokens * PRICE.outputPerM +
      u.cacheReadTokens * PRICE.cacheReadPerM +
      u.cacheWriteTokens * PRICE.cacheWritePerM) /
      1_000_000 +
    u.webSearches * PER_SEARCH;
  return Math.round(usd * 100) / 100;
}

export const webSearchTool = (maxUses: number): BetaToolUnion => ({
  type: "web_search_20260318",
  name: "web_search",
  max_uses: maxUses,
});
/** 12k tokens per page keeps a docs page's useful part; the first Calendly run read 21 pages at 20k and cost $3.84. */
export const webFetchTool = (maxUses: number, maxContentTokens = 12_000): BetaToolUnion => ({
  type: "web_fetch_20260318",
  name: "web_fetch",
  max_uses: maxUses,
  max_content_tokens: maxContentTokens,
});

/** JSON Schema for a tool's input, from the zod schema (the single source of truth). */
function inputSchemaOf(schema: z.ZodType): BetaTool["input_schema"] {
  const json = z.toJSONSchema(schema) as Record<string, unknown>;
  delete json.$schema;
  return json as BetaTool["input_schema"];
}

export type FetchedSource = { url: string; title?: string };

/** partial: research was cut short by wrapUp and the model wrote up what it had. */
export type LoopResult<T> = { result: T; usage: Usage; fetched: FetchedSource[]; partial: boolean };

/**
 * Blocks from an interrupted response that are safe to send back: everything
 * fully received, minus server tool calls whose results never arrived.
 * Appending these keeps the history append-only, so thinking signatures stay valid.
 */
export function completedBlocks(blocks: BetaContentBlock[]): BetaContentBlock[] {
  const resultIds = new Set(
    blocks.filter((b) => "tool_use_id" in b).map((b) => (b as { tool_use_id: string }).tool_use_id),
  );
  return blocks.filter((b) => b.type !== "tool_use" && (b.type !== "server_tool_use" || resultIds.has(b.id)));
}

export async function runToolLoop<T>(opts: {
  stage: Stage;
  system: string;
  user: string;
  tools: BetaToolUnion[];
  submit: { name: string; description: string; schema: z.ZodType<T> };
  effort: "low" | "medium" | "high";
  emit: Emit;
  maxTokens?: number;
  maxRequests?: number;
  /** Abort the stage after this many ms (Vercel Hobby functions stop at 300s). */
  deadlineMs?: number;
  /**
   * If the model is still researching after this many ms, stop it and ask it to
   * submit what it has (gaps marked unknown), so a slow run ends in a partial
   * answer instead of a timeout. Tools stay unchanged (changing them mid-run
   * would invalidate the model's earlier thinking).
   */
  wrapUp?: { afterMs: number; message: string };
}): Promise<LoopResult<T>> {
  const { stage, emit, submit } = opts;
  const submitTool: BetaTool = {
    name: submit.name,
    description: submit.description,
    input_schema: inputSchemaOf(submit.schema),
    eager_input_streaming: true,
  };
  const tools = [...opts.tools, submitTool];
  const messages: BetaMessageParam[] = [{ role: "user", content: opts.user }];
  const abort = new AbortController();
  const timer = opts.deadlineMs ? setTimeout(() => abort.abort(), opts.deadlineMs) : undefined;
  // Soft stop: only interrupts while the model is still researching, never once it has started submitting.
  const wrap = new AbortController();
  let writing = false;
  let partial = false;
  const wrapTimer = opts.wrapUp
    ? setTimeout(() => {
        if (!writing) wrap.abort();
      }, opts.wrapUp.afterMs)
    : undefined;
  let usage = emptyUsage();
  const fetched = new Map<string, FetchedSource>();
  let nudges = 0;
  let invalidSubmits = 0;
  let streamRetries = 0;

  const onBlock = (b: BetaContentBlock) => {
    if (b.type === "server_tool_use") {
      const input = b.input as { query?: unknown; url?: unknown };
      if (b.name === "web_search" && typeof input.query === "string") emit({ type: "search", stage, query: input.query });
      if (b.name === "web_fetch" && typeof input.url === "string") emit({ type: "fetch", stage, url: input.url });
    }
    if (b.type === "web_fetch_tool_result" && b.content.type === "web_fetch_result") {
      fetched.set(b.content.url, { url: b.content.url, title: b.content.content.title ?? undefined });
    }
  };

  try {
    for (let request = 0; request < (opts.maxRequests ?? 12); request++) {
      const stream = anthropic().beta.messages.stream(
        {
          model: MODEL,
          max_tokens: opts.maxTokens ?? 32_000,
          system: opts.system,
          messages,
          tools,
          thinking: { type: "adaptive" },
          output_config: { effort: opts.effort },
          // Each continuation re-sends the whole conversation (pages read so far);
          // caching bills those repeats at $0.20/M instead of $4/M.
          cache_control: { type: "ephemeral" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        },
        { signal: partial ? abort.signal : AbortSignal.any([abort.signal, wrap.signal]) },
      );
      stream.on("contentBlock", onBlock);
      stream.on("streamEvent", (e) => {
        if (e.type === "content_block_start" && e.content_block.type === "tool_use" && e.content_block.name === submit.name)
          writing = true;
      });

      let msg: BetaMessage;
      try {
        msg = await stream.finalMessage();
        streamRetries = 0;
      } catch (err) {
        if (abort.signal.aborted) throw new AgentError(`Ran out of time during ${stage}.`, stage, true);
        if (wrap.signal.aborted && !partial && opts.wrapUp) {
          partial = true;
          const snap = stream.currentMessage;
          if (snap) usage = addUsage(usage, fromApiUsage(snap.usage));
          emit({ type: "note", stage, text: "Taking longer than usual: writing up what was found so far. Gaps will be marked unknown." });
          appendTurn(messages, "assistant", completedBlocks(snap?.content ?? []));
          appendTurn(messages, "user", [{ type: "text", text: opts.wrapUp.message }]);
          continue;
        }
        if (err instanceof Anthropic.APIError || streamRetries++ >= 2) throw err;
        continue; // dropped connection or unparseable tool input: re-issue the turn
      }
      usage = addUsage(usage, fromApiUsage(msg.usage));
      emit({ type: "cost", stage, estimatedCostUsd: estimateCostUsd(usage) });

      if (msg.stop_reason === "refusal") throw new AgentError("The model declined this request.", stage);
      if (msg.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: msg.content });
        continue; // server-side loop hit its limit; resume unchanged
      }

      const toolUses = msg.content.filter((b) => b.type === "tool_use");
      const submitted = toolUses.find((b) => b.name === submit.name);
      if (submitted) {
        if (msg.stop_reason === "max_tokens")
          throw new AgentError("The answer was cut off (too long). Try again.", stage);
        const parsed = submit.schema.safeParse(submitted.input);
        if (parsed.success) return { result: parsed.data, usage, fetched: [...fetched.values()], partial };
        if (invalidSubmits++ >= 1)
          throw new AgentError(`The model's answer didn't match the required format: ${z.prettifyError(parsed.error).slice(0, 500)}`, stage);
        emit({ type: "note", stage, text: "Answer didn't match the required format; asking the model to fix it." });
        messages.push({ role: "assistant", content: msg.content });
        const results: BetaToolResultBlockParam[] = toolUses.map((t) => ({
          type: "tool_result",
          tool_use_id: t.id,
          is_error: true,
          content:
            t.id === submitted.id
              ? `Validation failed. Fix these problems and call ${submit.name} again with the complete object:\n${z.prettifyError(parsed.error)}`
              : `Unknown tool ${t.name}.`,
        }));
        messages.push({ role: "user", content: results });
        continue;
      }

      if (toolUses.length > 0) {
        // The model called a tool we don't have; tell it and carry on.
        messages.push({ role: "assistant", content: msg.content });
        messages.push({
          role: "user",
          content: toolUses.map((t) => ({ type: "tool_result" as const, tool_use_id: t.id, is_error: true, content: `Unknown tool ${t.name}. Use ${submit.name} to submit.` })),
        });
        continue;
      }

      // Ended without submitting: ask once.
      if (nudges++ >= 1) throw new AgentError("The model stopped without submitting an answer.", stage);
      messages.push({ role: "assistant", content: msg.content });
      messages.push({
        role: "user",
        content: `Call ${submit.name} now with your findings. Use "unknown" for anything you couldn't confirm.`,
      });
    }
    throw new AgentError("The agent took too many steps without finishing.", stage);
  } finally {
    if (timer) clearTimeout(timer);
    if (wrapTimer) clearTimeout(wrapTimer);
  }
}

/** Add content to the conversation, merging into the last turn when it has the same role (e.g. after pause_turn). */
export function appendTurn(messages: BetaMessageParam[], role: "user" | "assistant", content: BetaMessageParam["content"] & unknown[]) {
  if (content.length === 0) return;
  const last = messages[messages.length - 1];
  if (last?.role === role) {
    const prev = typeof last.content === "string" ? [{ type: "text" as const, text: last.content }] : last.content;
    last.content = [...prev, ...(content as typeof prev)];
  } else messages.push({ role, content } as BetaMessageParam);
}
