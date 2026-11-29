#!/usr/bin/env bash
#
# Probe the upstream MCP servers in workers/mcp-connector/registry.json for MCP
# 2026-07-28 readiness and print a short table: does `server/discover` answer, which
# protocol versions it lists, and how many tools `tools/list` returns. Read-only:
# it never sends `tools/call`. Do not run it against production unless you mean to:
# it calls the live upstreams with real credentials.
#
# Usage:   scripts/mcp-discover.sh [--write | --check] [id ...]   (default: every enabled registry id)
#            (no flag)  print the table only
#            --write    also write workers/mcp-connector/snapshots/<id>.json: tool names, annotations and
#                       a SHA-256 of each input schema (canonical, key-sorted JSON), sorted by name
#            --check    compare the live tools with the committed snapshot; print the differences
#                       and exit 1 on drift (2 when an upstream could not be listed). A server with no
#                       committed snapshot is unpinned: reported, not drift. A snapshot file missing
#                       from src/snapshots.ts is drift. Never writes.
# Servers with `"enabled": false` in registry.json are skipped.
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
SNAP_DIR=workers/mcp-connector/snapshots
mode=table
while [ $# -gt 0 ]; do
  case $1 in
  --write)
    mode="write"
    shift
    ;;
  --check)
    mode="check"
    shift
    ;;
  --)
    shift
    break
    ;;
  -*)
    echo "unknown option $1" >&2
    exit 1
    ;;
  *) break ;;
  esac
done
: "${DOMAIN:?export DOMAIN (the public zone)}"

