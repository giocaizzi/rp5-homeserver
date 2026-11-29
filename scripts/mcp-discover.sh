#!/usr/bin/env bash
#
# Probe the upstream MCP servers in workers/mcp-connector/registry.json for MCP
# 2026-07-28 readiness and print a short table: does `server/discover` answer, which
# protocol versions it lists, and how many tools `tools/list` returns. Read-only:
# it never sends `tools/call`. Do not run it against production unless you mean to:
# it calls the live upstreams with real credentials.
#
# Usage:   scripts/mcp-discover.sh [id ...]        (default: every registry id)
# Needs:   curl, jq, DOMAIN (the public zone), and per id <ID> (upper case, `-` as `_`):
#            MCP_BEARER_<ID>             upstream bearer (UPSTREAM_BEARER of that Worker)
#            CF_ACCESS_CLIENT_ID_<ID>    Cloudflare Access service token id
#            CF_ACCESS_CLIENT_SECRET_<ID>
#          optional MCP_EXTRA_HEADERS_<ID>, a JSON object (UPSTREAM_EXTRA_HEADERS).
# An id without MCP_BEARER_<ID> is skipped. Credentials go to curl on stdin, so they
# never appear in the process list, and are never printed.
set -euo pipefail
cd "$(dirname "$0")/.."

REGISTRY=workers/mcp-connector/registry.json
: "${DOMAIN:?export DOMAIN (the public zone)}"

# shellcheck disable=SC2207  # ids are [a-z0-9-]+ (render-config.sh --check)
if [ $# -gt 0 ]; then ids=("$@"); else ids=($(jq -r '.servers | keys_unsorted[]' "$REGISTRY")); fi

# post <url> <headers-file> <method> [params-json]: prints "<http-status> <json-body>".
# The reply may be JSON or one SSE event; the last `data:` line wins.
post() {
  local url=$1 hdrs=$2 method=$3 params=${4:-} body out
  body=$(jq -nc --arg m "$method" --argjson p "${params:-null}" \
    '{jsonrpc:"2.0",id:1,method:$m} + (if $p then {params:$p} else {} end)')
  out=$(curl -sS --max-time 20 -w '\n%{http_code}' --config - "$url" <<EOF || true
request = POST
data = $(jq -Rn --arg b "$body" '$b')
$(sed 's/^\(.*\)$/header = "\1"/' "$hdrs")
header = "Content-Type: application/json"
header = "Accept: application/json, text/event-stream"
header = "Mcp-Protocol-Version: 2026-07-28"
header = "Mcp-Method: $method"
EOF
)
  local status=${out##*$'\n'} payload=${out%$'\n'*}
  if grep -q '^data:' <<<"$payload"; then payload=$(grep '^data:' <<<"$payload" | tail -n1 | sed 's/^data: *//'); fi
  printf '%s %s' "$status" "$payload"
}

printf '%-12s %-10s %-24s %s\n' SERVER DISCOVER VERSIONS TOOLS
for id in "${ids[@]}"; do
  jq -e --arg id "$id" '.servers | has($id)' "$REGISTRY" >/dev/null || { echo "no server $id in registry.json" >&2; exit 1; }
  var=$(tr '[:lower:]-' '[:upper:]_' <<<"$id")
  bearer_var="MCP_BEARER_$var"
  if [ -z "${!bearer_var:-}" ]; then
    printf '%-12s %-10s %-24s %s\n' "$id" skipped "-" "(no $bearer_var)"
    continue
  fi
  id_var="CF_ACCESS_CLIENT_ID_$var"
  secret_var="CF_ACCESS_CLIENT_SECRET_$var"
  extra_var="MCP_EXTRA_HEADERS_$var"

  url=$(jq -r --arg id "$id" '.servers[$id].upstream' "$REGISTRY" | sed "s/\${DOMAIN}/$DOMAIN/")
  scheme=$(jq -r --arg id "$id" '.servers[$id].auth' "$REGISTRY")

  hdrs=$(mktemp)
  chmod 600 "$hdrs"
  {
    printf 'Authorization: %s %s\n' "$scheme" "${!bearer_var}"
    [ -n "${!id_var:-}" ] && printf 'CF-Access-Client-Id: %s\n' "${!id_var}"
    [ -n "${!secret_var:-}" ] && printf 'CF-Access-Client-Secret: %s\n' "${!secret_var}"
    if [ -n "${!extra_var:-}" ]; then jq -r 'to_entries[] | "\(.key): \(.value)"' <<<"${!extra_var}"; fi
  } >"$hdrs"

  d=$(post "$url" "$hdrs" server/discover)
  d_status=${d%% *}
  if [ "$d_status" = 200 ] && jq -e '.result' <<<"${d#* }" >/dev/null 2>&1; then
    verdict=ok
    versions=$(jq -r '.result.supportedVersions // [] | join(",")' <<<"${d#* }")
  else
    verdict="no($d_status)"
    versions="-"
  fi

  t=$(post "$url" "$hdrs" tools/list)
  t_status=${t%% *}
  if [ "$t_status" = 200 ]; then
    tools=$(jq -r '.result.tools // [] | length' <<<"${t#* }" 2>/dev/null || echo "?")
  else
    tools="HTTP $t_status"
  fi
  rm -f "$hdrs"

  printf '%-12s %-10s %-24s %s\n' "$id" "$verdict" "${versions:--}" "$tools"
done
