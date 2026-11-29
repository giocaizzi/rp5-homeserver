/**
 * registry.json schema and validator.
 *
 * Standalone and type-erasable on purpose (no imports, no enums): render-config.sh
 * runs it with plain `node` (type stripping) so `make lint` needs no `npm ci`, and
 * the Worker and the tests import the same code.
 */

export const RISKS = ["none", "read", "write", "admin"] as const;
/** Ordered low to high: a caller may call tools up to and including its level. */
export type Risk = (typeof RISKS)[number];
export type ToolRisk = Exclude<Risk, "none">;

export interface ToolRules {
  /** Globs (`*`, `?`) of tool names that may be called. */
  allow: string[];
  /** Globs of tool names that may never be called; wins over `allow`. */
  deny: string[];
  /** Verdict for a tool matched by neither list. */
  default: "allow" | "deny";
}

/** What the Worker needs at run time; render-config.sh emits it as the POLICY var. */
export interface ServerPolicy {
  id: string;
  /** group -> highest risk its members may call (`none`: connect only). */
  groups: Record<string, Risk>;
  /** Ceiling for the whole server. */
  risk: ToolRisk;
  tools: ToolRules;
  codemode: "off" | "optional";
  /** `search`: tools/list shows three meta-tools (discovery.ts) instead of the catalog. Unset = `full`. */
  discovery?: "full" | "search";
}

export interface RegistryServer extends Omit<ServerPolicy, "id"> {
  name: string;
  upstream: string;
  auth: "Bearer" | "Basic";
  mode: "shared";
  extra_headers?: boolean;
  /** `false`: kept in the registry but neither rendered nor deployed. */
  enabled?: boolean;
  /** Free text for humans (why a server is disabled, what it needs). */
  note?: string;
}

export interface Registry {
  servers: Record<string, RegistryServer>;
}

const SERVER_KEYS = [
  "name", "upstream", "auth", "mode", "groups", "tools", "risk", "codemode", "discovery", "extra_headers", "enabled", "note",
];
const TOOLS_KEYS = ["allow", "deny", "default"];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === "string" && s !== "");

/** Every problem found, each prefixed with its path (`servers.portainer.tools.default: ...`); empty when valid. */
export function validateRegistry(input: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(input) || !isObject(input.servers) || Object.keys(input.servers).length === 0) {
    return ["servers: must be an object with at least one server"];
  }
  let enabled = 0;
  for (const [id, raw] of Object.entries(input.servers)) {
    const at = `servers.${id}`;
    if (!/^[a-z0-9-]+$/.test(id)) errors.push(`${at}: id must match [a-z0-9-]+`);
    if (!isObject(raw)) {
      errors.push(`${at}: must be an object`);
      continue;
    }
    for (const k of Object.keys(raw)) if (!SERVER_KEYS.includes(k)) errors.push(`${at}.${k}: unknown field`);
    if (raw.enabled !== undefined && typeof raw.enabled !== "boolean") errors.push(`${at}.enabled: must be a boolean`);
    if (raw.enabled !== false) enabled++;
    if (typeof raw.name !== "string" || raw.name === "") errors.push(`${at}.name: must be a non-empty string`);
    if (typeof raw.upstream !== "string" || !raw.upstream.startsWith("https://")) errors.push(`${at}.upstream: must be an https:// URL`);
    if (raw.auth !== "Bearer" && raw.auth !== "Basic") errors.push(`${at}.auth: must be Bearer or Basic`);
    // Implemented identity modes (docs/wip/mcp-edge.md); others fail until built.
    if (raw.mode !== "shared") errors.push(`${at}.mode: only "shared" is implemented`);
    if (raw.extra_headers !== undefined && typeof raw.extra_headers !== "boolean") errors.push(`${at}.extra_headers: must be a boolean`);
    if (raw.note !== undefined && typeof raw.note !== "string") errors.push(`${at}.note: must be a string`);

    if (!isObject(raw.groups) || Object.keys(raw.groups).length === 0) {
      errors.push(`${at}.groups: must be an object {group: risk} with at least one group`);
    } else {
      for (const [g, level] of Object.entries(raw.groups)) {
        if (g === "" || g.includes(",")) errors.push(`${at}.groups.${g}: group names must be non-empty and contain no comma`);
        if (!RISKS.includes(level as Risk)) errors.push(`${at}.groups.${g}: must be one of ${RISKS.join("|")}`);
      }
    }
    if (raw.risk !== "read" && raw.risk !== "write" && raw.risk !== "admin") errors.push(`${at}.risk: must be one of read|write|admin`);
    if (raw.codemode !== "off" && raw.codemode !== "optional") errors.push(`${at}.codemode: must be off or optional`);
    if (raw.discovery !== undefined && raw.discovery !== "full" && raw.discovery !== "search") errors.push(`${at}.discovery: must be full or search`);
    // Meta-tools hide per-tool annotations from the client's approval UI: read-only servers only.
    if (raw.discovery === "search" && raw.risk !== "read") errors.push(`${at}.discovery: search needs risk read`);

    if (!isObject(raw.tools)) {
      errors.push(`${at}.tools: must be an object {allow, deny, default}`);
    } else {
      for (const k of Object.keys(raw.tools)) if (!TOOLS_KEYS.includes(k)) errors.push(`${at}.tools.${k}: unknown field`);
      if (!isStringArray(raw.tools.allow)) errors.push(`${at}.tools.allow: must be an array of non-empty glob strings`);
      if (!isStringArray(raw.tools.deny)) errors.push(`${at}.tools.deny: must be an array of non-empty glob strings`);
      if (raw.tools.default !== "allow" && raw.tools.default !== "deny") errors.push(`${at}.tools.default: must be allow or deny`);
      if (raw.tools.default === "deny" && isStringArray(raw.tools.allow) && raw.tools.allow.length === 0) {
        errors.push(`${at}.tools: default deny with an empty allow list denies every tool`);
      }
    }
  }
  if (enabled === 0) errors.push("servers: at least one server must be enabled");
  return errors;
}

/** The run-time policy of one registry server. Call only on a validated registry. */
export function policyOf(id: string, server: RegistryServer): ServerPolicy {
  return { id, groups: server.groups, risk: server.risk, tools: server.tools, codemode: server.codemode, ...(server.discovery ? { discovery: server.discovery } : {}) };
}
