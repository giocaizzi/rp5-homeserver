import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalJson, handleAdmin } from "./admin";
import type { Env } from "./env";

const env = {
  SERVICE_NAME: "test",
  UPSTREAM_URL: "https://upstream.example/mcp",
  UPSTREAM_BEARER: "app-bearer",
  CF_ACCESS_CLIENT_ID: "cf-id",
  CF_ACCESS_CLIENT_SECRET: "cf-secret",
  ADMIN_TOKEN: "admin-secret",
} as unknown as Env;

const get = (token?: string, path = "/admin/discover", method = "GET") =>
  new Request(`https://worker.example${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} });

type Handler = (method: string, params: Record<string, unknown> | undefined, headers: Headers) => Response | object;

/** Fake JSON-RPC upstream; records every method it was asked. */
function upstream(handler: Handler): string[] {
  const methods: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { method: string; params?: Record<string, unknown> };
      methods.push(body.method);
      const out = handler(body.method, body.params, init.headers as Headers);
      return out instanceof Response ? out : Response.json({ jsonrpc: "2.0", id: 1, result: out });
    }),
  );
  return methods;
}

afterEach(() => vi.unstubAllGlobals());

describe("admin auth", () => {
  it("does not exist without ADMIN_TOKEN, and ignores other paths", async () => {
    const { ADMIN_TOKEN: _omit, ...rest } = env;
    expect((await handleAdmin(get("x"), rest as Env))?.status).toBe(404);
    expect(await handleAdmin(get("admin-secret", "/mcp"), env)).toBeNull();
  });

  it("rejects a missing, wrong or same-prefix token and non-GET", async () => {
    const methods = upstream(() => ({}));
    expect((await handleAdmin(get(), env))?.status).toBe(401);
    expect((await handleAdmin(get("wrong"), env))?.status).toBe(401);
    expect((await handleAdmin(get("admin-secre"), env))?.status).toBe(401);
    expect((await handleAdmin(get("admin-secret", "/admin/discover", "POST"), env))?.status).toBe(405);
    expect(methods).toHaveLength(0);
  });
});

describe("admin discover", () => {
  const tool = (name: string, schema: object, annotations?: object) => ({ name, description: "never reported", inputSchema: schema, annotations });

  it("pages through tools/list, hashes schemas, and never calls a tool", async () => {
    const methods = upstream((method, params, headers) => {
      expect(headers.get("authorization")).toBe("Bearer app-bearer");
      if (method === "server/discover") return { supportedVersions: ["2026-07-28"], serverInfo: { name: "up" } };
      if (!params?.cursor) return { tools: [tool("zeta", { type: "object" }, { readOnlyHint: true })], nextCursor: "p2" };
      return { tools: [tool("alpha", { type: "object", properties: { a: { type: "string" } } })] };
    });
    const resp = await handleAdmin(get("admin-secret"), env);
    const snap = (await resp!.json()) as { tools: { name: string; annotations: unknown; inputSchemaHash: string }[]; toolCount: number; discover: unknown };
    expect(methods).toEqual(["server/discover", "tools/list", "tools/list"]);
    expect(snap.toolCount).toBe(2);
    expect(snap.tools.map((t) => t.name)).toEqual(["alpha", "zeta"]);
    expect(snap.tools[1].annotations).toEqual({ readOnlyHint: true });
    expect(JSON.stringify(snap)).not.toContain("never reported");
    expect(snap.discover).toEqual({ supportedVersions: ["2026-07-28"], serverInfo: { name: "up" } });
  });

  it("changes the hash when a schema changes but not when its key order does", async () => {
    const hashOf = async (schema: object) => {
      upstream((m) => (m === "tools/list" ? { tools: [tool("t", schema)] } : new Response("nope", { status: 404 })));
      const snap = (await (await handleAdmin(get("admin-secret"), env))!.json()) as { tools: { inputSchemaHash: string }[] };
      return snap.tools[0].inputSchemaHash;
    };
    const base = await hashOf({ type: "object", required: ["a"], properties: { a: {}, b: {} } });
    expect(await hashOf({ properties: { b: {}, a: {} }, required: ["a"], type: "object" })).toBe(base);
    expect(await hashOf({ type: "object", required: ["b"], properties: { a: {}, b: {} } })).not.toBe(base);
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
  });

  it("falls back to an initialize handshake with the session id for stateful upstreams", async () => {
    const methods = upstream((method, _params, headers) => {
      if (method === "initialize") return Response.json({ jsonrpc: "2.0", id: 1, result: {} }, { headers: { "mcp-session-id": "s1" } });
      if (method === "tools/list" && headers.get("mcp-session-id") !== "s1") return new Response("no session", { status: 400 });
      if (method === "tools/list") return { tools: [tool("only", {})] };
      return new Response("unsupported", { status: 404 });
    });
    const snap = (await (await handleAdmin(get("admin-secret"), env))!.json()) as { handshake: boolean; toolCount: number; discover: { error?: string } };
    expect(methods).toEqual(["server/discover", "tools/list", "initialize", "notifications/initialized", "tools/list"]);
    expect(snap.handshake).toBe(true);
    expect(snap.toolCount).toBe(1);
    expect(snap.discover.error).toContain("not supported");
  });

  it("reads a tools/list answered as an SSE event", async () => {
    upstream((m) =>
      m === "tools/list"
        ? new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools: [tool("sse", {})] } })}\n\n`, {
            headers: { "content-type": "text/event-stream" },
          })
        : new Response("x", { status: 404 }),
    );
    const snap = (await (await handleAdmin(get("admin-secret"), env))!.json()) as { tools: { name: string }[] };
    expect(snap.tools.map((t) => t.name)).toEqual(["sse"]);
  });
});
