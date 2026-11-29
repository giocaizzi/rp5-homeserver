/**
 * API handler: invoked by the OAuth library ONLY after a valid access token is
 * presented on the apiRoute (/mcp). It reverse-proxies the MCP request to the
 * self-hosted upstream, swapping Claude's bearer for the credentials the origin
 * expects:
 *   - CF-Access-Client-Id / CF-Access-Client-Secret  → traverse Cloudflare Access
 *   - Authorization: <scheme> <app token>             → satisfy the MCP server
 *     (scheme defaults to Bearer; Langfuse uses Basic)
 *   - UPSTREAM_EXTRA_HEADERS (JSON secret, optional)  → extra upstream auth
 *     headers (Portainer MCP also wants X-Portainer-API-Key)
 *
 * The upstream origin (Pi via tunnel) is never reachable without these, so it is
 * never exposed unauthenticated. The streamed response (JSON or SSE) is piped back
 * verbatim so the streamable-HTTP MCP transport works end to end.
 *
 * Stateless-safe for MCP 2026-07-28: the proxy never needs Mcp-Session-Id (a stateless
 * server issues none) but passes it through, both ways, when a stateful upstream uses
 * it. A POST body is read only to find the method and tool name and is forwarded
 * re-serialized (canonical JSON), so input_required / inputResponses / resultType / ttlMs / cacheScope reach
 * both sides untouched; nothing is cached here (no Cache API), which keeps
 * `cacheScope: private` results private.
 *
 * Policy (decide.ts) runs on every `tools/call`: a refused call is answered with a
 * JSON-RPC error (not an HTTP 403) and never reaches the upstream. `tools/list` replies
 * are rewritten to drop the tools the caller may not call; every other response streams
 * back unchanged.
 *
 * Every call writes one audit line to the Worker logs (audit.ts, indexed by Workers
 * Observability): server, hashed caller, MCP method and tool name, decision and reason,
 * status, latency and the request's `_meta.traceparent`. Never arguments, results, bodies
 * or tokens. The body, traceparent included, is forwarded upstream as canonical JSON.
 */
import { callerId, validTraceparent, writeAudit } from "./audit";
import { CALL_TOOL, DETAILS_TOOL, META_TOOLS, MAX_PAGES, SEARCH_TOOL, metaToolDefinitions, readToolsPage, searchTools, textResult } from "./discovery";
import { decide } from "./decide";
import type { Env, Props } from "./env";
import { groupsOf, isAllowedEmail } from "./policy";
import type { ServerPolicy } from "./registry";
import { SNAPSHOTS } from "./snapshots";

/** JSON-RPC error code for a call refused by policy (implementation-defined server range). */
const DENIED = -32003;

type Json = Record<string, unknown>;

interface Rpc {
  method?: string;
  name?: string;
  /** `params._meta.traceparent` (W3C), when well-formed. */
  traceparent?: string;
  id: string | number | null;
  /** The body is a JSON-RPC batch (removed from MCP in 2025-06-18); it would dodge per-message policy. */
  batch?: boolean;
  /** `params` of the request (an empty object when absent). */
  params?: Json;
}

/** Keys the policy reads; a case variant of one (`Method`, `Name`) is how parsers disagree. */
const POLICY_KEYS = ["method", "params", "name", "arguments", "id", "jsonrpc"];

function collides(o: Json): boolean {
  return Object.keys(o).some((k) => !POLICY_KEYS.includes(k) && POLICY_KEYS.includes(k.toLowerCase()));
}

/**
 * Method, tool name and id of a JSON-RPC request body, plus the canonical re-serialization
 * that is forwarded. `error` is the JSON-RPC code to answer with when the body is not a
 * single well-formed request object.
 */
function parseRpc(text: string): { rpc: Rpc; canonical: string } | { error: number; message: string } {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { error: -32700, message: "Parse error" };
  }
  if (Array.isArray(body)) return { rpc: { id: null, batch: true }, canonical: text };
  if (typeof body !== "object" || body === null) return { error: -32600, message: "Invalid request" };
  const o = body as Json;
  if (typeof o.method !== "string") return { error: -32600, message: "Invalid request: method must be a string" };
  if (collides(o)) return { error: -32600, message: "Invalid request: ambiguous keys" };
  const rawParams = o.params;
  if (typeof rawParams === "object" && rawParams !== null && !Array.isArray(rawParams) && collides(rawParams as Json)) {
    return { error: -32600, message: "Invalid request: ambiguous keys" };
  }
  const params = (typeof rawParams === "object" && rawParams !== null ? rawParams : {}) as Json;
  const meta = (typeof params._meta === "object" && params._meta !== null ? params._meta : {}) as Json;
  return {
    rpc: {
      method: o.method,
      name: typeof params.name === "string" ? params.name : undefined,
      traceparent: validTraceparent(meta.traceparent),
      id: typeof o.id === "string" || typeof o.id === "number" ? o.id : null,
      params,
    },
    canonical: JSON.stringify(o),
  };
}

