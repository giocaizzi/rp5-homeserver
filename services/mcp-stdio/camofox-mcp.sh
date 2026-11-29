#!/bin/sh
# camofox MCP adapter (@askjo/camofox-browser-mcp): reads the browser's access
# key from its Swarm secret so the token never sits in servers.jsonc, then runs
# the adapter. One process per MCP session (supergateway).
set -eu
CAMOFOX_ACCESS_KEY="$(cat /run/secrets/camofox_access_key)"
export CAMOFOX_ACCESS_KEY
exec /opt/gateway/node_modules/.bin/camofox-browser-mcp "$@"
