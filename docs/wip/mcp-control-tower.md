# MCP control tower: plan (WIP)

Delivery plan for the MCP control tower: the `workers/mcp-connector` fleet brought to MCP
spec 2026-07-28, with a per-tool policy engine, drift detection, audit, and an optional code
mode. Epic: see the `feat(mcp-connector): MCP control tower` issue. Design background:
[MCP edge](./mcp-edge.md). When the work lands, this file is replaced by `docs/mcp-tower.md`
(item 7) and deleted.

## Facts this plan rests on (verified 2026-11-29)

| Fact | Evidence |
|---|---|
| `@cloudflare/workers-oauth-provider` 1.4.0 is the declared and latest version; it has `clientIdMetadataDocumentEnabled` and advertises `client_id_metadata_document_supported` only when the Worker runs with `global_fetch_strictly_public` | `package.json`, `npm view`, library source (`hasGlobalFetchStrictlyPublic()`) |
| RFC 9207 `iss` on the authorization response: not found in the library build inspected; unit A verifies against the 1.4.0 source and adds it in `google-handler.ts` if absent | grep of the library dist |
| The stdio gateway is stateful (`stateful: true`, `sessionTimeout`): the proxy must keep passing `Mcp-Session-Id` through while not relying on it itself | `services/mcp-stdio/servers.jsonc` |
| `portainer-mcp` 2.45.3 has no `-read-only` flag: read-only is `PORTAINER_READ_ONLY=1` (registers GET/HEAD tools only, and the `docker_proxy`/`kubernetes_proxy` tools refuse non-GET) | image `server.py`, `proxy.py` |
| CI never typechecks or tests the Worker on a PR (only `deploy-workers.yml` typechecks, at release) | `.github/workflows/ci.yml` |
| Dynamic Workers (Worker Loader, needed by `@cloudflare/codemode`) are in open beta for **paid** Workers plans; the account plan is not yet confirmed | Cloudflare changelog 2026-03-24; `@cloudflare/codemode` 0.5.6 on npm |
| Worker logs go to Workers Observability, not Loki; Loki needs an OTLP export destination | `wrangler.jsonc` `observability` |
| The `mcp-connector-langfuse` Worker is already deleted; the README note asking the owner to delete it is stale | account script list |

## PR graph

One PR per release component (release-please attributes by path; [releases](../releases.md)).

| PR | Item | Branch | Base | Title |
|---|---|---|---|---|
| A | 0 | `feat/mcp-tower-spec` | `main` | `feat(mcp-connector): adopt the MCP 2026-07-28 baseline` |
| B | 1 | `fix/portainer-mcp-read-only` | `main` (independent) | `fix(infra): serve the Portainer MCP read-only on the public host` |
| C | 2 | `feat/mcp-tower-policy` | A | `feat(mcp-connector): enforce per-tool policy from the registry` |
| D | 3 | `feat/mcp-tower-drift` | C | `feat(mcp-connector): detect tool drift and audit every call` |
| E | 4 | `feat/mcp-tower-codemode` | D | `feat(mcp-connector): serve code mode on /code behind a flag` |
| F | 5, 7 | `docs/mcp-tower` | E | `docs(repo): document the MCP control tower` |
| G | 6 | `feat/drop-fli` | `main` (independent, **draft, do not merge**) | `feat(mcp-stdio): drop fli in favour of the camofox browser` |

Split-Reasons: B is the `infra` component (release-gated separately, touches no Worker file);
G is gated on an owner check (camofox can search Google Flights) and must not ride the stack.
A, C, D, E, F are one stack (dependent layers, each reviewable alone).

## Items

### 0. Spec baseline (PR A)

- `npm ci` (local `node_modules` is stale at 0.8.0). Add vitest; add a `worker` job to
  `ci.yml` (`npm ci && npm run typecheck && npm test` when `workers/mcp-connector/**` changes),
  required by the `check` aggregate.
- CIMD: set `clientIdMetadataDocumentEnabled: true` and the `global_fetch_strictly_public`
  compatibility flag; the redirect allowlist in `/authorize` still applies to CIMD clients.
- RFC 9207: confirm `iss` on the authorization redirect and
  `authorization_response_iss_parameter_supported` in metadata; add `iss` in `callback()` /
  error redirects if the library does not, document the metadata limit if it cannot be set.
