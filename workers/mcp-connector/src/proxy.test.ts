import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "./env";
import { proxyHandler } from "./proxy";

const env = {
  SERVICE_NAME: "test",
  UPSTREAM_URL: "https://upstream.example/mcp",
  ALLOW_GROUPS: "owner",
  POLICY: JSON.stringify({
    id: "test",
    groups: { owner: "write" },
    risk: "write",
    tools: { allow: ["*"], deny: ["forbidden"], default: "allow" },
    codemode: "off",
  }),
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
      post(rpc("tools/call", { name: "get_thing" }), {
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
    expect(seen[0].url).toBe("https://upstream.example/mcp");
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
    await proxyHandler.fetch(post(rpc("ping"), { "mcp-session-id": "sess-1" }), env, ctx);
    await proxyHandler.fetch(post(rpc("ping")), env, ctx);
    expect(seen[0].headers.get("mcp-session-id")).toBe("sess-1");
    expect(seen[1].headers.has("mcp-session-id")).toBe(false);
  });

  it("honours the Basic scheme and extra upstream headers", async () => {
    const seen = upstream(() => new Response("{}"));
    const custom = { ...env, UPSTREAM_AUTH_SCHEME: "Basic", UPSTREAM_EXTRA_HEADERS: '{"X-Api-Key":"k"}' } as Env;
    await proxyHandler.fetch(post(rpc("ping")), custom, ctx);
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
    const resp = await proxyHandler.fetch(post(rpc("ping")), env, ctx);
    expect(resp.status).toBe(202);
    expect(resp.headers.get("content-type")).toBe("text/event-stream");
    expect(await resp.text()).toBe("event: message\ndata: {}\n\n");
  });
});

describe("proxy access", () => {
  it("refuses an address removed from the allowlist without calling upstream", async () => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post(rpc("ping")), env, { props: { email: "gone@example.com" } } as typeof ctx);
    expect(resp.status).toBe(403);
    expect(seen).toHaveLength(0);
  });
});

const rpc = (method: string, params?: unknown, id: number | string = 7) => JSON.stringify({ jsonrpc: "2.0", id, method, params });
const callBody = (name: string) => rpc("tools/call", { name, arguments: {} });
interface RpcErrorBody {
  error: { code: number; message: string };
}
async function errorOf(r: Response): Promise<RpcErrorBody["error"]> {
  const body = (await r.json()) as RpcErrorBody; // Response.json() is untyped; the callers assert the fields
  return body.error;
}

describe("proxy policy: tools/call", () => {
  it("forwards an allowed call verbatim", async () => {
    const seen = upstream(() => new Response("{}"));
    const body = callBody("get_thing");
    const resp = await proxyHandler.fetch(post(body), env, ctx);
    expect(resp.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0].body).toBe(body);
  });

  it("answers a denied call with a JSON-RPC error and never calls upstream", async () => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post(callBody("forbidden")), env, ctx);
    expect(seen).toHaveLength(0);
    expect(resp.status).toBe(200);
    expect(resp.headers.get("content-type")).toBe("application/json");
    expect(await resp.json()).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32003, message: "Tool call denied by policy (tool-denied)" },
    });
  });

  it("takes method and name from the body when the headers are absent", async () => {
    const seen = upstream(() => new Response("{}"));
    await proxyHandler.fetch(post(callBody("forbidden")), env, ctx);
    expect(seen).toHaveLength(0);
  });

  it("refuses a body that disagrees with its Mcp-Name header", async () => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post(callBody("forbidden"), { "mcp-method": "tools/call", "mcp-name": "get_thing" }), env, ctx);
    expect(seen).toHaveLength(0);
    expect(resp.status).toBe(400);
  });

  it("refuses a tools/call hidden behind a harmless Mcp-Method header", async () => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post(callBody("forbidden"), { "mcp-method": "tools/list" }), env, ctx);
    expect(seen).toHaveLength(0);
    expect(resp.status).toBe(400);
  });

  it("denies a non-JSON body even when the headers name an allowed tool", async () => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post("not json", { "mcp-method": "tools/list" }), env, ctx);
    expect(seen).toHaveLength(0);
    expect(resp.status).toBe(200);
    expect(await resp.json()).toEqual({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  });

  it("refuses JSON-RPC batches", async () => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post(`[${callBody("forbidden")}]`), env, ctx);
    expect(seen).toHaveLength(0);
    expect(resp.status).toBe(400);
  });

  it("refuses a tools/call without a name", async () => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post(rpc("tools/call", {})), env, ctx);
    expect(seen).toHaveLength(0);
    expect((await errorOf(resp)).message).toContain("missing-tool-name");
  });

  it("fails closed when the Worker has no policy", async () => {
    const seen = upstream(() => new Response("{}"));
    const bare = { ...env, POLICY: undefined } as Env;
    const resp = await proxyHandler.fetch(post(callBody("get_thing")), bare, ctx);
    expect(seen).toHaveLength(0);
    expect((await errorOf(resp)).message).toContain("no-policy");
  });

  it("passes non-tool methods through", async () => {
    const seen = upstream(() => new Response("{}"));
    await proxyHandler.fetch(post(rpc("ping")), env, ctx);
    expect(seen).toHaveLength(1);
  });
});