/** Methods the connector relays; every other method (resources/*, prompts/*, tasks/*, ...) is refused. */
function methodAllowed(method: string): boolean {
  return (
    method === "initialize" ||
    method === "ping" ||
    method === "tools/list" ||
    method === "tools/call" ||
    method === "server/discover" ||
    method.startsWith("notifications/")
  );
}

function serverPolicy(env: Env): ServerPolicy | undefined {
  if (!env.POLICY) return undefined;
  try {
    return JSON.parse(env.POLICY) as ServerPolicy;
  } catch {
    return undefined; // fails closed: tools/call is denied without a policy
  }
}

function rpcError(id: string | number | null, code: number, message: string, status: number): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function filterResult(message: Json, keep: (name: string) => boolean): boolean {
  const result = message.result;
  if (typeof result !== "object" || result === null) return false;
  const tools = (result as Json).tools;
  if (!Array.isArray(tools)) return false;
  (result as Json).tools = tools.filter((t) => typeof (t as Json | null)?.name === "string" && keep((t as Json).name as string));
  return true;
}

/**
 * Remove from a `tools/list` reply (JSON, or SSE with one JSON message per event) every tool
 * `keep` refuses. Everything else in the reply (nextCursor, _meta, ttlMs, cacheScope,
 * resultType, SSE event/id lines) is left as it was; an unparseable reply is returned as is.
 */
export function filterToolsList(text: string, kind: "json" | "sse", keep: (name: string) => boolean): string {
  if (kind === "json") {
    try {
      const message = JSON.parse(text) as Json;
      return filterResult(message, keep) ? JSON.stringify(message) : text;
    } catch {
      return text;
    }
  }
  return text
    .split(/\r?\n\r?\n/)
    .map((event) => {
      const lines = event.split(/\r?\n/);
      const dataLines = lines.filter((l) => l.startsWith("data:"));
      if (dataLines.length === 0) return event;
      try {
        const message = JSON.parse(dataLines.map((l) => l.slice(5).replace(/^ /, "")).join("\n")) as Json;
        if (!filterResult(message, keep)) return event;
        const others = lines.filter((l) => !l.startsWith("data:"));
        return [...others, `data: ${JSON.stringify(message)}`].join("\n");
      } catch {
        return event;
      }
    })
    .join("\n\n");
}

// Forward ONLY the headers the MCP streamable-HTTP transport needs. The inbound
// request from Claude.ai carries a large browser/SDK header set (User-Agent,
// sec-*, x-stainless-*, tracing, etc.); blindly proxying that to a
// Cloudflare-proxied origin trips WAF managed rules ("Your request was
// blocked", 403). An allowlist keeps the subrequest clean and predictable.
const FORWARD_REQUEST_HEADERS = [
  "content-type",
  "accept",
  // Forwarded only when the client sent one: a stateful upstream (the stdio gateway)
  // needs it, a stateless 2026-07-28 server never sees it.
  "mcp-session-id",
  "mcp-protocol-version",
  // MCP 2026-07-28: servers reject bodies whose Mcp-Method/Mcp-Name header is missing (#314)
  "mcp-method",
  "mcp-name",
  "last-event-id",
];

/** Headers for an upstream call: the allowlisted inbound MCP headers plus the injected credentials. */
export function upstreamHeaders(env: Env, inbound: Headers, email?: string): Headers {
  const headers = new Headers();
  for (const h of FORWARD_REQUEST_HEADERS) {
    const v = inbound.get(h);
    if (v) headers.set(h, v);
  }
  headers.set(
    "authorization",
    `${env.UPSTREAM_AUTH_SCHEME ?? "Bearer"} ${env.UPSTREAM_BEARER}`,
  );
  if (env.UPSTREAM_EXTRA_HEADERS) {
    for (const [k, v] of Object.entries(JSON.parse(env.UPSTREAM_EXTRA_HEADERS))) {
      headers.set(k, String(v));
    }
  }
  headers.set("cf-access-client-id", env.CF_ACCESS_CLIENT_ID);
  headers.set("cf-access-client-secret", env.CF_ACCESS_CLIENT_SECRET);
  // Stable, benign User-Agent so the origin's WAF sees a predictable client.
  headers.set("user-agent", "mcp-connector/1.0 (+cloudflare-workers)");
  // Trace which authenticated user drove the call (best-effort).
  if (email) headers.set("x-mcp-connector-user", email);
  return headers;
}

