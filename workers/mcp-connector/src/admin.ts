/**
 * GET /admin/discover: a read-only snapshot of what the upstream MCP server
 * exposes, taken with the Worker's own upstream credentials.
 *
 * Authenticated by the ADMIN_TOKEN secret (bearer, constant-time compare); without
 * the secret the route does not exist (404). It sends `server/discover` (MCP
 * 2026-07-28) and `tools/list` (every page), never `tools/call`, and returns only
 * names, annotations and a hash of each input schema: no descriptions, no schemas,
 * no credentials.
 */
import type { Env } from "./env";
import { upstreamHeaders } from "./proxy";

const MAX_PAGES = 50;

type Json = Record<string, unknown>;

interface Rpc {
  status: number;
  body: Json | null;
  sessionId: string | null;
}

/** Constant-time string compare: hash both sides so length does not leak either. */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** JSON with object keys sorted, so the same schema always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Json;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** A JSON-RPC reply arrives as JSON or as an SSE stream: take the last `data:` JSON object. */
async function readRpc(resp: Response): Promise<Json | null> {
  const text = await resp.text();
  if ((resp.headers.get("content-type") ?? "").includes("text/event-stream")) {
    const datas = text
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .filter(Boolean);
    for (const d of datas.reverse()) {
      try {
        return JSON.parse(d) as Json;
      } catch {
        // keep looking for the last well-formed event
      }
    }
    return null;
  }
  try {
    return JSON.parse(text) as Json;
  } catch {
    return null;
  }
}

let nextId = 1;

async function rpc(
  env: Env,
  method: string,
  params: Json | undefined,
  protocol: string,
  sessionId?: string | null,
): Promise<Rpc> {
  const inbound = new Headers({
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": protocol,
    "mcp-method": method,
  });
  if (sessionId) inbound.set("mcp-session-id", sessionId);
  const resp = await fetch(env.UPSTREAM_URL, {
    method: "POST",
    headers: upstreamHeaders(env, inbound),
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, ...(params ? { params } : {}) }),
    redirect: "manual",
  });
  return { status: resp.status, body: await readRpc(resp), sessionId: resp.headers.get("mcp-session-id") };
}

const ok = (r: Rpc) => r.status >= 200 && r.status < 300 && r.body !== null && !("error" in r.body);

async function listTools(env: Env, protocol: string, sessionId?: string | null): Promise<{ tools: Json[]; error?: string }> {
  const tools: Json[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const r = await rpc(env, "tools/list", cursor ? { cursor } : undefined, protocol, sessionId);
    if (!ok(r)) return { tools, error: `tools/list failed (HTTP ${r.status})` };
    const result = (r.body?.result ?? {}) as Json;
    if (Array.isArray(result.tools)) tools.push(...(result.tools as Json[]));
    cursor = typeof result.nextCursor === "string" ? result.nextCursor : undefined;
    if (!cursor) return { tools };
  }
  return { tools, error: `tools/list exceeded ${MAX_PAGES} pages` };
}

export async function discover(env: Env): Promise<Json> {
  const protocol = "2026-07-28";

  const d = await rpc(env, "server/discover", undefined, protocol);
  const discoverOk = ok(d);
  const discovered = discoverOk ? ((d.body?.result ?? {}) as Json) : undefined;

  // A stateless server answers tools/list directly; a stateful or older one (the stdio
  // gateway) needs an initialize handshake and its session id first.
  let list = await listTools(env, protocol);
  let handshake = false;
  if (list.error && list.tools.length === 0) {
    const legacy = "2025-06-18";
    const init = await rpc(
      env,
      "initialize",
      { protocolVersion: legacy, capabilities: {}, clientInfo: { name: "mcp-connector-discover", version: "1" } },
      legacy,
    );
    if (ok(init)) {
      await rpc(env, "notifications/initialized", undefined, legacy, init.sessionId);
      list = await listTools(env, legacy, init.sessionId);
      handshake = true;
    }
  }

  const tools = await Promise.all(
    list.tools.map(async (t) => ({
      name: String(t.name),
      annotations: (t.annotations as Json | undefined) ?? null,
      inputSchemaHash: await sha256Hex(canonicalJson(t.inputSchema ?? null)),
    })),
  );
  tools.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  return {
    server: env.SERVICE_NAME,
    discover: discoverOk
      ? {
          supportedVersions: discovered?.supportedVersions ?? null,
          serverInfo: discovered?.serverInfo ?? null,
        }
      : { error: `server/discover not supported (HTTP ${d.status})` },
    handshake,
    ...(list.error ? { error: list.error } : {}),
    toolCount: tools.length,
    tools,
  };
}

/** Handles /admin/*; null means the path is not an admin route. */
export async function handleAdmin(request: Request, env: Env): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (pathname !== "/admin/discover") return null;
  if (!env.ADMIN_TOKEN) return new Response("Not found", { status: 404 });
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { allow: "GET" } });

  const presented = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!(await safeEqual(presented, env.ADMIN_TOKEN))) {
    return new Response("Unauthorized", { status: 401, headers: { "www-authenticate": "Bearer" } });
  }
  return new Response(JSON.stringify(await discover(env)), {
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