describe("proxy policy: tools/list", () => {
  const list = {
    jsonrpc: "2.0",
    id: 7,
    result: { tools: [{ name: "get_thing" }, { name: "forbidden" }], nextCursor: "c1", ttlMs: 5000, cacheScope: "private", resultType: "complete" },
  };

  it("drops the tools the caller may not call and keeps every other field", async () => {
    upstream(() => new Response(JSON.stringify(list), { headers: { "content-type": "application/json", "content-length": "999" } }));
    const resp = await proxyHandler.fetch(post(rpc("tools/list")), env, ctx);
    expect(resp.headers.get("content-length")).toBeNull();
    expect(await resp.json()).toEqual({ ...list, result: { ...list.result, tools: [{ name: "get_thing" }] } });
  });

  it("filters an SSE reply event by event and keeps the other lines", async () => {
    const sse = `event: message\nid: 1\ndata: ${JSON.stringify(list)}\n\nevent: ping\ndata: {}\n\n`;
    upstream(() => new Response(sse, { headers: { "content-type": "text/event-stream" } }));
    const resp = await proxyHandler.fetch(post(rpc("tools/list")), env, ctx);
    const text = await resp.text();
    expect(text).toBe(
      `event: message\nid: 1\ndata: ${JSON.stringify({ ...list, result: { ...list.result, tools: [{ name: "get_thing" }] } })}\n\nevent: ping\ndata: {}\n\n`,
    );
  });

  it("returns an upstream error reply unchanged", async () => {
    upstream(() => new Response("boom", { status: 500, headers: { "content-type": "text/plain" } }));
    const resp = await proxyHandler.fetch(post(rpc("tools/list")), env, ctx);
    expect(resp.status).toBe(500);
    expect(await resp.text()).toBe("boom");
  });

  it("leaves a reply that is not a tools list alone", async () => {
    const reply = JSON.stringify({ jsonrpc: "2.0", id: 7, error: { code: -32601, message: "nope" } });
    upstream(() => new Response(reply, { headers: { "content-type": "application/json" } }));
    const resp = await proxyHandler.fetch(post(rpc("tools/list")), env, ctx);
    expect(await resp.text()).toBe(reply);
  });
});

describe("audit log", () => {
  const TP = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
  const call = (name: string, args: unknown) =>
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args, _meta: { traceparent: TP } } });

  function lines(spy: ReturnType<typeof vi.spyOn>): Record<string, unknown>[] {
    return spy.mock.calls.map((c: unknown[]) => JSON.parse(String(c[0])) as Record<string, unknown>);
  }

  it("logs one allow line with the trace id, and forwards the body untouched", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const seen = upstream(() => new Response("{}", { headers: { "content-type": "application/json" } }));
    const body = call("get_thing", { secret: "SECRET-ARG" });
    await proxyHandler.fetch(post(body), env, ctx);
    expect(seen[0].body).toBe(body);
    const [line] = lines(log);
    expect(lines(log)).toHaveLength(1);
    expect(line).toMatchObject({ audit: "mcp", server: "test", method: "tools/call", tool: "get_thing", decision: "allow", status: 200, traceparent: TP });
    expect(line.caller).toMatch(/^[0-9a-f]{16}$/);
    expect(typeof line.latency_ms).toBe("number");
    expect(typeof line.ts).toBe("string");
    log.mockRestore();
  });

  it("logs a deny with its reason and leaks no arguments, results, email or tokens", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    upstream(() => new Response('{"result":"SECRET-RESULT"}', { headers: { "content-type": "application/json" } }));
    await proxyHandler.fetch(post(call("forbidden", { secret: "SECRET-ARG" })), env, ctx);
    await proxyHandler.fetch(post(call("get_thing", { secret: "SECRET-ARG" })), env, ctx);
    const all = [...lines(log), ...lines(warn)];
    expect(all[0]).toMatchObject({ decision: "deny", reason: "tool-denied", tool: "forbidden" });
    const text = JSON.stringify(all);
    for (const leak of ["SECRET-ARG", "SECRET-RESULT", "owner@example.com", "app-bearer", "cf-secret"]) expect(text).not.toContain(leak);
    log.mockRestore();
    warn.mockRestore();
  });

  it("drops a malformed traceparent from the log", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    upstream(() => new Response("{}"));
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_thing", _meta: { traceparent: "SECRET-ARG" } } });
    await proxyHandler.fetch(post(body), env, ctx);
    expect(lines(log)[0]).not.toHaveProperty("traceparent");
    log.mockRestore();
  });
});