const asObject = (v: unknown): Json | undefined =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : undefined;

/**
 * The upstream catalog for `search_tools` / `get_tool_details`: every `tools/list` page, minus the
 * tools `keep` refuses (the caller's policy). Nothing is cached. Null when the upstream does not answer.
 */
async function fetchCatalog(env: Env, inbound: Headers, email: string | undefined, keep: (name: string) => boolean): Promise<Json[] | null> {
  const tools: Json[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const headers = upstreamHeaders(env, inbound, email);
    headers.set("content-type", "application/json");
    headers.set("accept", "application/json, text/event-stream");
    headers.set("mcp-method", "tools/list");
    headers.delete("mcp-name");
    const res = await fetch(env.UPSTREAM_URL, {
      method: "POST",
      headers,
      redirect: "manual",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: cursor ? { cursor } : {} }),
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "";
    const parsed = readToolsPage(await res.text(), ct.includes("text/event-stream") ? "sse" : "json");
    if (!parsed) return null;
    tools.push(...parsed.tools.filter((t) => keep(t.name as string)));
    if (!parsed.nextCursor) break;
    cursor = parsed.nextCursor;
  }
  return tools;
}

export const proxyHandler = {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext & { props?: Props },
  ): Promise<Response> {
    const email = ctx.props?.email;
    const isPost = request.method === "POST";
    if (request.method !== "GET" && request.method !== "POST" && request.method !== "DELETE") {
      writeAudit({
        server: env.SERVICE_NAME,
        caller: await callerId(email),
        method: null,
        tool: null,
        decision: "deny",
        reason: "method-not-allowed",
        status: 405,
        latencyMs: 0,
      });
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET, POST, DELETE" } });
    }
    // A POST body is parsed once; the canonical re-serialization (not the raw text) is forwarded, so
    // the Worker and the upstream cannot read different methods or tool names from the same bytes.
    const text = isPost ? await request.text() : "";
    const parsed = isPost ? parseRpc(text) : null;
    const rpc = parsed && "rpc" in parsed ? parsed.rpc : null;
    let canonical = parsed && "rpc" in parsed ? parsed.canonical : "";
    const headerMethod = request.headers.get("mcp-method");
    const headerName = request.headers.get("mcp-name");
    // The body is what the upstream executes, so it wins; a header that disagrees is a forgery attempt.
    const method = isPost ? (rpc?.method ?? null) : headerMethod;
    let tool = rpc?.method === "tools/call" ? rpc.name : rpc?.method ? null : isPost ? null : headerName;
    const started = Date.now();
    const caller = await callerId(email);
    const audit = (status: number, decision: "allow" | "deny", reason: string, contentType?: string | null) =>
      writeAudit({
        server: env.SERVICE_NAME,
        caller,
        method,
        tool,
        decision,
        reason,
        status,
        latencyMs: Date.now() - started,
        traceparent: rpc?.traceparent,
        ct: contentType,
      });

    // Tokens outlive allowlist changes; refuse a removed address on its next call.
    if (!isAllowedEmail(env, email)) {
      audit(403, "deny", "access-revoked");
      return new Response("Access revoked", { status: 403 });
    }

    const policy = serverPolicy(env);
    const identity = { groups: groupsOf(env, email) };
    const snapshot = policy ? SNAPSHOTS[policy.id] : undefined;

    if (parsed && "error" in parsed) {
      audit(200, "deny", "invalid-request");
      return rpcError(null, parsed.error, parsed.message, 200);
    }
    if (rpc?.batch) {
      audit(400, "deny", "batch");
      return rpcError(null, -32600, "JSON-RPC batches are not supported", 400);
    }
    if (rpc?.method && ((headerMethod && headerMethod !== rpc.method) || (rpc.method === "tools/call" && headerName && headerName !== rpc.name))) {
      audit(400, "deny", "header-body-mismatch");
      return rpcError(rpc.id, -32600, "Mcp-Method/Mcp-Name header does not match the request body", 400);
    }
    if (method && isPost && !methodAllowed(method)) {
      audit(200, "deny", "method-not-allowed");
      return rpcError(rpc?.id ?? null, -32601, "Method not found", 200);
    }
    const search = isPost && policy?.discovery === "search";
    let innerTool: string | undefined;
    if (search && policy && method === "tools/list") {
      audit(200, "allow", "discovery-list");
      return Response.json({ jsonrpc: "2.0", id: rpc?.id ?? null, result: { tools: metaToolDefinitions() } });
    }
    if (search && policy && method === "tools/call" && (tool === SEARCH_TOOL || tool === DETAILS_TOOL)) {
      const args = asObject(rpc?.params?.arguments) ?? {};
      const catalog = await fetchCatalog(env, request.headers, email, (name) => decide(identity, policy, "tools/call", name, snapshot).allow);
      if (!catalog) {
        audit(200, "deny", "discovery-upstream-error");
        return Response.json(textResult(rpc?.id ?? null, "Could not list the upstream tools", true));
      }
      const payload = tool === SEARCH_TOOL
        ? searchTools(catalog, typeof args.query === "string" ? args.query : "")
        : (catalog.find((t) => t.name === args.name) ?? `No such tool: ${String(args.name)}`);
      audit(200, "allow", tool === SEARCH_TOOL ? "discovery-search" : "discovery-details");
      return Response.json(textResult(rpc?.id ?? null, payload, typeof payload === "string"));
    }
    if (search && method === "tools/call" && tool === CALL_TOOL) {
      // Same body with the target tool in place of call_tool: policy, audit and upstream all see the real tool.
      const { arguments: wrapped, ...params } = rpc?.params ?? {};
      const inner = asObject(wrapped);
      const name = inner?.name;
      const targetArgs = inner?.arguments;
      if (
        typeof name !== "string" || name === "" || META_TOOLS.includes(name) ||
        (targetArgs !== undefined && !asObject(targetArgs))
      ) {
        audit(200, "deny", "invalid-call-tool");
        return rpcError(rpc?.id ?? null, -32602, "call_tool needs name (a tool of this server) and optional arguments (object)", 200);
      }
      const body: Json = JSON.parse(canonical); // already validated by parseRpc
      canonical = JSON.stringify({ ...body, params: { ...params, name, ...(targetArgs !== undefined ? { arguments: targetArgs } : {}) } });
      innerTool = name;
      tool = name;
    }
    let allowReason = "not-a-tool-call";
    if (method === "tools/call") {
      const verdict = policy
        ? decide(identity, policy, method, tool, snapshot)
        : { allow: false, reason: "no-policy" };
      allowReason = verdict.reason;
      if (!verdict.allow) {
        audit(200, "deny", verdict.reason);
        return rpcError(rpc?.id ?? null, DENIED, `Tool call denied by policy (${verdict.reason})`, 200);
      }
    }

    // UPSTREAM_URL already carries the full path (e.g. .../mcp); the client query string is not forwarded.
    const target = env.UPSTREAM_URL;

    const headers = upstreamHeaders(env, request.headers, email);
    if (innerTool) headers.set("mcp-name", innerTool);

    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: "manual",
    };
    // Only POST carries a body, and it is the canonical JSON the policy was decided on.
    if (isPost) init.body = canonical;

    const upstream = await fetch(target, init);

    audit(upstream.status, "allow", allowReason, upstream.headers.get("content-type"));

    const outHeaders = new Headers(upstream.headers);
    outHeaders.delete("transfer-encoding");

    // tools/list: drop the tools this caller may not call, keep every other field.
    if (method === "tools/list" && policy && upstream.ok) {
      const ct = upstream.headers.get("content-type") ?? "";
      const kind = ct.includes("text/event-stream") ? "sse" : ct.includes("json") ? "json" : null;
      if (kind) {
        const filtered = filterToolsList(await upstream.text(), kind, (name) =>
          decide(identity, policy, "tools/call", name, snapshot).allow,
        );
        outHeaders.delete("content-length");
        outHeaders.delete("content-encoding");
        return new Response(filtered, { status: upstream.status, statusText: upstream.statusText, headers: outHeaders });
      }
    }

    // Stream every other response back unchanged (supports SSE / chunked MCP responses).
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: outHeaders,
    });
  },
};
