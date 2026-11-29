#!/usr/bin/env bash
# Render wrangler.jsonc + registry.json into wrangler.deploy.jsonc (gitignored):
# one `env.<id>` per registry server, with ${DOMAIN}, the group membership and
# KV_ID_<ID> filled from the environment. Fails on an invalid registry or a
# missing value, so an unrendered config is never deployed.
#
#   ./render-config.sh [id ...]   render the given servers (default: every enabled server)
#   ./render-config.sh --check    validate registry.json only (make lint)
#
# Environment: DOMAIN, ALLOWED_EMAILS, KV_ID_<ID> per rendered server, and
# optionally MCP_GROUPS, a JSON object {"<group>": ["<email>", ...]}; without it
# every ALLOWED_EMAILS address is in group `owner`.
# Deploy with: npx wrangler deploy -c wrangler.deploy.jsonc --env <id>
set -euo pipefail
cd "$(dirname "$0")"

# Schema and rules: src/registry.ts (also run by the unit tests). Plain `node` strips the
# types, so no `npm ci` is needed for `make lint`.
command -v node >/dev/null || { echo "render-config: node (>= 22.6) is required to validate registry.json" >&2; exit 1; }
# shellcheck disable=SC2016  # the JS template literal is not a shell expansion
node --experimental-strip-types --no-warnings --input-type=module -e '
import { readFileSync } from "node:fs";
import { validateRegistry } from "./src/registry.ts";
const errors = validateRegistry(JSON.parse(readFileSync("registry.json", "utf8")));
for (const e of errors) console.error(`render-config: invalid registry.json: ${e}`);
process.exit(errors.length ? 1 : 0);
' || { echo "render-config: registry.json failed validation" >&2; exit 1; }
[ "${1:-}" = --check ] && exit 0

# Ids are validated above as [a-z0-9-]+, so word splitting is safe. Disabled servers are skipped.
# shellcheck disable=SC2207
if [ $# -gt 0 ]; then ids=("$@"); else ids=($(jq -r '.servers | to_entries[] | select(.value.enabled != false) | .key' registry.json)); fi
: "${DOMAIN:?render-config: DOMAIN is not set}"
: "${ALLOWED_EMAILS:?render-config: ALLOWED_EMAILS is not set}"
groups=${MCP_GROUPS:-}
if [ -n "$groups" ]; then
  jq -e 'type == "object" and all(.[]; type == "array" and all(type == "string"))' <<<"$groups" >/dev/null \
    || { echo "render-config: MCP_GROUPS is not a {group: [emails]} object" >&2; exit 1; }
  groups=$(jq -c . <<<"$groups")
fi
for id in "${ids[@]}"; do
  jq -e --arg id "$id" '.servers | has($id)' registry.json >/dev/null || { echo "render-config: no server $id in registry.json" >&2; exit 1; }
  jq -e --arg id "$id" '.servers[$id].enabled != false' registry.json >/dev/null || { echo "render-config: server $id is disabled in registry.json (\"enabled\": false)" >&2; exit 1; }
  var="KV_ID_$(tr '[:lower:]-' '[:upper:]_' <<<"$id")"
  [ -n "${!var:-}" ] || { echo "render-config: $var is not set" >&2; exit 1; }
  export "${var?}"
done

# wrangler.jsonc carries only full-line // comments; strip them for jq.
# POLICY is the run-time policy of the server (src/registry.ts ServerPolicy): the Worker
# fails closed on tools/call without it.
# shellcheck disable=SC2016  # ${DOMAIN} is a literal placeholder for jq
sed '/^[[:space:]]*\/\//d' wrangler.jsonc | jq \
  --slurpfile reg registry.json --arg ids "${ids[*]}" \
  --arg domain "$DOMAIN" --arg emails "$ALLOWED_EMAILS" --arg groups "$groups" '
  .env = ($reg[0].servers | with_entries(select(.key | IN($ids | split(" ")[])) | .key as $id | .value |= {
    name: "mcp-connector-\($id)",
    vars: {
      SERVICE_NAME: .name,
      UPSTREAM_URL: (.upstream | gsub("\\$\\{DOMAIN\\}"; $domain)),
      UPSTREAM_AUTH_SCHEME: .auth,
      ALLOW_GROUPS: (.groups | keys_unsorted | join(",")),
      POLICY: ({id: $id, groups, risk, tools, codemode, discovery: (.discovery // "full")} | tojson),
      ALLOWED_EMAILS: $emails,
      MCP_GROUPS: $groups
    },
    kv_namespaces: [{ binding: "OAUTH_KV", id: $ENV["KV_ID_\($id | ascii_upcase | gsub("-"; "_"))"] }]
  }))' > wrangler.deploy.jsonc
