/**
 * Per-tool policy: may this caller run this MCP method on this server?
 *
 * Pure (no I/O, no clock) so the proxy, the `tools/list` filter and the tests all
 * ask the same question. Order for a `tools/call`:
 *
 *   1. the caller must belong to a group the server lists (`groups`), and that
 *      group's level must allow tool calls at all (not `none`);
 *   2. a `deny` glob match refuses, whatever else matches;
 *   3. an `allow` glob match accepts; otherwise `tools.default` decides;
 *   4. when a snapshot is pinned (snapshots/<id>.json): a tool absent from it is
 *      refused, and its risk (from the snapshot annotations) must not exceed the
 *      ceiling = min(caller's highest group level, the server's `risk`).
 *
 * Without a pinned snapshot (`undefined`) step 4 cannot know a tool's risk, so the
 * tool is assumed to carry the server's `risk`; the caller's level still binds.
 * A pinned but empty snapshot (`{ tools: [] }`) refuses every tool.
 */
import type { Risk, ServerPolicy, ToolRisk } from "./registry";

export interface SnapshotTool {
  name: string;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } | null;
}

export interface Snapshot {
  tools: SnapshotTool[];
}

export interface Identity {
  /** Groups the caller belongs to (policy.ts `groupsOf`). */
  groups: string[];
}

export type Decision = { allow: true; reason: string } | { allow: false; reason: string };

const LEVEL: Record<Risk, number> = { none: 0, read: 1, write: 2, admin: 3 };

/** Anchored glob: `*` any run of characters, `?` exactly one, everything else literal. */
export function globMatch(glob: string, name: string): boolean {
  const re = glob
    .split("*")
    .map((part) => part.split("?").map((lit) => lit.replace(/[.+^${}()|[\]\\]/g, "\\$&")).join("."))
    .join(".*");
  return new RegExp(`^${re}$`, "s").test(name);
}

/** readOnlyHint -> read, destructiveHint -> admin, anything else write. */
export function toolRisk(tool: SnapshotTool): ToolRisk {
  const a = tool.annotations;
  if (a?.destructiveHint === true) return "admin";
  if (a?.readOnlyHint === true) return "read";
  return "write";
}

function callerLevel(identity: Identity, server: ServerPolicy): Risk | undefined {
  let best: Risk | undefined;
  for (const g of identity.groups) {
    if (!Object.hasOwn(server.groups, g)) continue;
    const level = server.groups[g];
    if (best === undefined || LEVEL[level] > LEVEL[best]) best = level;
  }
  return best;
}

export function decide(
  identity: Identity,
  server: ServerPolicy,
  method: string | null | undefined,
  toolName: string | null | undefined,
  snapshot?: Snapshot,
): Decision {
  const level = callerLevel(identity, server);
  if (level === undefined) return { allow: false, reason: "no-allowed-group" };
  if (method !== "tools/call") return { allow: true, reason: "not-a-tool-call" };
  if (!toolName) return { allow: false, reason: "missing-tool-name" };
  if (level === "none") return { allow: false, reason: "group-level-none" };

  if (server.tools.deny.some((g) => globMatch(g, toolName))) return { allow: false, reason: "tool-denied" };
  if (!server.tools.allow.some((g) => globMatch(g, toolName)) && server.tools.default === "deny") {
    return { allow: false, reason: "tool-not-allowed" };
  }

  let risk: ToolRisk = server.risk;
  if (snapshot) {
    const tool = snapshot.tools.find((t) => t.name === toolName);
    if (!tool) return { allow: false, reason: "not-in-snapshot" };
    risk = toolRisk(tool);
  }
  const ceiling = LEVEL[level] < LEVEL[server.risk] ? LEVEL[level] : LEVEL[server.risk];
  if (LEVEL[risk] > ceiling) return { allow: false, reason: "risk-exceeds-ceiling" };
  return { allow: true, reason: "allowed" };
}