describe("proxy bypass attempts", () => {
  const deny = async (body: string, code: number, headers: Record<string, string> = {}) => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post(body, headers), env, ctx);
    expect(seen).toHaveLength(0);
    expect(resp.status).toBe(200);
    expect((await errorOf(resp)).code).toBe(code);
  };

  it("denies a NaN body that other parsers would read differently", async () => {
    await deny('{"jsonrpc":"2.0","id":NaN,"method":"tools/call","params":{"name":"forbidden"}}', -32700);
  });

  it("denies a Method key that collides case-insensitively", async () => {
    await deny('{"jsonrpc":"2.0","id":1,"method":"tools/list","Method":"tools/call","params":{"name":"forbidden"}}', -32600);
  });

  it("denies a case-variant duplicate of params.name", async () => {
    await deny('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_thing","Name":"forbidden"}}', -32600);
  });

  it("denies a body whose method is missing or not a string", async () => {
    await deny('{"jsonrpc":"2.0","id":1}', -32600);
    await deny('{"jsonrpc":"2.0","id":1,"method":5}', -32600);
    await deny("42", -32600);
  });

  it.each(["resources/read", "prompts/get", "tasks/get", "completion/complete", "logging/setLevel"])("denies the method %s", async (m) => {
    await deny(rpc(m, {}), -32601);
  });

  it.each(["initialize", "ping", "tools/list", "server/discover", "notifications/initialized"])("relays the method %s", async (m) => {
    const seen = upstream(() => new Response("{}"));
    await proxyHandler.fetch(post(rpc(m, {})), env, ctx);
    expect(seen).toHaveLength(1);
  });

  it("forwards the canonical re-serialization, not the raw text", async () => {
    const seen = upstream(() => new Response("{}"));
    await proxyHandler.fetch(post('{ "jsonrpc" : "2.0", "id":1, "method":"ping",\n "params":{"a":1,"a":2} }'), env, ctx);
    expect(seen[0].body).toBe('{"jsonrpc":"2.0","id":1,"method":"ping","params":{"a":2}}');
  });

  it("refuses PUT and drops bodies on non-POST methods", async () => {
    const seen = upstream(() => new Response("{}"));
    const put = await proxyHandler.fetch(new Request("https://worker.example/mcp", { method: "PUT", body: callBody("forbidden") }), env, ctx);
    expect(put.status).toBe(405);
    const del = await proxyHandler.fetch(new Request("https://worker.example/mcp", { method: "DELETE", body: callBody("forbidden") }), env, ctx);
    expect(del.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe("DELETE");
    expect(seen[0].body).toBe("");
  });

  it("filters a CRLF-delimited SSE tools list", async () => {
    const list = { jsonrpc: "2.0", id: 7, result: { tools: [{ name: "get_thing" }, { name: "forbidden" }] } };
    upstream(() => new Response(`event: message\r\ndata: ${JSON.stringify(list)}\r\n\r\n`, { headers: { "content-type": "text/event-stream" } }));
    const resp = await proxyHandler.fetch(post(rpc("tools/list")), env, ctx);
    expect(await resp.text()).not.toContain("forbidden");
  });
});

