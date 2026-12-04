/**
 * Stream a stage's progress to the browser as newline-delimited JSON:
 * one AgentEvent per line, a {"type":"ping"} every 10 s so idle connections
 * stay open while the model writes, then {"type":"result", ...} or
 * {"type":"error","message"}. Errors shown to visitors never include internals.
 */
import { AgentError, type Emit } from "./events";
import { RunStateError } from "./runs";

export function ndjsonResponse(work: (emit: Emit) => Promise<Record<string, unknown>>): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (obj: unknown) => {
        if (open) controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      };
      const ping = setInterval(() => send({ type: "ping" }), 10_000);
      try {
        const result = await work((e) => send(e));
        send({ type: "result", ...result });
      } catch (e) {
        const message =
          e instanceof AgentError || e instanceof RunStateError
            ? e.message
            : "Something went wrong on our side. Please try again.";
        if (!(e instanceof AgentError || e instanceof RunStateError)) console.error(e);
        send({ type: "error", message });
      } finally {
        clearInterval(ping);
        open = false;
        controller.close();
      }
    },
  });
  return new Response(body, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