# shellcheck disable=SC2207  # ids are [a-z0-9-]+ (render-config.sh --check)
if [ $# -gt 0 ]; then ids=("$@"); else ids=($(jq -r '.servers | to_entries[] | select(.value.enabled != false) | .key' "$REGISTRY")); fi

# PROTO / SESSION / DUMP: the protocol header sent by `post`, the Mcp-Session-Id of the current
# upstream session (empty when stateless) and, when set, the file that receives the reply headers.
# `server/discover` speaks 2026-07-28; `tools/list` runs after a 2025-06-18 `initialize`
# handshake (see `handshake`), the one every upstream answers today.
PROTO=2026-07-28
SESSION=""
DUMP=""

# post <url> <headers-file> <method> [params-json]: prints "<http-status> <json-body>".
# The reply may be JSON or one SSE event; the last `data:` line wins. A `notifications/*`
# method is sent without an id.
post() {
  local url=$1 hdrs=$2 method=$3 params=${4:-} body out
  body=$(jq -nc --arg m "$method" --argjson p "${params:-null}" \
    '{jsonrpc:"2.0",method:$m} + (if ($m | startswith("notifications/")) then {} else {id:1} end) + (if $p then {params:$p} else {} end)')
  out=$(
    curl -sS --max-time 20 -w '\n%{http_code}' --config - "$url" <<EOF || true
request = POST
data = $(jq -Rn --arg b "$body" '$b')
$(sed 's/^\(.*\)$/header = "\1"/' "$hdrs")
header = "Content-Type: application/json"
header = "Accept: application/json, text/event-stream"
header = "Mcp-Protocol-Version: $PROTO"
$([ "$PROTO" = 2026-07-28 ] && echo "header = \"Mcp-Method: $method\"")
$([ -n "$SESSION" ] && echo "header = \"Mcp-Session-Id: $SESSION\"")
$([ -n "$DUMP" ] && echo "dump-header = \"$DUMP\"")
EOF
  )
  local status=${out##*$'\n'} payload=${out%$'\n'*}
  # SSE: the JSON-RPC reply is the `data:` event carrying a result or an error; some servers
  # (Netdata) close the stream with an `event: complete` / `data: {}` that must not win.
  if grep -q '^data:' <<<"$payload"; then
    payload=$(grep '^data:' <<<"$payload" | sed 's/^data: *//' | jq -c 'select(.result != null or .error != null)' 2>/dev/null | tail -n1)
    [ -n "$payload" ] || payload='{}'
  fi
  printf '%s %s' "$status" "$payload"
}

# handshake <url> <headers-file>: MCP 2025-06-18 `initialize` + `notifications/initialized`; sets
# PROTO and SESSION for the calls that follow. Returns 1 when the upstream refuses to initialize.
handshake() {
  local r
  PROTO=2025-06-18
  SESSION=""
  DUMP=$(mktemp)
  r=$(post "$1" "$2" initialize '{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"mcp-discover","version":"1"}}')
  SESSION=$(awk 'tolower($1) == "mcp-session-id:" {print $2}' "$DUMP" | tr -d '\r')
  rm -f "$DUMP"
  DUMP=""
  [ "${r%% *}" = 200 ] || return 1
  post "$1" "$2" notifications/initialized >/dev/null
}

# snapshot <url> <headers-file>: the pinned tools of the upstream as JSON, every tools/list page.
# Prints nothing (and returns 1) when the handshake or a page fails.
snapshot() {
  local url=$1 hdrs=$2 cursor="" page tools="[]" n=0 params
  if ! handshake "$url" "$hdrs"; then
    PROTO=2026-07-28
    SESSION=""
    return 1
  fi
  while [ "$n" -lt 50 ]; do
    params=$(jq -nc --arg c "$cursor" 'if $c == "" then null else {cursor:$c} end')
    page=$(post "$url" "$hdrs" tools/list "$params")
    [ "${page%% *}" = 200 ] || {
      PROTO=2026-07-28
      SESSION=""
      return 1
    }
    jq -e '.result.tools | type == "array"' <<<"${page#* }" >/dev/null 2>&1 || return 1
    tools=$(jq -c --argjson acc "$tools" '$acc + .result.tools' <<<"${page#* }")
    cursor=$(jq -r '.result.nextCursor // ""' <<<"${page#* }")
    [ -n "$cursor" ] || break
    n=$((n + 1))
  done
  # Hash of the canonical (key-sorted, compact) inputSchema; the digest tool is sha256sum or shasum.
  local sum=sha256sum
  command -v sha256sum >/dev/null || sum="shasum -a 256"
  local out="[]" name ann schema hash
  while IFS= read -r t; do
    name=$(jq -r '.name' <<<"$t")
    ann=$(jq -c '.annotations // null' <<<"$t")
    # `.+0` re-emits every number as a double: jq 1.6 and 1.8 print a literal such as 100.0
    # differently, and the hash must not depend on the jq of the machine that ran the check.
    schema=$(jq -S -c '(.inputSchema // null) | walk(if type == "number" then . + 0 else . end)' <<<"$t")
    # shellcheck disable=SC2086  # $sum is a fixed command with an optional argument
    hash=$(printf '%s' "$schema" | $sum | cut -d' ' -f1)
    out=$(jq -c --arg n "$name" --argjson a "$ann" --arg h "$hash" '. + [{name:$n,annotations:$a,inputSchemaHash:$h}]' <<<"$out")
  done < <(jq -c '.[]' <<<"$tools")
  jq -S --indent 2 '{tools: (. | sort_by(.name))}' <<<"$out"
}

# diff_tools <committed.json> <live.json>: human-readable differences; empty when identical.
diff_tools() {
  jq -nr --slurpfile a "$1" --slurpfile b "$2" '
    ($a[0].tools | map({key:.name, value:.}) | from_entries) as $old
    | ($b[0].tools | map({key:.name, value:.}) | from_entries) as $new
    | ([$new | keys[] | select($old[.] == null) | "  + added tool: \(.)"]
      + [$old | keys[] | select($new[.] == null) | "  - removed tool: \(.)"]
      + [$new | keys[] | select($old[.] != null and $old[.].inputSchemaHash != $new[.].inputSchemaHash) | "  ~ input schema changed: \(.)"]
      + [$new | keys[] | select($old[.] != null and $old[.].annotations != $new[.].annotations) | "  ~ annotations changed: \(.)"])
    | .[]'
}

drift=0
failed=0
printf '%-12s %-10s %-24s %s\n' SERVER DISCOVER VERSIONS TOOLS
for id in "${ids[@]}"; do
  jq -e --arg id "$id" '.servers | has($id)' "$REGISTRY" >/dev/null || {
    echo "no server $id in registry.json" >&2
    exit 1
  }
  if [ "$(jq -r --arg id "$id" '.servers[$id].enabled' "$REGISTRY")" = false ]; then
    printf '%-12s %-10s %-24s %s\n' "$id" skipped "-" "(enabled: false)"
    continue
  fi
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

  # tools/list needs a session on some upstreams: count through the same handshake as snapshot.
  if t=$(snapshot "$url" "$hdrs" 2>/dev/null); then t_status=200; else t_status=failed; fi
  if [ "$t_status" = 200 ]; then
    tools=$(jq -r '.tools | length' <<<"$t" 2>/dev/null || echo "?")
  else
    tools="HTTP $t_status"
  fi
  printf '%-12s %-10s %-24s %s\n' "$id" "$verdict" "${versions:--}" "$tools"

  if [ "$mode" != table ]; then
    live=$(mktemp)
    if ! snapshot "$url" "$hdrs" >"$live"; then
      echo "  ! $id: could not list tools" >&2
      failed=1
    elif [ "$mode" = write ]; then
      mkdir -p "$SNAP_DIR"
      cp "$live" "$SNAP_DIR/$id.json"
      echo "  wrote $SNAP_DIR/$id.json"
    elif [ ! -f "$SNAP_DIR/$id.json" ]; then
      echo "  $id: no committed snapshot (unpinned), nothing to compare"
    else
      changes=$(diff_tools "$SNAP_DIR/$id.json" "$live")
      if ! grep -q "snapshots/$id.json" workers/mcp-connector/src/snapshots.ts; then
        changes+=${changes:+$'\n'}"  ! $SNAP_DIR/$id.json is not registered in src/snapshots.ts"
      fi
      if [ -n "$changes" ]; then
        echo "  DRIFT $id:"
        echo "$changes"
        drift=1
      else
        echo "  $id: matches snapshot"
      fi
    fi
    rm -f "$live"
  fi
  rm -f "$hdrs"
done

[ "$failed" -eq 0 ] || exit 2
[ "$drift" -eq 0 ] || exit 1
