import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Plain Node runtime: the Worker code under test only uses web-standard APIs
// (fetch, Request, Response, crypto.subtle), which Node provides. The OAuth library
// imports the Workers-only `cloudflare:workers` module (it only needs the
// WorkerEntrypoint class for `instanceof`), so that module is stubbed.
export default defineConfig({
  resolve: {
    alias: {
      "cloudflare:workers": fileURLToPath(new URL("./test/cloudflare-workers-stub.ts", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    server: { deps: { inline: ["@cloudflare/workers-oauth-provider"] } },
  },
});