- Proxy, stateless-safe: forward `Mcp-Session-Id` only when present (stateful upstreams),
  never require it; forward `Mcp-Method`, `Mcp-Name`, `Mcp-Protocol-Version`; never rewrite
  request bodies (MRTR `inputResponses`) or responses (`resultType`, `input_required`,
  `ttlMs`, `cacheScope`); no Cache API use (documented, so `cacheScope: private` holds).
- `GET /admin/discover` (bearer `ADMIN_TOKEN`, constant-time compare): runs `server/discover`
  and `tools/list` (all pages) against the upstream with the Worker's own credentials and
  returns a normalised snapshot (names, annotations, input-schema hash). No `tools/call`.
  `scripts/mcp-discover.sh <id|all>` calls it; results recorded in `docs/mcp-tower.md` after
  the first release.
- README: drop the stale langfuse-delete note. Refresh the #261 checklist and link this plan.
- Tests: proxy header allowlist, session passthrough, body/response untouched, admin auth.

### 1. Portainer read-only (#392, PR B)

- `management-mcp`: `PORTAINER_READ_ONLY=1`. The public `/mcp` on `portainer.<domain>` then
  has no write tool, even with the full-access key the Worker injects.
- LAN write path: a second sidecar `management-mcp-rw` (no read-only flag, own gate token,
  file secret `portainer_mcp_rw_auth_token`, BWS key `infra_portainer_mcp_rw_auth_token`,
  `PORTAINER_MCP_ALLOWED_HOSTS=portainer.home`) served only at `portainer.home/mcp-rw`
  (nginx `location = /mcp-rw` returning 404 unless `$host = portainer.home`). Tunnel traffic
  always carries `Host: portainer.<domain>` (`http_host_header` in `cloud/`), so no Cloudflare
  exposure; the caller sends its own `X-Portainer-API-Key`. No `cloud/` change.
- Docs: infra README/runbook, `docs/networking.md` LAN endpoint, Worker README "full access"
  text (lands in PR C, the next `mcp-connector` PR). The new secret needs a non-local
  `sync_infra.sh` run before the `infra` release.
- Live check after deploy: `tools/list` via the connector has no POST/PUT/DELETE tool; a read
  tool answers; `/mcp-rw` 404s through the tunnel and answers on the LAN.

### 2. Policy engine (#396 part 1, PR C)

Registry per server (validated by `src/registry.ts`, run by `render-config.sh --check` via
`node`/`tsx` and by unit tests):

```jsonc
"portainer": {
  "name": "Portainer", "upstream": "...", "auth": "Bearer", "mode": "shared",
  "groups": { "owner": "read" },            // group -> highest risk it may call
  "tools": { "allow": ["*"], "deny": ["docker_proxy"], "default": "deny" },
  "risk": "read",                           // ceiling for the server (read|write|admin)
  "codemode": "off"
}
```

- `allow` (groups list) is replaced by `groups`; render emits `ALLOW_GROUPS` from its keys.
- `decide(identity, server, method, toolName, snapshot)` in `src/decide.ts`, pure: deny if the
  caller is in no allowed group; for `tools/call`: deny-glob > allow-glob > `default`; deny a
  tool absent from the pinned snapshot; deny a tool whose risk (from snapshot annotations:
  `readOnlyHint` → read, `destructiveHint` → admin, else write) exceeds both the caller's group
  level and the server `risk`. Other methods pass.
- Enforced in `proxy.ts` on every `tools/call` (method/name from `Mcp-Method`/`Mcp-Name`,
  falling back to the JSON-RPC body); a denied call returns a JSON-RPC error, not a 403.
  `tools/list` responses (JSON or SSE) are filtered with the same function, keeping every other
  field (`nextCursor`, `_meta`, `ttlMs`, `cacheScope`, `resultType`).
