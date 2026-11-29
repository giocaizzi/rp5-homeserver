# MCP control tower

Runbook for the MCP edge as implemented in [`workers/mcp-connector`](../workers/mcp-connector/README.md):
one Worker per MCP server, with the policy, snapshots and audit that decide what each
caller may do. The Worker README is the reference for files, secrets and deploys; this
page is the operating view: how the pieces fit, and what to do to change them. Design
background and history: [MCP edge](./wip/mcp-edge.md). Stdio-only upstreams:
[MCP stdio](./mcp-stdio.md).

## Architecture

```
claude.ai / CLI ──OAuth──► Worker mcp-connector-<id>   (one per server, same code)
                             ├─ Google login → email → group (MCP_GROUPS secret)
                             ├─ policy: group level, allow/deny globs, snapshot, risk ceiling
                             ├─ audit line per request (no arguments, no results)
                             └─ proxy: swaps Claude's token for the upstream bearer
                                  │
                   CF Access (service token) ──► nginx ──► upstream MCP server
```

- **One Worker per server** (`mcp-connector-<id>`), rendered from
  [`registry.json`](../workers/mcp-connector/registry.json). The id is permanent: it is
  in the connector URL users added in claude.ai.
- **`registry.json` is the control plane and lives in git.** Who may use a server, how
  far, and which tools: all of it is a registry entry, so **a PR is the approval** and a
  revert is the rollback. Group *membership* (emails) is the only policy input outside
  git: the `MCP_GROUPS` deploy secret.
- Deploys are release-gated: merging a feature PR stages the change; the
  `mcp-connector` release (release-please PR) runs `deploy-workers.yml`, which renders
  and deploys every enabled server.
