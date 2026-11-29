# Runbook: add a stdio MCP server

Stdio-only MCP servers run in [`services/mcp-stdio`](../services/mcp-stdio/README.md):
supergateway serves each at `https://mcp-stdio.<domain>/<id>/mcp`, one server process
per session, behind its own API key. claude.ai and remote CLIs reach it through the
[mcp-connector](../workers/mcp-connector/README.md) Worker. Design:
[MCP edge](./wip/mcp-edge.md) (Phase 3); policy, snapshots and drift: [MCP control tower](./mcp-tower.md). `<id>` is lowercase `[a-z0-9-]+` and is the same
everywhere below (path, secret, Access token, registry key).

One PR per component, in this order (each lands on its own; nothing is live until the
last deploy step).

## 1. Stack (`services/mcp-stdio`, `feat(mcp-stdio):`)

1. Lock the server's Python dependencies (aarch64, Python 3.12):

   ```sh
   cd services/mcp-stdio
   printf '<package>==<version>\n' > servers/<id>.in
   uv pip compile servers/<id>.in --python-version 3.12 \
     --python-platform aarch64-unknown-linux-gnu --generate-hashes --no-header -o servers/<id>.txt
   ```

   A Node server instead goes into `gateway/package.json` (re-lock with
   `npm install --package-lock-only --ignore-scripts`) and runs from `/opt/gateway/node_modules/.bin`.
2. `Dockerfile`: add a venv next to garmin's:
   `uv venv /opt/mcp/<id> --python 3.12 && uv pip install --python /opt/mcp/<id> --require-hashes -r /opt/mcp/requirements/<id>.txt`.
3. `servers.jsonc`: add `"<id>": { "command": "/opt/mcp/<id>/bin/<entrypoint>", "apiKeyFile": "/run/secrets/<id>_api_key" }`.
   Optional: `"tools": [...]` to expose only some tools, `"env": {...}`.
4. `docker-compose.yml`: secret `<id>_api_key` (external name `mcp-stdio_<id>_api_key`,
   `uid: "1000"`, `mode: 0400`); bump the image tag to today's date; raise the memory limit
   if the server is heavy (each open session is one process).
5. Check locally: `make check`, then build and run it (Docker Desktop on Apple silicon builds
   arm64 natively):

   ```sh
   docker buildx build --platform linux/arm64 --load -t rp5-mcp-stdio:test services/mcp-stdio
   docker run --rm -p 18000:8000 \
     -v "$PWD/garmin.key:/run/secrets/garmin_api_key:ro" \
     -v "$PWD/<id>.key:/run/secrets/<id>_api_key:ro" rp5-mcp-stdio:test
   ```

   Every server's key file must be mounted (any non-empty test value), or the gateway
   refuses to start. Expect `401` without
   `Authorization: Bearer <key>` on `/<id>/mcp`, and `initialize` + `tools/list` with it.

## 2. Access (`cloud/`, `feat(cloud):`)

Copy the `garmin` block at the end of `cloud/main.tf`: service token `claude-<id>-mcp`, bypass
policy, path-scoped app on `mcp-stdio.${var.zone_name}/<id>/mcp`, and the two sensitive
outputs `claude_<id>_mcp_client_id` / `_secret` in `outputs.tf`. The host, DNS and nginx
route already exist. `cloud/` applies on merge: the plan comment must show only additions.
Then give the new path its own entry in `$cf_access_app` and `$cf_access_app_mode` in
`infra/nginx/conf.d/cf-access.conf` (`fix(infra):`, mode `log` first) and its `aud` in a new
`cf_access_v<N+1>` secret, as in the [Access JWT runbook](./access-jwt.md); without it the
check rejects the connector once the host is enforced.

## 3. Connector (`workers/mcp-connector`, `feat(mcp-connector):`)

