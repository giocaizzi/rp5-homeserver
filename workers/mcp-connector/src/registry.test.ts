import { describe, expect, it } from "vitest";
import registryJson from "../registry.json";
import { decide, globMatch } from "./decide";
import { policyOf, validateRegistry, type RegistryServer } from "./registry";

const server = (over: Record<string, unknown> = {}) => ({
  name: "S",
  upstream: "https://s.${DOMAIN}/mcp",
  auth: "Bearer",
  mode: "shared",
  groups: { owner: "read" },
  risk: "read",
  tools: { allow: ["*"], deny: [], default: "allow" },
  codemode: "off",
  ...over,
});
const reg = (s: Record<string, unknown> = server(), id = "s") => ({ servers: { [id]: s } });

describe("validateRegistry", () => {
  it("accepts a complete server", () => {
    expect(validateRegistry(reg())).toEqual([]);
  });

  it.each([
    ["not an object", null, "servers: must be an object"],
    ["no servers", { servers: {} }, "servers: must be an object"],
    ["bad id", reg(server(), "Bad_Id"), "servers.Bad_Id: id must match"],
    ["http upstream", reg(server({ upstream: "http://x/mcp" })), "servers.s.upstream: must be an https:// URL"],
    ["bad auth", reg(server({ auth: "Token" })), "servers.s.auth"],
    ["unbuilt mode", reg(server({ mode: "per-user" })), 'servers.s.mode: only "shared"'],
    ["old allow list", reg(server({ allow: ["owner"] })), "servers.s.allow: unknown field"],
    ["no groups", reg(server({ groups: undefined })), "servers.s.groups"],
    ["empty groups", reg(server({ groups: {} })), "servers.s.groups"],
    ["bad group level", reg(server({ groups: { owner: "root" } })), "servers.s.groups.owner: must be one of none|read|write|admin"],
    ["comma in group", reg(server({ groups: { "a,b": "read" } })), "servers.s.groups.a,b"],
    ["server risk none", reg(server({ risk: "none" })), "servers.s.risk: must be one of read|write|admin"],
    ["missing risk", reg(server({ risk: undefined })), "servers.s.risk"],
    ["bad codemode", reg(server({ codemode: "on" })), "servers.s.codemode: must be off or optional"],
    ["bad discovery", reg(server({ discovery: "all" })), "servers.s.discovery: must be full or search"],
    ["search on a write server", reg(server({ discovery: "search", risk: "write" })), "servers.s.discovery: search needs risk read"],
    ["missing tools", reg(server({ tools: undefined })), "servers.s.tools"],
    ["bad default", reg(server({ tools: { allow: [], deny: [], default: "maybe" } })), "servers.s.tools.default: must be allow or deny"],
    ["non-string glob", reg(server({ tools: { allow: [1], deny: [], default: "allow" } })), "servers.s.tools.allow"],
    ["empty glob", reg(server({ tools: { allow: [""], deny: [], default: "allow" } })), "servers.s.tools.allow"],
    ["unknown tools field", reg(server({ tools: { allow: ["*"], deny: [], default: "allow", block: [] } })), "servers.s.tools.block: unknown field"],
    ["deny-all by construction", reg(server({ tools: { allow: [], deny: [], default: "deny" } })), "default deny with an empty allow list"],
    ["typo", reg(server({ codemod: "off" })), "servers.s.codemod: unknown field"],
    ["non-boolean enabled", reg(server({ enabled: "no" })), "servers.s.enabled: must be a boolean"],
  ])("rejects %s", (_name, input, message) => {
    expect(validateRegistry(input).join("\n")).toContain(message);
  });

  it("reports every problem, not just the first", () => {
    const errors = validateRegistry(reg(server({ auth: "x", risk: "y", codemode: "z" })));
    expect(errors).toHaveLength(3);
  });

  it("requires at least one enabled server", () => {
    expect(validateRegistry(reg(server({ enabled: false })))).toContain("servers: at least one server must be enabled");
  });
});

describe("policyOf", () => {
  it("carries exactly the run-time fields", () => {
    const s = server() as unknown as RegistryServer;
    expect(policyOf("s", s)).toEqual({ id: "s", groups: s.groups, risk: s.risk, tools: s.tools, codemode: s.codemode });
  });
});