- There is **no single tower URL** yet (see [Not done yet](#not-done-yet)).

## Registry schema and policy

Fields per server (validated by `src/registry.ts`; `render-config.sh --check`, `make lint`
and the unit tests run it): `name`, `upstream`, `auth`, `mode` (only `shared`), `groups`,
`risk`, `tools`, `codemode`, and optional `discovery` (`full`, default, or `search`; `search` needs `risk: read`), `extra_headers`, `enabled`, `note`. Unknown
fields, a missing `risk`, a `default: "deny"` with an empty `allow`, and a registry with
no enabled server are errors. Field table: [Worker README, Configuration](../workers/mcp-connector/README.md#-configuration).

```jsonc
"portainer": {
  "groups": { "owner": "read" },      // group -> highest level it may use (none|read|write|admin)
  "risk": "read",                     // the server's ceiling
  "tools": { "allow": ["*"], "deny": ["docker_proxy", "kubernetes_proxy"], "default": "deny" }
}
```

Every `tools/call` is decided in the Worker before the origin sees it
(`src/decide.ts`, wired in `src/proxy.ts`), in this order:

1. The caller must be in one of the server's `groups`, else nothing passes (checked at
   login, on refresh and on every call: removing an email and redeploying revokes it).
2. A tool matching a `tools.deny` glob is refused; deny always beats allow.
3. With `default: "deny"` a tool must match a `tools.allow` glob.
4. **Risk ceiling:** the tool's risk (`read` < `write` < `admin`) may not exceed the lower
   of the caller's group level and the server `risk`. With a snapshot the risk comes
   from annotations (`destructiveHint` → admin, `readOnlyHint` → read, else write);
   without one every tool is assumed to carry the server's `risk`.
5. With a snapshot, the tool must be in it. A tool the upstream added later is refused
   until the snapshot is regenerated.

**Request shape, enforced before any policy glob.** Only `GET`, `POST` and `DELETE` are
proxied (`405` otherwise; a body on a non-POST request is dropped). A POST body must
parse as one JSON object with a string `method`, else the call is answered HTTP 200 with
a JSON-RPC error (`-32700` parse error, `-32600` invalid request, `id: null`); NaN,
arrays-as-batches and top-level keys that collide case-insensitively with `method`,
`params`, `name`, `arguments`, `id` or `jsonrpc` (`Method`, `Name`, also inside `params`)
are refused. The Worker forwards the **re-serialized canonical JSON**, not the raw text,
so a parser disagreement (duplicate keys, odd numbers) cannot make the upstream read a
different method or tool than the one decided on. The client query string is not
forwarded. A header (`Mcp-Method`/`Mcp-Name`) that disagrees with the body is refused
with `400`.

**Method allowlist (baseline).** Relayed: `initialize`, `ping`, `notifications/*`,
`tools/list`, `tools/call`, `server/discover`. Every other method (`resources/*`,
`prompts/*`, `tasks/*`, ...) is refused with `-32601` and never reaches the origin, so
it cannot bypass tool policy. Widening it is a code change (`methodAllowed` in
`src/proxy.ts`), not a registry setting. `tools/list` replies (JSON or SSE, LF or CRLF)
are filtered by the same tool rule, so the model never sees a tool it cannot call. A
Worker with no `POLICY` fails closed on `tools/call`.

**A refused call is HTTP 200 with a JSON-RPC error, code `-32003`**, message
`Tool call denied by policy (<reason>)`; the upstream is never called. Read the audit
`decision`, not the HTTP status.

**Snapshots** ([`snapshots/README.md`](../workers/mcp-connector/snapshots/README.md)):
`snapshots/<id>.json` pins the tools (names, annotations, input-schema hash) reviewed
for a server and is bundled into the Worker through `src/snapshots.ts`. A server with
**no** snapshot is *unpinned* (only group, globs and `risk` apply); with one it is
*pinned* (unknown tools refused; `{"tools": []}` refuses every call). No snapshot is
committed yet, so every server is unpinned today; pinning one is a PR (see
[Drift workflow](#drift-workflow-and-snapshot-pinning)).

## Progressive discovery (`discovery: "search"`)

Not an MCP primitive: MCP 2026-07-28 Client Best Practices recommend it to hosts as
search -> inspect -> execute, and the connector offers it server-side for hosts that
lack a tool search of their own. With `"discovery": "search"` a server's `tools/list`
returns three fixed tools instead of its catalog (the same bytes every time, so the
client's prompt cache holds):

| Tool | Does |
|---|---|
| `search_tools({query})` | keyword search (name hits weigh 3x) over the upstream catalog, at most 20 `{name, description}`; empty query lists the first 20 |
| `get_tool_details({name})` | the full definition (description, input schema) of one tool |
| `call_tool({name, arguments})` | runs the tool |

Nothing new to authorize: the catalog is the upstream `tools/list` (all pages, never
cached) filtered by the caller's policy, so a denied tool is neither found nor
described. `call_tool` is rewritten to a plain `tools/call` of the target before the
policy runs, so group level, `deny`/`allow`, snapshot, risk ceiling and the audit line
(`tool` = the target) are those of a direct call; a meta-tool as target is refused
(`-32602`). Audit reasons: `discovery-list`, `discovery-search`, `discovery-details`.

Limits: the client no longer sees per-tool `annotations` (its approval UI), so the
registry accepts `search` only with `risk: read`; the catalog is fetched on every
search. Enabled on `portainer` (hundreds of tools, read-only). Roll back: set
`"discovery": "full"` (or remove the field) and deploy.

## MCP 2026-07-28 baseline

The Worker is stateless-safe and changes no payload:

- `Mcp-Session-Id` is forwarded (and the upstream's returned) only when present; the
  stateful stdio gateway keeps working, stateless servers never see a requirement.
  `Mcp-Method`, `Mcp-Name`, `Mcp-Protocol-Version` pass through. Only an allowlist of
  headers goes upstream (a browser header set trips the origin WAF).
- Response bodies are streamed untouched (`resultType`, `input_required`, `ttlMs`,
  `cacheScope`); `tools/list` is rewritten only to filter tools. No Cache API, so a
  `cacheScope: private` result is never shared between users. Keep it that way.
- **CIMD** (Client ID Metadata Documents) is on (`clientIdMetadataDocumentEnabled`, with
  the `global_fetch_strictly_public` compatibility flag in `wrangler.jsonc`, without
  which the library silently leaves it off). DCR stays on for the deprecation window.
  CIMD and DCR clients go through the same redirect allowlist (`src/policy.ts`).
- **RFC 9207 `iss`** is added to every authorization response by
  `@cloudflare/workers-oauth-provider` 1.4.0 (success and error redirects), and
  advertised in the metadata.

## Audit lines and how to query them

Every `/mcp` request writes one JSON line (`src/audit.ts`):

```json
{"audit":"mcp","ts":"...","server":"<id>","caller":"<16 hex>","method":"tools/call","tool":"<name>","decision":"allow","reason":"...","status":200,"latency_ms":42,"traceparent":"00-..."}
```

- `caller` is 16 hex chars of SHA-256 of the lower-cased email: stable per person, never
  the address. `decision` is `allow` or `deny`; `reason` is the policy reason
  (`not-a-tool-call`, `tool-denied`, `batch`, `header-body-mismatch`, `access-revoked`, ...).
- `traceparent` is `params._meta.traceparent` when well formed, for correlation.
- Never logged: arguments, results, bodies, tokens, the email.
- 4xx/5xx lines carry the upstream `ct`: origin WAF block = `403 text/plain`, bad
  bearer = `401`, a revoked user = `403` without `ct`.

Query it:

- **Live:** `cd workers/mcp-connector && npx wrangler tail mcp-connector-<id> --format pretty`.
- **History:** Cloudflare dashboard → Workers & Pages → `mcp-connector-<id>` →
  Observability → Events (indexed, `observability.enabled` is on). Filter on the fields
  above (`decision = deny`, `tool = <name>`, `caller = <hash>`, `latency_ms > 2000`), group
  by `reason`. Without selecting a Worker the account-wide view groups by `server`.
  Correlate a trace by searching the 32-hex trace id in `traceparent`.
- **Loki/Grafana:** not wired. There is no OTLP export destination; the logs live only in
  Workers Observability.

## Drift workflow and snapshot pinning

Upstreams change under us (a new tool, a changed schema). `scripts/mcp-discover.sh`
reads each upstream's tools with the credentials the Worker already uses and never
sends `tools/call`. Run it from your machine with `DOMAIN` and per-id
`MCP_BEARER_<ID>`, `CF_ACCESS_CLIENT_ID_<ID>`, `CF_ACCESS_CLIENT_SECRET_<ID>` (and
`MCP_EXTRA_HEADERS_<ID>`) exported (values never printed; see the script header):

| Command | Effect |
|---|---|
| `scripts/mcp-discover.sh [id ...]` | Table: `server/discover` support, versions, tool count |
| `scripts/mcp-discover.sh --write <id>` | Write `snapshots/<id>.json` (names, annotations, schema hash) |
| `scripts/mcp-discover.sh --check [id ...]` | Diff live tools against the committed snapshots; exit 1 on drift, 2 if an upstream cannot be listed |

The same data is available from the Worker: `GET /admin/discover` with
`Authorization: Bearer <ADMIN_TOKEN>` (a per-Worker secret; a `404` while unset).

**Automated check:** `.github/workflows/mcp-drift.yml` runs `--check` weekly (Monday
06:00 UTC) and on demand, on the Pi runner (Cloudflare's WAF blocks GitHub's cloud
egress). On drift it opens or updates **one** issue labelled `mcp-drift` with names-only
diffs; it never commits. A server with no snapshot is unpinned and never drifts. Add a
secrets block to the workflow when the registry gains a server.

**Approve drift or pin a server (a PR):**

1. Read the issue, decide whether the new or changed tool is acceptable.
2. `scripts/mcp-discover.sh --write <id>`; review `git diff`.
3. For a first snapshot, import the JSON in `src/snapshots.ts` and add it to `SNAPSHOTS`.
4. If the tool needs a different policy, edit the registry entry in the same PR.
5. `make check`, PR `feat(mcp-connector): ...`, merge, release. Until the release the
   deployed Worker still refuses the new tool; that is the point of pinning.

To reject drift instead, fix or pin the upstream, then close the issue.

## Portainer design

Portainer's MCP is two sidecars with different reach:

- **Public, read-only:** `management-mcp` runs with `PORTAINER_READ_ONLY=1` (registers
  GET/HEAD tools only; `docker_proxy`/`kubernetes_proxy` refuse non-GET), reached through
  the `portainer` Worker at `portainer.<domain>/mcp`. The registry entry says the same
  (`groups.owner: read`, `risk: read`, deny `docker_proxy`/`kubernetes_proxy`, default
  deny), so a bug in one layer does not open writes. Use a Portainer access token whose
  role is read-only too (`UPSTREAM_EXTRA_HEADERS`).
- **LAN-only write:** `management-mcp-rw` (not read-only, own gate token) is served only at
  `portainer.home/mcp-rw`; nginx returns `404` for any other host, and tunnel traffic
  always carries `Host: portainer.<domain>`. No Cloudflare exposure; the caller sends its
  own `X-Portainer-API-Key`. The sidecar, secret and nginx route ship with the infra
  change tracked in #392/#656 ([infra README](../infra/README.md) and
  [networking](./networking.md) once merged).

Read-only is therefore enforced twice: the Worker's deny globs (`docker_proxy`,
`kubernetes_proxy`, plus write-shaped names such as `*delete*`, `*create*`, `*update*`,
`*patch*`, `*restart*`, `*scale*`, `*stop*`, `*start*`, secret and kubeconfig tools,
`stackfileinspect`, `settingsinspect`) and `PORTAINER_READ_ONLY=1` upstream. Pinning
`snapshots/portainer.json` (so a tool the upstream adds later is refused) is the
follow-up.

**`portainer-ops` (disabled).** The registry holds a `portainer-ops` entry for a second,
owner-only connector at `admin` risk with `default: "deny"` and an allow list of exactly
`stackstart`, `stackstop`, `stackgitredeploy`, `endpointforceupdateservice`,
`restartkubernetesapplication`, `restartkubernetespod`, `scalekubernetesdeployment`.
Deletes, creates, exec, volumes, users, teams, roles, settings, drain, helm and the proxy
tools are denied by glob. `"enabled": false` makes `render-config.sh`, `deploy.sh`,
`mcp-discover.sh` and the deploy workflow skip it.

**Enable it** (only on the owner's say-so; it grants the model the power to restart and
scale the stacks):

1. Write sidecar live: `management-mcp-rw` deployed with the infra release, secret
   `portainer_mcp_rw_auth_token` synced (non-local `sync_infra.sh`, BWS key
   `infra_portainer_mcp_rw_auth_token`).
2. Upstream exposure: give the write endpoint a Cloudflare-reachable upstream behind
   Access (`cloud/`, as in [Worker README, Adding a server](../workers/mcp-connector/README.md#-adding-a-server)),
   because the LAN-only `/mcp-rw` is unreachable by a Worker. This changes the "LAN
   only" property: do it deliberately and update the registry `upstream` to match.
3. Secrets for `mcp-connector-portainer-ops`: `UPSTREAM_BEARER` (the rw gate token),
   `UPSTREAM_EXTRA_HEADERS` with a Portainer token scoped as narrowly as the allow list,
   Access service token, `KV_ID_PORTAINER_OPS`; add the callback to the Google client.
4. Discover and pin: `scripts/mcp-discover.sh --write portainer-ops`, import in
   `src/snapshots.ts`, and extend the drift workflow's secrets block.
5. Flip `"enabled": true` in a PR, merge, release.
6. In claude.ai add the connector and **enable it per chat only**. **Never set a tool to
   "always allow"**: every write call must stay a manual approval in the client.

## Add or remove a server

**Add:** follow [Worker README, Adding a server](../workers/mcp-connector/README.md#-adding-a-server)
(Access app and service token in `cloud/`, registry entry, `make lint`, `./deploy.sh`,
Google redirect URI, release, connector in claude.ai). For a stdio-only server first
[MCP stdio](./mcp-stdio.md). Then pin it: `mcp-discover.sh --write <id>` and register the
snapshot. Pick `risk` and `groups` levels deliberately; default new servers to the lowest
that works.

**Remove:** set `"enabled": false` (keeps the entry and its note) or delete the entry;
merge and release. A disabled or deleted entry is no longer rendered or deployed but the
already-deployed Worker keeps serving until deleted: delete `mcp-connector-<id>` (and its
KV namespace) from the Cloudflare dashboard or with
`npx wrangler delete --name mcp-connector-<id>`, remove its Access app and service token in
`cloud/`, the Google redirect URI, the repo secrets (`KV_ID_<ID>`, drift workflow block)
and the connector in claude.ai.

## Rollback

- **Policy, registry or snapshot:** revert the commit, `make check`, merge, then redeploy
  (`workflow_dispatch` on `deploy-workers.yml`, or the next release). The Worker keeps
  the previous policy until the deploy runs.
- **Group membership:** update the `MCP_GROUPS` secret and run `deploy-workers.yml`
  manually; revocation is immediate on the next call.
- **Emergency (a connector misbehaving now):** remove the email from `MCP_GROUPS` and
  redeploy that Worker, or delete the Worker; the upstream is untouched.

## Owner steps and live verification

After a release deploys (`deploy-workers.yml` green), probe a live Worker (do not paste
tokens into chat; run from your shell):

```bash
cd workers/mcp-connector
npx wrangler tail mcp-connector-<id> --format pretty            # leave running
# 1. Unauthenticated call is refused with the OAuth challenge
curl -si -X POST https://mcp-connector-<id>.<account>.workers.dev/mcp | head -5   # 401 + WWW-Authenticate
# 2. Metadata is advertised (iss, CIMD)
curl -s https://mcp-connector-<id>.<account>.workers.dev/.well-known/oauth-authorization-server \
  | jq '{authorization_response_iss_parameter_supported, client_id_metadata_document_supported}'
# 3. Admin route is a 404 without the token, a snapshot with it
curl -so /dev/null -w '%{http_code}\n' https://mcp-connector-<id>.<account>.workers.dev/admin/discover        # 404/401
```

In claude.ai (as the owner): connect, `tools/list` shows only allowed tools; ask for a
denied tool and confirm a JSON-RPC `-32003` and an audit line with `decision: "deny"`.
For `portainer`: the list has no POST/PUT/DELETE tool and a read tool answers. Owner
steps that need a human: Google OAuth redirect URIs, `MCP_GROUPS`, `ADMIN_TOKEN` and
`UPSTREAM_*` secrets, the per-chat enable for `portainer-ops`.

## Not done yet

- **Code mode** (`codemode: optional`, a `/code` route using Cloudflare Dynamic Workers /
  `@cloudflare/codemode`): not implemented. It needs a **paid Workers plan** (Worker
  Loader is a paid-plan beta) and the account plan is unconfirmed. The registry field is
  accepted and recorded, nothing reads it.
- **Single tower URL** (one connector for all servers, cross-server code mode): a
  follow-up, only worth doing once code mode is safe; never for `portainer` or
  `camofox`. Today every connector keeps its own `workers.dev` URL.
- **Signed identity and per-user credentials** (`mode` other than `shared`) and
  Grafana/Loki audit export: see [MCP edge](./wip/mcp-edge.md).
- Live pinning: no snapshot is committed yet, so tool-level pinning and annotation-based
  risk are not active on any server.
