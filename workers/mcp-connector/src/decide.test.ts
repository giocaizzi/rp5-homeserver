import { describe, expect, it } from "vitest";
import { decide, globMatch, type Snapshot } from "./decide";
import type { Risk, ServerPolicy, ToolRisk } from "./registry";

const server = (over: Partial<ServerPolicy> = {}): ServerPolicy => ({
  id: "s",
  groups: { owner: "admin" },
  risk: "admin",
  tools: { allow: ["*"], deny: [], default: "allow" },
  codemode: "off",
  ...over,
});
const owner = { groups: ["owner"] };
const call = (s: ServerPolicy, tool: string | undefined, snap?: Snapshot, who = owner) =>
  decide(who, s, "tools/call", tool, snap);

const snap = (...tools: [string, { readOnlyHint?: boolean; destructiveHint?: boolean }?][]): Snapshot => ({
  tools: tools.map(([name, annotations]) => ({ name, annotations: annotations ?? null })),
});

describe("globMatch", () => {
  it.each([
    ["*", "anything", true],
    ["stack*", "stackstart", true],
    ["stack*", "restartstack", false],
    ["*delete*", "stackdeletekubernetesbyname", true],
    ["get_?", "get_a", true],
    ["get_?", "get_ab", false],
    ["a.b", "axb", false],
    ["a+b", "a+b", true],
    ["tool", "tool2", false],
  ])("%s vs %s -> %s", (glob, name, expected) => {
    expect(globMatch(glob, name)).toBe(expected);
  });
});

describe("decide: groups", () => {
  it("refuses a caller in none of the server's groups, even for non-tool methods", () => {
    expect(decide({ groups: ["friends"] }, server(), "tools/list", null)).toEqual({ allow: false, reason: "no-allowed-group" });
    expect(decide({ groups: [] }, server(), "tools/call", "t")).toEqual({ allow: false, reason: "no-allowed-group" });
  });

  it("uses the highest level among the caller's groups", () => {
    const s = server({ groups: { friends: "read", owner: "write" }, risk: "write" });
    const both = { groups: ["friends", "owner"] };
    expect(call(s, "t", snap(["t"]), both).allow).toBe(true); // write tool, owner level write
    expect(call(s, "t", snap(["t"]), { groups: ["friends"] })).toEqual({ allow: false, reason: "risk-exceeds-ceiling" });
  });

  it("group level none may connect but never call", () => {
    const s = server({ groups: { owner: "none" } });
    expect(decide(owner, s, "tools/list", null).allow).toBe(true);
    expect(call(s, "t")).toEqual({ allow: false, reason: "group-level-none" });
  });
});

describe("decide: methods", () => {
  it.each(["tools/list", "initialize", "resources/read", "server/discover", "ping"])("%s passes", (m) => {
    expect(decide(owner, server({ tools: { allow: [], deny: ["*"], default: "deny" } }), m, "x")).toEqual({
      allow: true,
      reason: "not-a-tool-call",
    });
  });

  it("refuses a tools/call without a tool name", () => {
    expect(call(server(), undefined)).toEqual({ allow: false, reason: "missing-tool-name" });
    expect(call(server(), "")).toEqual({ allow: false, reason: "missing-tool-name" });
  });
});

describe("decide: allow / deny globs", () => {
  it("deny wins over a matching allow", () => {
    const s = server({ tools: { allow: ["*"], deny: ["docker_proxy"], default: "allow" } });
    expect(call(s, "docker_proxy")).toEqual({ allow: false, reason: "tool-denied" });
    expect(call(s, "stackstart").allow).toBe(true);
  });

  it("deny wins even when allow names the exact tool", () => {
    const s = server({ tools: { allow: ["stackdelete"], deny: ["*delete*"], default: "allow" } });
    expect(call(s, "stackdelete").allow).toBe(false);
  });

  it("default deny refuses a tool matched by no allow glob", () => {
    const s = server({ tools: { allow: ["stack*"], deny: [], default: "deny" } });
    expect(call(s, "stackstart").allow).toBe(true);
    expect(call(s, "endpointdelete")).toEqual({ allow: false, reason: "tool-not-allowed" });
  });

  it("default allow admits a tool matched by no glob", () => {
    const s = server({ tools: { allow: ["read_*"], deny: ["bad"], default: "allow" } });
    expect(call(s, "anything").allow).toBe(true);
    expect(call(s, "bad").allow).toBe(false);
  });
});

describe("decide: snapshot and risk ceiling", () => {
  const s = server({ groups: { owner: "write" }, risk: "write" });
  const pinned = snap(["get", { readOnlyHint: true }], ["set", { readOnlyHint: false }], ["nuke", { destructiveHint: true }], ["bare"]);

  it("refuses a tool absent from a pinned snapshot", () => {
    expect(call(s, "ghost", pinned)).toEqual({ allow: false, reason: "not-in-snapshot" });
  });

  it("a pinned but empty snapshot refuses every tool; an unpinned one does not", () => {
    expect(call(s, "get", { tools: [] })).toEqual({ allow: false, reason: "not-in-snapshot" });
    expect(call(s, "get", undefined).allow).toBe(true);
  });

  it("classifies by annotations: readOnlyHint read, destructiveHint admin, otherwise write", () => {
    expect(call(s, "get", pinned).allow).toBe(true);
    expect(call(s, "set", pinned).allow).toBe(true);
    expect(call(s, "bare", pinned).allow).toBe(true); // no annotations: write, at the ceiling
    expect(call(s, "nuke", pinned)).toEqual({ allow: false, reason: "risk-exceeds-ceiling" });
  });

  const levels: Risk[] = ["read", "write", "admin"];
  it.each(
    levels.flatMap((group) => levels.flatMap((srv) => (["get", "set", "nuke"] as const).map((tool) => [group, srv, tool] as const))),
  )("group %s, server %s, tool %s", (group, srv, tool) => {
    const rank = { read: 1, write: 2, admin: 3 };
    const toolRisk: Record<string, ToolRisk> = { get: "read", set: "write", nuke: "admin" };
    const ceiling = Math.min(rank[group as ToolRisk], rank[srv as ToolRisk]);
    const verdict = call(server({ groups: { owner: group }, risk: srv as ToolRisk }), tool, pinned);
    expect(verdict.allow).toBe(rank[toolRisk[tool]] <= ceiling);
  });

  it("without a snapshot the tool is assumed to carry the server risk, so a lower group level binds", () => {
    const strict = server({ groups: { owner: "read" }, risk: "write" });
    expect(call(strict, "anything")).toEqual({ allow: false, reason: "risk-exceeds-ceiling" });
    expect(call(server({ groups: { owner: "read" }, risk: "read" }), "anything").allow).toBe(true);
  });

  it("glob verdicts apply before the snapshot: a denied tool stays denied though pinned", () => {
    const d = server({ tools: { allow: ["*"], deny: ["get"], default: "allow" } });
    expect(call(d, "get", pinned)).toEqual({ allow: false, reason: "tool-denied" });
  });
});
