#!/bin/bash

# Load Bitwarden Secrets Manager from the personal Bitwarden vault.
# bw (password manager) is the source of truth; Secrets Manager holds the subset that
# deployments and CI need (create_secrets.sh, sync_infra.sh, workflows). Never the reverse.
#
# Usage: ./bw_to_bws.sh [--dry-run] [--prune]
#
# Requires:
#   BW_SESSION       - unlocked bw session (unlock it in your own terminal)
#   BWS_ACCESS_TOKEN - Secrets Manager machine-account token with WRITE access
#   bw, bws, jq
#
# secrets-map.tsv (names only, no values) lists one line per secret:
#   bws_key <TAB> bw_item <TAB> field <TAB> bws_project
# Values are held in memory and never printed. A secret in a mapped project but absent
# from the map is reported as ORPHAN; it is deleted only with --prune.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MAP_FILE="$SCRIPT_DIR/secrets-map.tsv"
# shellcheck source=lib/bws.sh
source "$SCRIPT_DIR/lib/bws.sh"

DRY_RUN=false
PRUNE=false
for arg in "$@"; do
    case "$arg" in
    --dry-run) DRY_RUN=true ;;
    --prune) PRUNE=true ;;
    -h | --help)
        sed -n 3,18p "$0"
        exit 0
        ;;
    *)
        echo "Unknown option: $arg" >&2
        exit 1
        ;;
    esac
done

check_bws_environment
command -v bw >/dev/null 2>&1 || {
    echo "Error: bw not found in PATH" >&2
    exit 1
}
[ -n "${BW_SESSION:-}" ] || {
    echo "Error: BW_SESSION required (unlock bw first)" >&2
    exit 1
}
[ -f "$MAP_FILE" ] || {
    echo "Error: $MAP_FILE not found" >&2
    exit 1
}

PROJECTS_JSON=$(bws project list --color no --output json)
SECRETS_JSON=$(bws secret list --color no --output json) || {
    echo "Error: cannot list secrets" >&2
    exit 1
}
BW_ITEMS_JSON=$(bw list items --session "$BW_SESSION") || {
    echo "Error: cannot list bw items (locked?)" >&2
    exit 1
}

# project_id <name>: id of a Secrets Manager project, empty when unknown
project_id() { jq -r --arg n "$1" '[.[] | select(.name == $n)][0].id // empty' <<<"$PROJECTS_JSON"; }

# secret_field <project_id> <key> <id|value>: field of the matching secret, empty when absent
secret_field() {
    jq -j --arg p "$1" --arg k "$2" --arg f "$3" \
        '[.[] | select(.projectId == $p and .key == $k)][0][$f] // empty' <<<"$SECRETS_JSON"
}

# bw_value <item> <field>: value without trailing newline; fails unless exactly one item matches
bw_value() {
    local item="$1" field="$2"
    jq -e --arg n "$item" '[.[] | select(.name == $n)] | length == 1' <<<"$BW_ITEMS_JSON" >/dev/null || return 1
    case "$field" in
    password | username) jq -j --arg n "$item" --arg f "$field" '.[] | select(.name == $n) | .login[$f] // empty' <<<"$BW_ITEMS_JSON" ;;
    notes) jq -j --arg n "$item" '.[] | select(.name == $n) | .notes // empty' <<<"$BW_ITEMS_JSON" ;;
    field:*) jq -j --arg n "$item" --arg f "${field#field:}" '.[] | select(.name == $n) | [.fields[]? | select(.name == $f)][0].value // empty' <<<"$BW_ITEMS_JSON" ;;
    *) return 1 ;;
    esac
}

created=0
updated=0
unchanged=0
pruned=0
failed=0
mapped=""
projects=""

while IFS=$'\t' read -r key item field project; do
    case "$key" in '' | '#'*) continue ;; esac
    pid=$(project_id "$project")
    if [ -z "$pid" ]; then
        echo "NOPROJECT $key (project '$project' not found)"
        failed=$((failed + 1))
        continue
    fi
    mapped+="$pid:$key"$'\n'
    projects+="$pid"$'\n'
    if ! value=$(bw_value "$item" "$field") || [ -z "$value" ]; then
        echo "MISSING  $key  (bw item '$item' / $field not found or empty)"
        failed=$((failed + 1))
        continue
    fi
    id=$(secret_field "$pid" "$key" id)
    if [ -z "$id" ]; then
        echo "CREATE   $key [$project]"
        if ! $DRY_RUN; then bws secret create --color no --output none "$key" "$value" "$pid" || failed=$((failed + 1)); fi
        created=$((created + 1))
    elif [ "$(secret_field "$pid" "$key" value)" = "$value" ]; then
        unchanged=$((unchanged + 1))
    else
        echo "UPDATE   $key [$project]"
        if ! $DRY_RUN; then bws secret edit --color no --output none --value "$value" "$id" || failed=$((failed + 1)); fi
        updated=$((updated + 1))
    fi
done <"$MAP_FILE"

# Orphans: secrets of a mapped project that the map does not list
while IFS=$'\t' read -r pid key id; do
    grep -qxF "$pid" <<<"$projects" || continue
    grep -qxF "$pid:$key" <<<"$mapped" && continue
    if $PRUNE; then
        echo "PRUNE    $key"
        if ! $DRY_RUN; then bws secret delete --color no --output none "$id" || failed=$((failed + 1)); fi
        pruned=$((pruned + 1))
    else
        echo "ORPHAN   $key  (not in secrets-map.tsv; --prune deletes it)"
    fi
done < <(jq -r '.[] | [.projectId, .key, .id] | @tsv' <<<"$SECRETS_JSON")

suffix=""
if $DRY_RUN; then suffix=" (dry run)"; fi
echo "created=$created updated=$updated unchanged=$unchanged pruned=$pruned failed=$failed$suffix"
[ "$failed" -eq 0 ]