Registry entry: `"<id>": { "name": "...", "upstream": "https://mcp-stdio.${DOMAIN}/<id>/mcp", "auth": "Bearer", "mode": "shared", "groups": { "owner": "write" }, "risk": "write", "tools": { "allow": ["*"], "deny": [], "default": "allow" }, "codemode": "off" }`,
then the [connector runbook](../workers/mcp-connector/README.md#-adding-a-server).

## 4. Secrets and deploy (operator)

```sh
# Gateway key (Secrets Manager project rp5-homeserver), then to the Pi
bws secret create mcp-stdio_<id>_api_key "$(openssl rand -hex 32)" <project-id>
PI_SSH_USER=pi ./scripts/create_secrets.sh mcp-stdio

# Image (date tag = the one in docker-compose.yml)
docker buildx build --platform linux/arm64 -t ghcr.io/giocaizzi/rp5-mcp-stdio:<tag> --push services/mcp-stdio
```

Then merge the `mcp-stdio` release (Portainer redeploys the stack), bootstrap the Worker
with `workers/mcp-connector/deploy.sh` (its `UPSTREAM_BEARER` prompt takes the same key:
`bws secret get <secret-id> | jq -r .value`), and add the connector URL in claude.ai.

Local CLIs: add the connector URL to `.chezmoidata/mcp.toml` in the dotfiles.

## Garmin

Garmin Connect ([Taxuspt/garmin_mcp](https://github.com/Taxuspt/garmin_mcp), all 155
tools, each annotated read-only / additive / destructive) is personal data and needs one
interactive login, so it differs from the other servers:

- **Owner only.** `allow: ["owner"]` in the registry, never a shared group; its own Access
  app and service token as above.
- **Not on PyPI.** Dependencies are hash-locked in `servers/garmin.in`; the package is a
  checksum-pinned commit tarball in the `Dockerfile` (bump: [stack README](../services/mcp-stdio/README.md#-architecture)).
- **Interactive login.** OAuth tokens live in the `garmin_data` volume
  (`/home/node/.garminconnect`, `GARMINTOKENS`), backed up by Backrest. Until it holds
  tokens, `tools/list` works but every tool call fails. After the first deploy, and
  whenever calls fail with an auth error in `docker service logs mcp-stdio_gateway`
  (tokens last about six months), log in once inside the running task:

  ```sh
  ssh -t pi@pi.local 'docker exec -it $(docker ps -q -f name=mcp-stdio_gateway) \
    /opt/mcp/garmin/bin/garmin-mcp-auth'
  ssh -t pi@pi.local 'docker exec -it $(docker ps -q -f name=mcp-stdio_gateway) \
    /opt/mcp/garmin/bin/garmin-mcp-auth --verify'
  ```

  It prompts for email, password and the MFA code. New sessions pick up the tokens; no
  restart needed.
- **No credentials in env or secrets.** Email and password are typed at the login prompt
  only; the volume holds tokens, not the password.

## Camofox

The `camofox` server ([`@askjo/camofox-browser-mcp`](https://www.npmjs.com/package/@askjo/camofox-browser-mcp),
Node, in `gateway/package.json`) is a thin client: the browser itself runs in its own stack,
[`services/browser`](../services/browser/README.md), reached over the internal
`rp5_browser_api` network. Differences from the other servers:

- **Two stacks.** Deploy the `browser` release first; the gateway task cannot start until the
  external network `rp5_browser_api` exists, and the adapter's calls fail until
  `browser_app:9377` answers.
- **Two secrets.** `mcp-stdio_camofox_api_key` (the gateway key, as for every server) and
  the browser stack's `browser_access_key`, mounted into the gateway as well (Swarm secrets
  are cluster-wide): the adapter sends it as `Authorization: Bearer` on every REST call. A
  wrapper (`gateway/camofox.sh`) reads it from the secret file, so it never sits in
  `servers.jsonc`. Rotating it means redeploying both stacks.
- **One profile.** `CAMOFOX_USER_ID=owner`: every MCP session drives the same logged-in
  browser profile. Owner only (`allow: ["owner"]`).
- **Version coupling.** The adapter and the image move together, by hand
  ([image updates](./RUNBOOKS/image-updates.md#exceptions)).
- Logins, egress and the smoke test: [browser runbook](./RUNBOOKS/browser.md).

## Removing a server (fli)

The `fli` (Google Flights) server was dropped in favour of the camofox browser. Merging
the removal does not delete what is already deployed; the owner does, after the merge:

- Delete the `mcp-connector-fli` Worker (`wrangler delete --name mcp-connector-fli`) and
  its claude.ai connector.
- Remove the Swarm secret on the Pi once the new `mcp-stdio` release is running (the old
  task holds it until then): `docker secret rm mcp-stdio_fli_api_key`, and the
  `mcp-stdio_fli_api_key` entry in Secrets Manager.
- Build and push the `rp5-mcp-stdio` image at the tag in `docker-compose.yml`.
- `cloud/` apply destroys the `fli-mcp` Access app and its service token.
