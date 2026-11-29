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
 * it. Bodies are never read or rewritten, so input_required / inputResponses /
 * resultType / ttlMs / cacheScope reach both sides untouched, and nothing is cached
 * here (no Cache API), which keeps `cacheScope: private` results private.
 *
 * Every call writes one audit line to the Worker logs (private): server, user,
 * MCP method and tool name (Mcp-Method / Mcp-Name headers), status. Never bodies
 * or tokens.
 */
import type { Env, Props } from "./env";
import { isAllowedEmail } from "./policy";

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
    const audit = (status: number, contentType?: string | null) => {
      const line = JSON.stringify({
        audit: "mcp",
        server: env.SERVICE_NAME,
        user: email ?? null,
        method: request.headers.get("mcp-method"),
        tool: request.headers.get("mcp-name"),
        status,
        // Content-type tells an origin WAF block (403 text/plain) from a bad bearer (401) or an app error.
        ...(status >= 400 && contentType !== undefined ? { ct: contentType } : {}),
      });
      if (status >= 400) console.warn(line);
      else console.log(line);
    };

    // Tokens outlive allowlist changes; refuse a removed address on its next call.
    if (!isAllowedEmail(env, email)) {
      audit(403);
      return new Response("Access revoked", { status: 403 });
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
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
      // Required by the Workers runtime when streaming a request body.
      (init as RequestInit & { duplex: string }).duplex = "half";
    }

    const upstream = await fetch(target, init);

    audit(upstream.status, upstream.headers.get("content-type"));

    // Stream the response back unchanged (supports SSE / chunked MCP responses).
    const outHeaders = new Headers(upstream.headers);
    outHeaders.delete("transfer-encoding");
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: outHeaders,
    });
  },
};
