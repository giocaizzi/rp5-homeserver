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
- **Hash:** `inputSchemaHash` is the SHA-256 of the tool's `inputSchema` as key-sorted
  compact JSON. The Worker does not read it; it exists so the drift check notices a
  changed schema (or changed annotations) on a tool that kept its name.
- **Refreshing:** regenerate from the live upstream with
  `scripts/mcp-discover.sh --write <id>`, review the diff like any other policy
  change, and commit it (with the import in `src/snapshots.ts` for a new file).
- **Drift check:** `scripts/mcp-discover.sh --check` (weekly, `.github/workflows/mcp-drift.yml`)
  compares the live tools with these files and exits 1 on any difference, or when a
  file here is not imported in `src/snapshots.ts`. On drift the workflow opens or
  updates one issue labelled `mcp-drift`; it never commits. A server with no file is
  unpinned and is not checked. Servers with `enabled: false` are skipped.

No snapshot is committed yet, so every server is unpinned.
- **Unpinned today:** `camofox` (its tools carry no annotations, so a snapshot would
  classify every tool as `write`) and `netdata` (its endpoint does not answer
  `tools/list` with the bearer alone).
- **Handshake:** `mcp-discover.sh` lists tools after an MCP `initialize` handshake
  (2025-06-18) and keeps the session id: upstreams answer neither a bare `tools/list`
  nor the 2026-07-28 header for it.
