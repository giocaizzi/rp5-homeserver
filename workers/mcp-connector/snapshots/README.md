# Tool snapshots

A snapshot pins the tools an upstream MCP server exposed when it was reviewed, so
the Worker can refuse a tool added later and classify each tool's risk from its
annotations (`src/decide.ts`).

- **File:** `snapshots/<server-id>.json`, `{"tools": [{"name": "...", "annotations": {"readOnlyHint": true}}]}`:
  the `tools` array that `GET /admin/discover` returns for the server (extra fields such
  as `description` and `inputSchema` are ignored).
- **Pinned vs unpinned:** a server with **no** snapshot is *unpinned*: only the group
  level, the allow/deny globs and the registry `risk` apply. A server **with** a snapshot
  is *pinned*: a tool that is not in it is refused, and an empty `{"tools": []}` refuses
  every call.
- **Risk from annotations:** `destructiveHint: true` → `admin`; `readOnlyHint: true` →
  `read`; anything else → `write`. The call is refused when that risk exceeds the lower
  of the caller's group level and the server's `risk`.
- **Registering:** import the JSON in `src/snapshots.ts` and add it to `SNAPSHOTS` under
  the server id (`resolveJsonModule` is on). Snapshots are bundled into the Worker, so a
  change ships with the next release.
- **Refreshing:** regenerate from the live upstream with
  `scripts/mcp-discover.sh <id> --write` (drift job), review the diff like any
  other policy change, and commit it.

No snapshot is committed yet, so every server is unpinned.