- Snapshots: `snapshots/<id>.json` (from item 0's discover), bundled into the Worker.
- Defaults: portainer `read`, codemode off; camofox and garmin owner-only, `admin`, codemode
  off for camofox, `optional` for garmin; others owner, `write`.
- Tests: `decide()` table (globs, default, unknown tool, risk ceilings, groups); registry
  validator errors; `tools/list` filter for JSON and SSE.

### 3. Drift and audit (PR D)

- `.github/workflows/mcp-drift.yml` (daily + manual): per server, `scripts/mcp-discover.sh`
  with `ADMIN_TOKEN` from the `cloudflare-workers` environment, diff against
  `snapshots/<id>.json`, open or update one `mcp-drift` issue with names-only diffs (no
  values, no URLs). Approving drift = `scripts/mcp-discover.sh <id> --write` + PR.
- Audit line per call: `{audit, server, user, method, tool, verdict, reason, trace, status}`
  where `trace` is the trace id from `params._meta.traceparent`. Query documented for Workers
  Observability; for Grafana/Loki once an OTLP export destination exists (open question).

### 4. Code mode (PR E)

- Gate first: deploy a throwaway Worker with a `worker_loaders` binding; if refused (free
  plan), stop item 4, document the evidence, report.
- `/code` (second `apiRoute`) only when `codemode: optional`: builds an SDK `McpServer` from the
  snapshot/upstream `tools/list`, each handler forwarding to the upstream through `decide()`,
  wrapped by `codeMcpServer()` and served by `createLegacyMcpHandler`. Garmin first, search/
  describe mode if the generated types are too large. Measuring: same task via `/mcp` and
  `/code`, compare input tokens and turns from the client transcript.

### 5. Single tower URL

Only if 0-4 are green and cross-server code mode is safe (registry `combine: true`, never
portainer or camofox). Otherwise documented as a follow-up in `docs/mcp-tower.md`, not stubbed.

### 6. fli removal (PR G, draft, do not merge)

Remove fli from `servers.jsonc`, `Dockerfile`, `servers/fli.*`, compose secret, `registry.json`,
README tables, `cloud/main.tf`/`outputs.tf` (Access app, service token), `cf-access.conf`,
`docs/access-jwt.md`, `docs/mcp-stdio.md`. The owner/CI then deletes the `mcp-connector-fli`
Worker and the Swarm secret `mcp-stdio_fli_api_key`. Closes #434. Gate: the owner confirms
camofox can search Google Flights.

### 7. Docs and release (PR F)

`docs/mcp-tower.md` (architecture, registry schema, runbooks: add server, change policy,
approve drift, code mode, rollback, discover results), linked from `docs/README.md` and the
`AGENTS.md` table; `mcp-edge.md` kept in sync; this file deleted. Then land A-F with `land`,
merge the release-please PR, verify `deploy-workers.yml`/`deploy-infra.yml` runs and probe
`/mcp`, `/code` and `/admin/discover` live.

## Units (file-disjoint, for parallel workers)

| Wave | Unit | Files | Checks |
|---|---|---|---|
| 1 | A: spec baseline | `workers/mcp-connector/{src/proxy.ts,src/index.ts,src/google-handler.ts,src/admin.ts,src/*.test.ts,package*.json,wrangler.jsonc,vitest.config.ts,README.md}`, `scripts/mcp-discover.sh`, `.github/workflows/ci.yml` | `npm run typecheck`, `npm test`, `make check` |
| 1 | B: portainer read-only | `infra/docker-compose.yml`, `infra/nginx/conf.d/infra.conf`, `docs/networking.md`, `docs/RUNBOOKS/*portainer*` | `make check`, `docker compose config` |
| 1 | G: drop fli | `services/mcp-stdio/**`, `cloud/{main,outputs}.tf`, `infra/nginx/conf.d/cf-access.conf`, `docs/access-jwt.md`, `docs/mcp-stdio.md`, Worker `registry.json` + README table rows | `make check`, `terraform validate` |
| 2 | C: policy | `src/decide.ts`, `src/registry.ts`, `src/proxy.ts`, `src/env.ts`, `src/policy.ts`, `render-config.sh`, `registry.json`, `snapshots/`, tests, README | typecheck, tests, `make check` |
| 3 | D: drift + audit | `.github/workflows/mcp-drift.yml`, `scripts/mcp-discover.sh`, `src/proxy.ts` (audit), tests | typecheck, tests, `actionlint` |
| 3 | E: code mode | `src/code.ts`, `src/index.ts`, `wrangler.jsonc`, `package*.json`, tests | typecheck, tests, `wrangler deploy --dry-run` |
| 4 | F: docs | `docs/mcp-tower.md`, `docs/README.md`, `AGENTS.md`, `docs/wip/*` | `make check` |

D and E both touch `src/index.ts`/`package.json` lightly; the integrator merges them.
