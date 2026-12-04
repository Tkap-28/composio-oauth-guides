import { defineConfig } from "vitest/config";

// *.live.test.ts files talk to real services (Vercel Blob, Anthropic): they need
// keys and can cost money, so they only run via `npm run test:live <file>`.
const live = process.env.LIVE_TESTS === "1";

export default defineConfig({
  test: {
    include: live ? ["**/*.live.test.ts"] : ["**/*.test.ts"],
    exclude: live ? ["**/node_modules/**"] : ["**/node_modules/**", "**/*.live.test.ts"],
  },
});
