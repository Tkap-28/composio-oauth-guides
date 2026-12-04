import { startStage } from "@/lib/agent/stages";
import { ndjsonResponse } from "@/lib/agent/stream";

// Vercel Hobby allows up to 300 s per request; each stage stays under its own limit.
export const maxDuration = 120;

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  return ndjsonResponse((emit) => startStage(body, request.headers, emit));
}
