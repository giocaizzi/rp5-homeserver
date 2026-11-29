import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "./env";
import { GoogleHandler } from "./google-handler";
import worker from "./index";

const ORIGIN = "https://mcp-connector-test.example.workers.dev";

async function metadata(): Promise<Record<string, unknown>> {
  const env = { ALLOW_GROUPS: "owner", ALLOWED_EMAILS: "owner@example.com" } as unknown as Env;
  const resp = await worker.fetch(
    new Request(`${ORIGIN}/.well-known/oauth-authorization-server`),
    env,
    {} as ExecutionContext,
  );
  return (await resp.json()) as Record<string, unknown>;
}

const flags = (on: boolean) => vi.stubGlobal("Cloudflare", { compatibilityFlags: { global_fetch_strictly_public: on } });

afterEach(() => vi.unstubAllGlobals());

describe("authorization server metadata", () => {
  it("advertises Client ID Metadata Documents and keeps DCR while the compat flag is on", async () => {
    flags(true);
    const m = await metadata();
    expect(m.client_id_metadata_document_supported).toBe(true);
    expect(m.registration_endpoint).toBe(`${ORIGIN}/register`);
    expect(m.authorization_response_iss_parameter_supported).toBe(true);
    expect(m.issuer).toBe(ORIGIN);
  });

  it("drops CIMD without global_fetch_strictly_public, which is why wrangler.jsonc sets it", async () => {
    flags(false);
    expect((await metadata()).client_id_metadata_document_supported).toBe(false);
  });
});

describe("callback issuer identification (RFC 9207)", () => {
  it("returns a Google denial to the client with state and iss", async () => {
    const authReq = {
      clientId: "c",
      redirectUri: "http://localhost:3118/callback",
      state: "client-state",
      issuer: ORIGIN,
    };
    const env = {
      OAUTH_PROVIDER: { finishUpstream: async () => ({ request: authReq, headers: new Headers() }) },
    } as unknown as Env;
    const resp = await GoogleHandler.fetch(new Request(`${ORIGIN}/callback?error=access_denied`), env);
    expect(resp.status).toBe(302);
    const to = new URL(resp.headers.get("location")!);
    expect(to.origin + to.pathname).toBe("http://localhost:3118/callback");
    expect(to.searchParams.get("error")).toBe("access_denied");
    expect(to.searchParams.get("state")).toBe("client-state");
    expect(to.searchParams.get("iss")).toBe(ORIGIN);
  });
});