describe("discovery: search", () => {
  const searchEnv = {
    ...env,
    POLICY: JSON.stringify({
      id: "test",
      groups: { owner: "read" },
      risk: "read",
      tools: { allow: ["*"], deny: ["secret_*"], default: "allow" },
      codemode: "off",
      discovery: "search",
    }),
  } as unknown as Env;
  const catalog = {
    jsonrpc: "2.0",
    id: 1,
    result: {
      tools: [
        { name: "list_pods", description: "List Kubernetes pods" },
        { name: "get_logs", description: "Read the logs of a pod" },
        { name: "secret_dump", description: "Dump secrets" },
      ],
    },
  };
  const text = (r: unknown) => JSON.parse(((r as { result: { content: { text: string }[] } }).result.content[0]).text);

  it("lists only the three meta-tools, without asking the upstream", async () => {
    const seen = upstream(() => new Response("{}"));
    const body = (await (await proxyHandler.fetch(post(rpc("tools/list")), searchEnv, ctx)).json()) as { result: { tools: { name: string }[] } };
    expect(body.result.tools.map((t) => t.name)).toEqual(["search_tools", "get_tool_details", "call_tool"]);
    expect(seen).toHaveLength(0);
  });

  it("searches the upstream catalog and hides tools the policy refuses", async () => {
    const seen = upstream(() => new Response(JSON.stringify(catalog), { headers: { "content-type": "application/json" } }));
    const resp = await proxyHandler.fetch(post(rpc("tools/call", { name: "search_tools", arguments: { query: "pod logs" } }), { "mcp-name": "search_tools" }), searchEnv, ctx);
    expect(text(await resp.json()).map((t: { name: string }) => t.name)).toEqual(["get_logs", "list_pods"]);
    expect(JSON.parse(seen[0].body).method).toBe("tools/list");
    expect(seen[0].headers.get("mcp-name")).toBeNull();
    const none = await proxyHandler.fetch(post(rpc("tools/call", { name: "search_tools", arguments: { query: "secret" } })), searchEnv, ctx);
    expect(text(await none.json()).map((t: { name: string }) => t.name)).not.toContain("secret_dump");
  });

  it("returns the full definition of one tool, and refuses one the policy hides", async () => {
    upstream(() => new Response(JSON.stringify(catalog), { headers: { "content-type": "application/json" } }));
    const ok = await proxyHandler.fetch(post(rpc("tools/call", { name: "get_tool_details", arguments: { name: "list_pods" } })), searchEnv, ctx);
    expect(text(await ok.json()).description).toBe("List Kubernetes pods");
    const hidden = await proxyHandler.fetch(post(rpc("tools/call", { name: "get_tool_details", arguments: { name: "secret_dump" } })), searchEnv, ctx);
    expect(((await hidden.json()) as { result: { isError?: boolean } }).result.isError).toBe(true);
  });

  it("forwards call_tool as a plain tools/call of the target tool", async () => {
    const seen = upstream(() => new Response("{}"));
    await proxyHandler.fetch(
      post(rpc("tools/call", { name: "call_tool", arguments: { name: "list_pods", arguments: { ns: "a" } }, _meta: { traceparent: "x" } }), { "mcp-name": "call_tool" }),
      searchEnv,
      ctx,
    );
    const sent = JSON.parse(seen[0].body);
    expect(sent.params).toMatchObject({ name: "list_pods", arguments: { ns: "a" } });
    expect(seen[0].headers.get("mcp-name")).toBe("list_pods");
  });

  it("runs call_tool through the policy: a denied target never reaches the upstream", async () => {
    const seen = upstream(() => new Response("{}"));
    const resp = await proxyHandler.fetch(post(rpc("tools/call", { name: "call_tool", arguments: { name: "secret_dump" } })), searchEnv, ctx);
    expect(((await resp.json()) as { error: { code: number } }).error.code).toBe(-32003);
    expect(seen).toHaveLength(0);
  });

  it("rejects call_tool with a bad target or a meta-tool as target", async () => {
    const seen = upstream(() => new Response("{}"));
    for (const args of [{}, { name: "call_tool" }, { name: "list_pods", arguments: [1] }]) {
      const resp = await proxyHandler.fetch(post(rpc("tools/call", { name: "call_tool", arguments: args })), searchEnv, ctx);
      expect(((await resp.json()) as { error: { code: number } }).error.code).toBe(-32602);
    }
    expect(seen).toHaveLength(0);
  });
});
