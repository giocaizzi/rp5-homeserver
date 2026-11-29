# 🔌 mcp-connector — Claude.ai MCP connectors for self-hosted servers

A single Cloudflare Worker codebase, deployed once per server in
[`registry.json`](registry.json), that makes a self-hosted MCP server connectable
from **Claude.ai (web + Desktop)** as a custom connector — with OAuth login gated
to Google identities in the groups allowed on that connector, and the origin never
exposed unauthenticated.

Live connectors:

| Service    | Connector URL (add this in Claude.ai)                          | Upstream MCP endpoint (on the Pi)                  |
|------------|----------------------------------------------------------------|---------------------------------------------------|
| Greenhouse | `https://mcp-connector-greenhouse.<account>.workers.dev/mcp`   | `https://greenhouse.<domain>/mcp`            |
| Firefly III| `https://mcp-connector-firefly.<account>.workers.dev/mcp`      | `https://firefly.<domain>/api/v1/mcp` (every tool; [Firefly MCP](../../docs/firefly.md#mcp-connector)) |
| n8n        | `https://mcp-connector-n8n.<account>.workers.dev/mcp`          | `https://n8n.<domain>/mcp-server/http`       |
| Grafana    | `https://mcp-connector-grafana.<account>.workers.dev/mcp`      | `https://grafana.<domain>/mcp` (sidecar, read-only) |
| Netdata    | `https://mcp-connector-netdata.<account>.workers.dev/mcp`  | `https://netdata-mcp.<domain>/mcp` (native)  |
| Portainer  | `https://mcp-connector-portainer.<account>.workers.dev/mcp`    | `https://portainer.<domain>/mcp` (sidecar, read-only; writes only on the LAN at `portainer.home/mcp-rw`) |
| Garmin Connect | `https://mcp-connector-garmin.<account>.workers.dev/mcp`   | `https://mcp-stdio.<domain>/garmin/mcp` ([stdio via supergateway](../../services/mcp-stdio/README.md)) |
| Surfline   | `https://mcp-connector-surfline.<account>.workers.dev/mcp`     | `https://mcp-stdio.<domain>/surfline/mcp` ([stdio via supergateway](../../services/mcp-stdio/README.md)) |
| LaMMA Toscana | `https://mcp-connector-lamma.<account>.workers.dev/mcp` | `https://mcp-stdio.<domain>/lamma/mcp` ([stdio via supergateway](../../services/mcp-stdio/README.md)) |
| Camofox Browser | `https://mcp-connector-camofox.<account>.workers.dev/mcp` | `https://mcp-stdio.<domain>/camofox/mcp` (stealth browser, owner only; [browser runbook](../../docs/RUNBOOKS/browser.md)) |

Langfuse was removed while its stack is not deployed; to restore it, re-add its registry entry (upstream `https://langfuse-mcp.<domain>/api/public/mcp`, `auth: Basic`) and its secrets. Its Worker, `mcp-connector-langfuse`, is already deleted; the rendered config has no `langfuse` env.

---

## 🚀 Quick Start

Add a connector in Claude.ai → **Settings → Connectors → Add custom connector**,
paste the connector URL above, and complete the Google login. That's it — Claude.ai
self-registers (DCR), runs OAuth, and starts an MCP session.

To deploy/operate the Workers yourself, see [Deployment](#-deployment).

---

## 📦 Architecture

The Worker is **both** the OAuth 2.1 authorization server **and** the MCP resource,
on **one origin**. That single-origin property is the whole point (see
[Why a Worker](#-why-a-worker-design-rationale)). Login is delegated to Google;
the `/mcp` route is a token-gated reverse proxy to the Pi.

```mermaid
sequenceDiagram
    participant C as Claude.ai
    participant W as Worker (workers.dev)
    participant G as Google
    participant P as Upstream MCP (Pi, via CF Tunnel)

    C->>W: POST /mcp (no token)
    W-->>C: 401 + WWW-Authenticate (resource_metadata)
    C->>W: GET /.well-known/* , POST /register (DCR)
    C->>W: GET /authorize (PKCE S256)
    W-->>C: consent page (client name, redirect host)
    C->>W: POST /authorize (Allow)
    W->>G: redirect to Google login
    G->>W: GET /callback (code)
    W->>W: verify email ∈ allowed groups
    W-->>C: redirect with auth code
    C->>W: POST /token  → access token
    C->>W: POST /mcp (Bearer worker-token)
    W->>P: proxy + inject CF-Access headers + UPSTREAM_BEARER
    P-->>W: MCP response (JSON / SSE)
    W-->>C: streamed back
```

**Files**

| File                | Role                                                                       |
|---------------------|----------------------------------------------------------------------------|
| `src/index.ts`      | Wires `OAuthProvider` (apiRoute `/mcp`, Google default handler).            |
| `src/google-handler.ts` | `/authorize` → consent page → Google; `/callback` → email allowlist → complete auth. |
| `src/policy.ts`     | Group allowlist and redirect-URI allowlist (Claude, VS Code, loopback).     |
| `src/proxy.ts`      | Token-gated `/mcp` reverse proxy; enforces the tool policy, filters `tools/list`; injects upstream auth; streams other responses untouched (stateless-safe); audit log. |
| `src/env.ts`        | Typed bindings (vars + secrets + KV + OAuthProvider).                       |
| `src/audit.ts`      | The per-request audit line (shape, hashed caller, traceparent); no arguments or results. |
| `src/admin.ts`      | `GET /admin/discover`: read-only upstream snapshot (`server/discover`, `tools/list`). |
| `src/decide.ts`     | Tool policy: group level, allow/deny globs, snapshot, risk ceiling.         |
| `src/registry.ts`   | Registry schema and validator (also run by `render-config.sh --check`).     |
| `src/snapshots.ts`  | Tool snapshots bundled into the Worker (empty until a snapshot is committed). |
| `registry.json`     | One entry per server: display name, upstream, auth scheme, mode, groups, tool policy, risk. |
| `wrangler.jsonc`    | Shared Worker settings (no envs).                                           |
| `render-config.sh`  | Validates the registry, then generates one `env.<id>` per enabled server into `wrangler.deploy.jsonc`, filling private values and the policy; `--check` only validates. |
| `deploy.sh`         | Idempotent deploy + secret-setting helper (pulls CF Access creds from TF).  |

---

## 🔐 Security model

Three independent gates protect the Pi origin; all must pass:

1. **Identity (who):** OAuth login via Google, restricted to members of the
   groups the connector allows (the keys of `groups` in `registry.json`; membership in
   `MCP_GROUPS`, see [Configuration](#-configuration)). The check runs at login,
   on every token refresh and on every `/mcp` call, so removing an address and
   redeploying revokes it immediately.
   - **Consent per client:** every authorization shows a consent page (client
     name, where the token goes, a warning for loopback) before the Google login;
     the library's helpers bind it to the browser and forbid framing.
   - **Redirect allowlist:** DCR and `/authorize` accept only
     `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`,
     `https://vscode.dev/redirect`, `https://antigravity.google/oauth-callback` and loopback (`localhost`, `127.0.0.1`, `[::1]`)
     callbacks (`src/policy.ts`). Without it, a phishing link to `/authorize` with
     an attacker-registered client could mint a token for the attacker. Add a
     client's callback there before connecting it.
2. **Cloudflare Access (edge):** the upstream hostname sits behind a path-scoped
   Access app. The Worker carries `CF-Access-Client-Id/Secret` for a `bypass`
   policy; no one else traverses Access to the origin.
3. **App bearer (origin):** the MCP server itself validates `Authorization:
   Bearer <UPSTREAM_BEARER>` (Firefly Passport PAT / n8n MCP token / greenhouse
   token). Fail-closed.

Secrets never touch Claude.ai or the browser — the Worker swaps Claude's OAuth
token for the upstream credentials server-side. The CF Access service-token
credentials and the `<svc>_mcp_policy` bypass apps are defined in `cloud/` (Terraform).

---

## 🔑 Secrets

Per-service, write-only (never in `wrangler.jsonc`). Pipe the value on stdin, never
as an argument; run from `workers/mcp-connector`. Each Worker is the script
`mcp-connector-<id>`; pick the form by whether a rendered config is at hand:

```bash
# Rendered config present (after ./render-config.sh <id>, as deploy.sh does):
<print the value> | npx wrangler secret put <NAME> -c wrangler.deploy.jsonc --env <id>

# No rendered config (DOMAIN / KV ids not exported): target the deployed script by name.
<print the value> | npx wrangler secret put <NAME> --name mcp-connector-<id>
```

The plain `wrangler.jsonc` defines no envs, so `--env <id>` needs the rendered config.

| Secret                  | Value                                                                  |
|-------------------------|------------------------------------------------------------------------|
| `GOOGLE_CLIENT_ID`      | Google OAuth "Web application" client id (shared across all envs).    |
| `GOOGLE_CLIENT_SECRET`  | …its secret (shared).                                                  |
| `UPSTREAM_BEARER`       | App-level bearer the upstream validates (per service — see below).      |
| `CF_ACCESS_CLIENT_ID`   | `terraform -chdir=cloud output -raw claude_<svc>_mcp_client_id`.        |
| `CF_ACCESS_CLIENT_SECRET` | `terraform -chdir=cloud output -raw claude_<svc>_mcp_client_secret`. |
| `ADMIN_TOKEN` (optional) | Bearer for `GET /admin/discover`; unset means the route is a 404. Per service, any random value. |

`UPSTREAM_BEARER` per service:
- **firefly** — a Firefly III Personal Access Token carrying the `mcp:use` scope (Profile → OAuth → Personal Access Tokens; new PATs get it automatically, a PAT created before 2026-11-29 has none and gets `401`). One connector serves every tool; remove any old `?toolset=admin` connector ([Firefly MCP](../../docs/firefly.md#mcp-connector)).
- **n8n** — the bearer of the n8n MCP Server Trigger node.
- **greenhouse** — the greenhouse `MCP_TOKEN`.
- **grafana** — the sidecar's caller token (`observability_grafana_mcp_server_token`, `MCP_GRAFANA_SERVER_TOKEN`), **not** the Grafana service-account token (that one stays inside the sidecar); the sidecar is also started `--disable-write`.
- **netdata** — the agent's MCP key: `docker exec $(docker ps -qf name=infra_monitoring) cat /var/lib/netdata/mcp_dev_preview_api_key`.
- **portainer** — the `infra_portainer_mcp_auth_token` gate token (the sidecar's `PORTAINER_MCP_AUTH_TOKEN`). Also set `UPSTREAM_EXTRA_HEADERS` (secret, JSON) to `{"X-Portainer-API-Key":"ptr_…"}` — a dedicated Portainer access token (My Account → Access tokens). The sidecar is read-only (`PORTAINER_READ_ONLY=1`), so the key's write permissions are unreachable through the Worker. Pinning `snapshots/portainer.json` is the follow-up; the Worker policy also denies write-shaped, secret and kubeconfig tools ([control tower](../../docs/mcp-tower.md)).

**Google OAuth client** — one "Web application" client, with every callback
URL registered as Authorized redirect URIs (one per env, `https://mcp-connector-<env>.<account>.workers.dev/callback`):
```
https://mcp-connector-greenhouse.<account>.workers.dev/callback
https://mcp-connector-firefly.<account>.workers.dev/callback
https://mcp-connector-n8n.<account>.workers.dev/callback
https://mcp-connector-grafana.<account>.workers.dev/callback
https://mcp-connector-netdata.<account>.workers.dev/callback
https://mcp-connector-portainer.<account>.workers.dev/callback
```

---

## ⚙️ Configuration

`registry.json` describes every server, keyed by id (the Worker is
`mcp-connector-<id>`, so an id never changes once a connector is in use):

| Field | Meaning |
|---|---|
| `name` | Display/log label (`SERVICE_NAME`). |
| `upstream` | The **full** upstream MCP endpoint, path included, with `${DOMAIN}` for the zone. |
| `auth` | Scheme for `UPSTREAM_BEARER`: `Bearer` or `Basic`. |
| `mode` | Identity propagation ([design](../../docs/wip/mcp-edge.md)); only `shared` is implemented. |
| `groups` | `{group: level}`: who may use this connector and how far (`none` connect only, `read`, `write`, `admin`). |
| `risk` | The server's ceiling: `read`, `write` or `admin`. |
| `tools` | `{allow: [glob], deny: [glob], default: "allow"\|"deny"}`; `*` and `?` globs on tool names. Default deny needs a non-empty `allow`. |
| `codemode` | `off` or `optional`: whether a code-mode wrapper may be put in front (not implemented yet; recorded for the registry). |
| `discovery` | Optional, `full` (default) or `search` (needs `risk: read`): `tools/list` shows `search_tools`, `get_tool_details`, `call_tool` instead of the catalog; same policy and audit. See [MCP tower](../../docs/mcp-tower.md#progressive-discovery-discovery-search). |
| `extra_headers` | Optional `true`: `deploy.sh` also prompts for `UPSTREAM_EXTRA_HEADERS`. |
| `enabled` | Optional; `false` keeps the entry in the registry but never renders or deploys it. |
| `note` | Optional free text (why it is disabled, caveats). |

The schema is enforced by `src/registry.ts` (`render-config.sh --check` and the unit
tests run it): unknown fields, a missing `risk`, a deny-all default-deny and a registry
with no enabled server are errors.

Group **membership** is private and never in the repo. It comes from the
`MCP_GROUPS` secret, a JSON object `{"owner": ["<email>"], "friends": ["<email>"]}`;
while it is unset, every address in `ALLOWED_EMAILS` (comma-separated) is in group
`owner` and no other group exists.

`render-config.sh` turns each **enabled** registry entry into an `env.<id>` with vars
`SERVICE_NAME`, `UPSTREAM_URL`, `UPSTREAM_AUTH_SCHEME`, `ALLOW_GROUPS` (the keys of
`groups`), `POLICY` (the run-time policy JSON: id, groups, risk, tools, codemode),
`ALLOWED_EMAILS` and `MCP_GROUPS`, and a dedicated **KV namespace** (`OAUTH_KV`,
id from `KV_ID_<ID>`) that stores OAuth grants/tokens. It writes the gitignored
`wrangler.deploy.jsonc` and fails on an invalid registry or a missing value; every
deploy uses `-c wrangler.deploy.jsonc`. CI reads the values from **secrets** on
the `cloudflare-workers` environment (`DOMAIN`, `ALLOWED_EMAILS`, `MCP_GROUPS`,
`KV_ID_<ID>`), so they are masked in the logs, including step env headers. Never
pass private values as GitHub variables: variable values are printed in clear.

`deploy.sh` creates a missing KV namespace and stores its id as that secret.

---

## 🚢 Deployment

**Routine deploys are automatic:** publishing an `mcp-connector` release
(`mcp-connector-v*`, via the release-please PR) runs `deploy-workers.yml`, which
typechecks, renders the config (values masked in the logs) and runs
`wrangler deploy --env` for every server in `registry.json` (secrets persist). It needs the
`cloudflare-workers` GitHub environment with `CLOUDFLARE_API_TOKEN` (Workers
Scripts:Edit), `CLOUDFLARE_ACCOUNT_ID` and the secrets above. Use the manual flow below for
bootstrap (KV, secrets) or a one-off deploy.

```bash
cd workers/mcp-connector
npm install
npx wrangler login

# export DOMAIN, ALLOWED_EMAILS, KV_ID_<ID> (ids: `npx wrangler kv namespace list`)
# and optionally MCP_GROUPS first

# guided: creates KV (if needed), deploys each env, sets secrets
./deploy.sh

# or per server: render, then deploy the rendered config
./render-config.sh <id>
npx wrangler deploy -c wrangler.deploy.jsonc --env <id>
npm run typecheck && npm test
```

**Logs / audit:** `npx wrangler tail mcp-connector-<id> --format pretty`, or the
Worker's logs in the Cloudflare dashboard (private). Every `/mcp` request writes one
JSON line (`src/audit.ts`):

```json
{"audit":"mcp","ts":"2026-01-02T03:04:05.000Z","server":"<id>","caller":"<16 hex>","method":"tools/call","tool":"<name>","decision":"allow","reason":"...","status":200,"latency_ms":42,"traceparent":"00-..."}
```

- `caller` is the first 16 hex chars of SHA-256 of the lower-cased email: stable per
  person, never the address. `method`/`tool` come from the request body (the headers
  for a non-POST), null when absent. `decision` is `allow` or `deny`; `reason` is the
  policy reason (`not-a-tool-call` for every non-`tools/call` request, `access-revoked`,
  `batch`, `header-body-mismatch`, `tool-denied`, ...). A denied call is a JSON-RPC
  error with HTTP 200, so read `decision`, not `status`.
- `traceparent` is the request body's `params._meta.traceparent` when it is a
  well-formed W3C value (anything else is dropped from the log); the body is forwarded
  upstream unchanged, so the upstream sees it too.
- 4xx/5xx lines are `warn` and carry the upstream `ct` (content-type): an origin WAF
  block is `403 text/plain`, a bad bearer `401`, an app error another status, a revoked
  user `403` without `ct`.
- Never logged: arguments, results, bodies, tokens, the email. No OTLP export is
  configured (the destination is undecided).

**Querying (Workers Observability).** `observability.enabled` is on in `wrangler.jsonc`,
so these lines are indexed with no extra setup. Dashboard: Workers & Pages →
`mcp-connector-<id>` → Observability → Events, then filter on `$workers.event`/the
fields above (e.g. `decision = deny`, `tool = <name>`, `caller = <hash>`,
`latency_ms > 2000`) or group by `reason`; the Query Builder charts counts and
percentiles of `latency_ms` per `server`. Cross-server: query the account's
Observability without selecting a Worker and group by `server`. To correlate with a
trace, search `traceparent` for the 32-hex trace id.

### ➕ Adding a server

Runbook; the Worker id is permanent once the connector is added in Claude.ai.

1. Expose the upstream behind Cloudflare Access with a `claude_<id>_mcp` service
   token and bypass policy in `cloud/` (Terraform outputs
   `claude_<id>_mcp_client_id` / `_secret`), as for the existing services.
2. Add one entry to `registry.json` and check it: `make lint` (runs
   `render-config.sh --check`).
3. Bootstrap from a machine with `wrangler login`, `terraform` access to `cloud/`
   and `gh`: export the variables above and run `./deploy.sh`. It creates the
   missing KV namespace (stored as secret `KV_ID_<ID>` on `cloudflare-workers`),
   deploys and prompts for the secrets (Enter skips the ones already set).
4. Add `https://mcp-connector-<id>.<account>.workers.dev/callback` to the Google
   OAuth client's redirect URIs.
5. Merge; the next `mcp-connector` release deploys it with the others. Add the
   connector URL in Claude.ai and the table at the top of this README.

To let a group in, add it to the server's `groups` with a level; to change who is in a
group, update the `MCP_GROUPS` secret and redeploy (`workflow_dispatch` on
`deploy-workers.yml`).

### 🛡️ Tool policy

Every `tools/call` is decided in the Worker before it reaches the origin
(`src/decide.ts`, wired in `src/proxy.ts`):

1. The caller must belong to one of the server's `groups`; otherwise nothing passes.
2. A tool matching a `tools.deny` glob is refused (deny always beats allow).
3. With `tools.default: "deny"` a tool must match a `tools.allow` glob.
4. **Risk ceiling:** a tool's risk (`read` < `write` < `admin`) may not exceed the
   lower of the caller's group level and the server's `risk`. With a snapshot the
   risk comes from the tool's annotations (`destructiveHint` → admin, `readOnlyHint`
   → read, otherwise write); without one every tool is assumed to carry the server's `risk`.
5. With a snapshot the tool must be in it; a tool the upstream added later is refused
   until the snapshot is regenerated (see [`snapshots/README.md`](snapshots/README.md)).

A refused call returns HTTP 200 with a JSON-RPC error (code `-32003`,
`Tool call denied by policy (<reason>)`) and the upstream is never called. Before any
policy glob runs, the request shape is enforced: only `GET`, `POST` and `DELETE` are
proxied (`405` otherwise, bodies dropped on non-POST); a POST body must be one JSON
object with a string `method` (else `-32700`/`-32600`, HTTP 200, `id: null`), with no
key that collides case-insensitively with `method`, `params`, `name`, `arguments`, `id`
or `jsonrpc` (`Method`, `Name`, also inside `params`). The Worker forwards the
re-serialized canonical JSON, never the raw text, and not the client query string, so
the upstream cannot parse a different method or tool than the one decided on. A header
that disagrees with the body is rejected (`400`); JSON-RPC batches are rejected. Method
allowlist (baseline; widening it is a code change in `src/proxy.ts`): `initialize`,
`ping`, `notifications/*`, `tools/list`, `tools/call`, `server/discover`; every other
method (`resources/*`, `prompts/*`, `tasks/*`) is refused with `-32601`. `tools/list`
replies (JSON or SSE, LF or CRLF) are filtered by the same rule so the model never sees
a tool it cannot call. A Worker without `POLICY` fails closed on `tools/call`.
The audit line gains `denied: "<reason>"`.

**Change a policy:** edit the server's entry in `registry.json`, `make lint`, merge and
release (the deploy renders `POLICY` into each Worker). **Roll back:** revert the commit
and redeploy (`workflow_dispatch` on `deploy-workers.yml`).

**Ops connector (`portainer-ops`, disabled).** The write-capable Portainer tools are
meant for a separate connector that only the owner group can reach, at `admin`, with
`default: "deny"` and an allow list of exactly: `stackstart`, `stackstop`,
`stackgitredeploy`, `endpointforceupdateservice`, `restartkubernetesapplication`,
`restartkubernetespod`, `scalekubernetesdeployment`; deletes, creates, exec, volumes,
users, teams, roles, settings, drain, helm and the `docker_proxy`/`kubernetes_proxy`
escape hatches are denied. Its entry has `"enabled": false`: the write sidecar is
LAN-only today, so no Worker can reach it, and `render-config.sh`, `deploy.sh` and the
deploy workflow skip it. Flip `enabled` (and expose the upstream) only on the owner's say-so.

---

## 💡 Why a Worker (design rationale)

The earlier attempt used Cloudflare Access **"MCP Server Portals."** They deployed
and were OAuth-compliant, but Claude.ai web/Desktop **could not complete a session**
because the portal's authorization server lived on a *separate* host
(`*.cloudflareaccess.com`) from the MCP resource. Claude.ai's connector expects the
authorization server and the resource on the **same origin** (and trips Anthropic
bug #291 otherwise). The Worker collapses both onto one `workers.dev` origin, which
is exactly what Claude.ai handles — proven working for all three connectors.

### ⚠️ Gotcha: don't forward the browser's headers to the origin

Claude.ai's `/mcp` requests carry a large browser/SDK header set (`User-Agent`,
`sec-*`, `x-stainless-*`, tracing…). Forwarding that wholesale to a
Cloudflare-proxied origin trips a **WAF managed rule** → `403 "Your request was
blocked."`, which Claude.ai surfaces as *"Authorization with the MCP server failed."*
`proxy.ts` therefore forwards only an **allowlist** of MCP-required headers
(`content-type`, `accept`, `mcp-session-id`, `mcp-protocol-version`, `mcp-method`,
`mcp-name`, `last-event-id`) plus the injected auth and a stable `User-Agent`.

### MCP 2026-07-28 baseline

The Worker speaks the 2026-07-28 revision, where servers are stateless and tools may
answer with a multi-round-trip `input_required` result:

- **No session dependency.** `proxy.ts` never requires `Mcp-Session-Id`; it forwards
  it, and returns the upstream's, only when present (the stdio gateway is stateful).
  `Mcp-Method`, `Mcp-Name` and `Mcp-Protocol-Version` are forwarded unchanged.
- **Bodies untouched.** Neither request nor response bodies are read or rewritten, so
  `inputResponses`, `resultType`, `input_required`, `ttlMs` and `cacheScope` pass through.
- **No caching.** The Worker never uses the Cache API, so a `cacheScope: private`
  result is never shared between users. Keep it that way.
- **Client ID Metadata Documents (CIMD).** `clientIdMetadataDocumentEnabled` is on and
  `wrangler.jsonc` sets the `global_fetch_strictly_public` compatibility flag the
  library needs to fetch the client's metadata URL (without the flag the library
  silently leaves CIMD off and says so in the Worker log). Dynamic Client Registration
  stays enabled for the deprecation window. A CIMD client's redirect URI goes through
  the same allowlist as a DCR client, at `/authorize`.
- **RFC 9207 `iss`.** `@cloudflare/workers-oauth-provider` 1.4.0 adds `iss` to every
  authorization response it builds (success and error redirects) and advertises
  `authorization_response_iss_parameter_supported: true` in the metadata; the
  `/callback` error redirect in `google-handler.ts` uses the library helper, so it
  carries `iss` too. No code of ours adds it.

### Discovery probe and admin route

- `GET /admin/discover` (bearer `ADMIN_TOKEN`, a per-Worker secret; the route is a
  `404` while the secret is unset) sends `server/discover` and every page of
  `tools/list` to the upstream with the Worker's own credentials and returns a
  snapshot: tool names, annotations and a hash of each input schema. It never calls a
  tool. If the upstream needs an `initialize` handshake first (stateful stdio
  gateway), it performs one.
- `scripts/mcp-discover.sh [id ...]` probes the upstreams directly from your machine
  with credentials from the environment (never printed) and prints a table of
  `server/discover` support, supported versions and tool count. It is read-only but
  calls live upstreams: run it deliberately. See the script header for the variables.
  Servers with `enabled: false` are skipped.
- `scripts/mcp-discover.sh --write [id ...]` writes `snapshots/<id>.json`; `--check`
  exits 1 when the live tools differ from the committed snapshot. The weekly
  `.github/workflows/mcp-drift.yml` runs `--check` and opens or updates one
  `mcp-drift` issue on drift; it never commits. See [`snapshots/README.md`](snapshots/README.md).

### Tests

```bash
cd workers/mcp-connector
npm ci && npm run typecheck && npm test   # vitest, plain Node; also the `worker` job in ci.yml
```

### Tool-name limit

Claude.ai rejects tool names longer than **64 characters**. An upstream whose MCP
tool names exceed that will connect but fail to load tools. (greenhouse hit this —
tracked in `giocaizzi/greenhouse#62`; the connector itself is fine.)