describe("registry.json", () => {
  const servers = registryJson.servers as unknown as Record<string, RegistryServer>;

  it("is valid", () => {
    expect(validateRegistry(registryJson)).toEqual([]);
  });

  it("keeps portainer read-only and owner-only, codemode off", () => {
    const p = servers.portainer;
    expect(p.groups).toEqual({ owner: "read" });
    expect(p.risk).toBe("read");
    expect(p.codemode).toBe("off");
    expect(p.tools.default).toBe("deny");
    expect(p.tools.deny).toEqual(expect.arrayContaining(["docker_proxy", "kubernetes_proxy"]));
  });

  it("denies every portainer write-shaped, secret and proxy tool, and still allows read tools", () => {
    const policy = policyOf("portainer", servers.portainer);
    const owner = { groups: ["owner"] };
    for (const tool of [
      "docker_proxy", "kubernetes_proxy", "stackdelete", "stackcreatedockerstandalonestring", "updatekubernetesconfigmap",
      "patchkubernetesdeployment", "drainnode", "restartkubernetespod", "scalekubernetesdeployment", "rollbackkubernetesdeployment",
      "helminstall", "stackstop", "stackstart", "stackassociate", "stackmigrate", "createkubernetesscopedkubeconfig",
      "getkubernetessecret", "stackfileinspect", "settingsinspect",
    ]) {
      expect(decide(owner, policy, "tools/call", tool).allow, tool).toBe(false);
    }
    for (const tool of ["endpointlist", "getkubernetespods", "stacklist", "systemstatus"]) {
      expect(decide(owner, policy, "tools/call", tool).allow, tool).toBe(true);
    }
  });

  it("keeps camofox and garmin owner-only at admin; codemode off for camofox, optional for garmin", () => {
    for (const id of ["camofox", "garmin"]) {
      expect(servers[id].groups).toEqual({ owner: "admin" });
      expect(servers[id].risk).toBe("admin");
    }
    expect(servers.camofox.codemode).toBe("off");
    expect(servers.garmin.codemode).toBe("optional");
  });

  it("is owner-only everywhere", () => {
    for (const [id, s] of Object.entries(servers)) expect(Object.keys(s.groups), id).toEqual(["owner"]);
  });
});

describe("portainer-ops", () => {
  const ops = (registryJson.servers as unknown as Record<string, RegistryServer>)["portainer-ops"];
  const policy = policyOf("portainer-ops", ops);
  const owner = { groups: ["owner"] };
  const call = (tool: string, who = owner) => decide(who, policy, "tools/call", tool);

  it("is disabled, so render-config never deploys it", () => {
    expect(ops.enabled).toBe(false);
    expect(ops.note).toBeTruthy();
  });

  it("is owner only, risk admin, codemode off, default deny", () => {
    expect(ops.groups).toEqual({ owner: "admin" });
    expect(ops.risk).toBe("admin");
    expect(ops.codemode).toBe("off");
    expect(ops.tools.default).toBe("deny");
  });

  it.each([
    "stackstart",
    "stackstop",
    "stackgitredeploy",
    "endpointforceupdateservice",
    "restartkubernetesapplication",
    "restartkubernetespod",
    "scalekubernetesdeployment",
  ])("allows %s", (tool) => {
    expect(call(tool).allow).toBe(true);
  });

  it.each([
    "stackdelete",
    "stackdeletekubernetesbyname",
    "endpointdelete",
    "deletekubernetesdeployment",
    "deletekubernetespod",
    "stackcreatedockerstandalonestring",
    "createkubernetessecret",
    "docker_proxy",
    "kubernetes_proxy",
    "endpointdockerbrowseput",
    "drainnode",
    "helminstall",
    "helmdelete",
    "settingsupdate",
    "updatekubernetessecret",
    "endpointsettingsupdate",
    "stackupdate",
    "rollbackkubernetesdeployment",
    "someunknowntool",
  ])("denies %s", (tool) => {
    expect(call(tool).allow).toBe(false);
  });

  it("denies everyone outside the owner group", () => {
    expect(call("stackstart", { groups: ["friends"] }).allow).toBe(false);
  });

  it("has no allowed tool that its own deny globs would shadow", () => {
    for (const tool of ops.tools.allow) {
      expect(ops.tools.deny.filter((g) => globMatch(g, tool)), tool).toEqual([]);
    }
  });
});
