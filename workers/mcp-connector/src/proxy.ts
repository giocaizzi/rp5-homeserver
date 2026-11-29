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
 * verbatim, so input_required / inputResponses / resultType / ttlMs / cacheScope reach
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
 * or tokens. The body, traceparent included, is forwarded upstream unchanged.
 */
import { callerId, validTraceparent, writeAudit } from "./audit";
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
}

/** Method, tool name and id of a JSON-RPC request body; null when it is not JSON. */
function parseRpc(text: string): Rpc | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (Array.isArray(body)) return { id: null, batch: true };
  if (typeof body !== "object" || body === null) return null;
  const o = body as Json;
  const params = (typeof o.params === "object" && o.params !== null ? o.params : {}) as Json;
  const meta = (typeof params._meta === "object" && params._meta !== null ? params._meta : {}) as Json;
  return {
    method: typeof o.method === "string" ? o.method : undefined,
    name: typeof params.name === "string" ? params.name : undefined,
    traceparent: validTraceparent(meta.traceparent),
    id: typeof o.id === "string" || typeof o.id === "number" ? o.id : null,
  };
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
    .split(/\n\n/)
    .map((event) => {
      const lines = event.split("\n");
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

export const proxyHandler = {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext & { props?: Props },
  ): Promise<Response> {
    const email = ctx.props?.email;
    const isPost = request.method === "POST";
    // A POST body is read once, only to find the method and tool name; the same text is forwarded.
    const text = isPost ? await request.text() : "";
    const rpc = isPost ? parseRpc(text) : null;
    const headerMethod = request.headers.get("mcp-method");
    const headerName = request.headers.get("mcp-name");
    // The body is what the upstream executes, so it wins; a header that disagrees is a forgery attempt.
    const method = rpc?.method ?? headerMethod;
    const tool = rpc?.method === "tools/call" ? rpc.name : rpc?.method ? null : headerName;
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

    if (rpc?.batch) {
      audit(400, "deny", "batch");
      return rpcError(null, -32600, "JSON-RPC batches are not supported", 400);
    }
    if (rpc?.method && ((headerMethod && headerMethod !== rpc.method) || (rpc.method === "tools/call" && headerName && headerName !== rpc.name))) {
      audit(400, "deny", "header-body-mismatch");
      return rpcError(rpc.id, -32600, "Mcp-Method/Mcp-Name header does not match the request body", 400);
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

    const inUrl = new URL(request.url);
    // UPSTREAM_URL already carries the full path (e.g. .../mcp); preserve query string.
    const target = env.UPSTREAM_URL + inUrl.search;

    const headers = upstreamHeaders(env, request.headers, email);

    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: "manual",
    };
    if (isPost) {
      init.body = text;
    } else if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
      // Required by the Workers runtime when streaming a request body.
      (init as RequestInit & { duplex: string }).duplex = "half";
    }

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
