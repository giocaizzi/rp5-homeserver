import { describe, expect, it } from "vitest";
import { auditLine, callerId, validTraceparent } from "./audit";

const TP = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";

describe("audit line", () => {
  it("has the documented shape", () => {
    const line = auditLine(
      { server: "s", caller: "abcd", method: "tools/call", tool: "t", decision: "allow", reason: "ok", status: 200, latencyMs: 12.6, traceparent: TP },
      new Date("2026-01-02T03:04:05Z"),
    );
    expect(line).toEqual({
      audit: "mcp",
      ts: "2026-01-02T03:04:05.000Z",
      server: "s",
      caller: "abcd",
      method: "tools/call",
      tool: "t",
      decision: "allow",
      reason: "ok",
      status: 200,
      latency_ms: 13,
      traceparent: TP,
    });
  });

  it("omits traceparent when absent and adds ct only on errors", () => {
    const ok = auditLine({ server: "s", caller: null, method: undefined, tool: undefined, decision: "allow", reason: "r", status: 200, latencyMs: 1, ct: "x" });
    expect(ok).not.toHaveProperty("traceparent");
    expect(ok).not.toHaveProperty("ct");
    const bad = auditLine({ server: "s", caller: null, method: "m", tool: null, decision: "deny", reason: "r", status: 403, latencyMs: 1, ct: "text/plain" });
    expect(bad.ct).toBe("text/plain");
  });

  it("never carries the email", async () => {
    const id = await callerId("Owner@Example.com");
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(id).toBe(await callerId("owner@example.com"));
    expect(JSON.stringify(auditLine({ server: "s", caller: id, method: "m", tool: "t", decision: "allow", reason: "r", status: 200, latencyMs: 1 }))).not.toContain("example.com");
    expect(await callerId(undefined)).toBeNull();
  });

  it("keeps only well-formed traceparents", () => {
    expect(validTraceparent(TP)).toBe(TP);
    expect(validTraceparent("secret-argument")).toBeUndefined();
    expect(validTraceparent(42)).toBeUndefined();
  });
});
