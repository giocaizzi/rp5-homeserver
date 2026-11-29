import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "./env";
import { proxyHandler } from "./proxy";

const env = {
  SERVICE_NAME: "test",
  UPSTREAM_URL: "https://upstream.example/mcp",
  ALLOW_GROUPS: "owner",
  ALLOWED_EMAILS: "owner@example.com",
  UPSTREAM_BEARER: "app-bearer",
  CF_ACCESS_CLIENT_ID: "cf-id",
  CF_ACCESS_CLIENT_SECRET: "cf-secret",
} as unknown as Env;

const ctx = { props: { email: "owner@example.com" } } as unknown as ExecutionContext & { props: { email: string } };

interface Seen {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

/** Replace global fetch with a recorder that answers `reply`. */
function upstream(reply: () => Response): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      seen.push({
        url,
        method: init.method ?? "GET",
        headers: init.headers as Headers,
        body: init.body ? await new Response(init.body as BodyInit).text() : "",
      });
      return reply();
    }),
  );
  return seen;
}

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("https://worker.example/mcp?x=1", { method: "POST", body, headers });

afterEach(() => vi.unstubAllGlobals());

describe("proxy headers", () => {
  it("forwards only the MCP allowlist and swaps in upstream credentials", async () => {
    const seen = upstream(() => new Response("{}"));
    await proxyHandler.fetch(
      post("{}", {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": "tools/call",
        "mcp-name": "get_thing",
        authorization: "Bearer claude-token",
        cookie: "browser=1",
        "x-stainless-os": "mac",
      }),
      env,
      ctx,
    );
    const h = seen[0].headers;
    expect(seen[0].url).toBe("https://upstream.example/mcp?x=1");
    expect(h.get("mcp-protocol-version")).toBe("2026-07-28");
    expect(h.get("mcp-method")).toBe("tools/call");
    expect(h.get("mcp-name")).toBe("get_thing");
    expect(h.get("authorization")).toBe("Bearer app-bearer");
    expect(h.get("cf-access-client-id")).toBe("cf-id");
    expect(h.get("cookie")).toBeNull();
    expect(h.get("x-stainless-os")).toBeNull();
  });

  it("passes Mcp-Session-Id through when present and never invents one", async () => {
    const seen = upstream(() => new Response("{}"));
    await proxyHandler.fetch(post("{}", { "mcp-session-id": "sess-1" }), env, ctx);
    await proxyHandler.fetch(post("{}"), env, ctx);
    expect(seen[0].headers.get("mcp-session-id")).toBe("sess-1");
    expect(seen[1].headers.has("mcp-session-id")).toBe(false);
  });

  it("honours the Basic scheme and extra upstream headers", async () => {
    const seen = upstream(() => new Response("{}"));
    const custom = { ...env, UPSTREAM_AUTH_SCHEME: "Basic", UPSTREAM_EXTRA_HEADERS: '{"X-Api-Key":"k"}' } as Env;
    await proxyHandler.fetch(post("{}"), custom, ctx);
    expect(seen[0].headers.get("authorization")).toBe("Basic app-bearer");
    expect(seen[0].headers.get("x-api-key")).toBe("k");
  });
});

describe("proxy bodies", () => {
  it("leaves a multi-round-trip request and its input_required reply untouched", async () => {
    const request = JSON.stringify({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "t", inputResponses: { ask: { action: "accept", content: { ok: true } } } },
    });
    const reply = JSON.stringify({
      jsonrpc: "2.0",
      id: 7,
      result: { resultType: "input_required", inputRequests: { ask: { message: "sure?" } }, ttlMs: 5000, cacheScope: "private" },
    });
    const seen = upstream(
      () => new Response(reply, { status: 200, headers: { "content-type": "application/json", "mcp-session-id": "sess-2" } }),
    );
    const resp = await proxyHandler.fetch(post(request), env, ctx);
    expect(seen[0].body).toBe(request);
    expect(await resp.text()).toBe(reply);
    expect(resp.headers.get("mcp-session-id")).toBe("sess-2");
  });

  it("streams SSE responses back and keeps upstream status", async () => {
    upstream(() => new Response("event: message\ndata: {}\n\n", { status: 202, headers: { "content-type": "text/event-stream" } }));
    const resp = await proxyHandler.fetch(post("{}"), env, ctx);
    expect(resp.status).toBe(202);
    expect(resp.headers.get("content-type")).toBe("text/event-stream");
    expect(await resp.text()).toBe("event: message\ndata: {}\n\n");
  });
});

describe("proxy access", () => {
  it("refuses an address removed from the allowlist without calling upstream", async () => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post("{}"), env, { props: { email: "gone@example.com" } } as typeof ctx);
    expect(resp.status).toBe(403);
    expect(seen).toHaveLength(0);
  });
});
