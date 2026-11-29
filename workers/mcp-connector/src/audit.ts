/**
 * Audit line: one structured JSON object per /mcp request, written with console.log
 * (console.warn for status >= 400) so Workers Observability (`observability.enabled` in
 * wrangler.jsonc) indexes every field. See README "Logs / audit" for the queries.
 *
 * Never logged: request arguments, results, bodies, tokens, the email itself. The caller
 * is the first 16 hex chars of SHA-256(lower-cased email): stable across calls, not
 * reversible by reading the log. `traceparent` is the W3C value from the request body's
 * `params._meta.traceparent`, kept only when it has the exact W3C shape.
 */

export interface AuditFields {
  server: string;
  /** Output of callerId(); null when the token carried no email. */
  caller: string | null;
  method: string | null | undefined;
  tool: string | null | undefined;
  decision: "allow" | "deny";
  reason: string;
  status: number;
  latencyMs: number;
  traceparent?: string;
  /** Upstream content-type, kept on 4xx/5xx to tell a WAF block from a bad bearer. */
  ct?: string | null;
}

const TRACEPARENT = /^[0-9a-f]{2}-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;

/** A `traceparent` value only if it is well-formed W3C trace context; anything else is dropped. */
export function validTraceparent(v: unknown): string | undefined {
  return typeof v === "string" && TRACEPARENT.test(v) ? v : undefined;
}

/** Stable pseudonymous caller id: truncated SHA-256 of the lower-cased email. */
export async function callerId(email: string | undefined): Promise<string | null> {
  if (!email) return null;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email.toLowerCase()));
  return [...new Uint8Array(d).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function auditLine(f: AuditFields, now: Date = new Date()): Record<string, unknown> {
  return {
    audit: "mcp",
    ts: now.toISOString(),
    server: f.server,
    caller: f.caller,
    method: f.method ?? null,
    tool: f.tool ?? null,
    decision: f.decision,
    reason: f.reason,
    status: f.status,
    latency_ms: Math.round(f.latencyMs),
    ...(f.traceparent ? { traceparent: f.traceparent } : {}),
    ...(f.status >= 400 && f.ct !== undefined ? { ct: f.ct } : {}),
  };
}

export function writeAudit(f: AuditFields): void {
  const line = JSON.stringify(auditLine(f));
  if (f.status >= 400) console.warn(line);
  else console.log(line);
}
