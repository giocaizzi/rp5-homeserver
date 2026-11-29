/**
 * Progressive tool discovery (`discovery: "search"` in registry.json).
 *
 * The server publishes three stable meta-tools instead of its whole catalog, so the model
 * pays for one tool's schema at a time (MCP 2026-07-28, Client Best Practices: search ->
 * inspect -> execute). Pure helpers only: the proxy does the I/O and runs every call
 * through the same policy (decide.ts) and audit as a direct `tools/call`.
 */

export const SEARCH_TOOL = "search_tools";
export const DETAILS_TOOL = "get_tool_details";
export const CALL_TOOL = "call_tool";
export const META_TOOLS: string[] = [SEARCH_TOOL, DETAILS_TOOL, CALL_TOOL];

type Json = Record<string, unknown>;

/** Most results `search_tools` returns, however broad the query. */
export const SEARCH_LIMIT = 20;
/** Upstream `tools/list` pages followed when building the catalog. */
export const MAX_PAGES = 20;

/** The fixed `tools/list` reply: same bytes every time, so the client's prompt cache holds. */
export function metaToolDefinitions(): Json[] {
  return [
    {
      name: SEARCH_TOOL,
      description:
        "Find tools of this server by keyword. Returns names and short descriptions of the matching tools you may call (at most " +
        `${SEARCH_LIMIT}). Empty query lists the first ${SEARCH_LIMIT}. Then call get_tool_details, then call_tool.`,
      inputSchema: { type: "object", properties: { query: { type: "string", description: "Keywords, e.g. 'pod logs'" } }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    {
      name: DETAILS_TOOL,
      description: "Full definition (description and input schema) of one tool found with search_tools.",
      inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    {
      name: CALL_TOOL,
      description: "Run a tool of this server by name. Use get_tool_details first to learn its arguments.",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string" }, arguments: { type: "object", description: "Arguments of the tool" } },
        required: ["name"],
        additionalProperties: false,
      },
      // Only read servers may use discovery (registry validator), so every target is read-only.
      annotations: { readOnlyHint: true },
    },
  ];
}

/** Tools of one `tools/list` reply (JSON, or SSE with one JSON message per event); null when unreadable. */
export function readToolsPage(text: string, kind: "json" | "sse"): { tools: Json[]; nextCursor?: string } | null {
  const messages: string[] = [];
  if (kind === "json") messages.push(text);
  else {
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""));
      if (data.length) messages.push(data.join("\n"));
    }
  }
  for (const m of messages) {
    try {
      const result = (JSON.parse(m) as Json).result as Json | undefined;
      if (result && Array.isArray(result.tools)) {
        const tools = result.tools.filter((t): t is Json => typeof t === "object" && t !== null && typeof (t as Json).name === "string");
        return { tools, nextCursor: typeof result.nextCursor === "string" && result.nextCursor !== "" ? result.nextCursor : undefined };
      }
    } catch {
      /* try the next message */
    }
  }
  return null;
}

const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Name hits weigh three times a description hit; no hit, no result. Ties keep catalog order. */
export function searchTools(tools: Json[], query: string): { name: string; description: string }[] {
  const q = words(query);
  const short = (t: Json) => {
    const d = typeof t.description === "string" ? t.description : "";
    return { name: t.name as string, description: d.length > 160 ? `${d.slice(0, 157)}...` : d };
  };
  if (q.length === 0) return tools.slice(0, SEARCH_LIMIT).map(short);
  return tools
    .map((t, i) => {
      const name = words(t.name as string);
      const desc = words(typeof t.description === "string" ? t.description : "");
      let score = 0;
      for (const w of q) {
        score += 3 * name.filter((n) => n.includes(w)).length + desc.filter((d) => d.includes(w)).length;
      }
      return { t, i, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, SEARCH_LIMIT)
    .map((x) => short(x.t));
}

/** A tool result with one text block, as the SDKs produce. */
export function textResult(id: string | number | null, payload: unknown, isError = false): Json {
  return {
    jsonrpc: "2.0",
    id,
    result: { content: [{ type: "text", text: typeof payload === "string" ? payload : JSON.stringify(payload) }], ...(isError ? { isError: true } : {}) },
  };
}
