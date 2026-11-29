/**
 * Pinned tool snapshots, bundled into the Worker: one `snapshots/<id>.json` per
 * server, `{ "tools": [{ "name", "annotations", "inputSchemaHash" }] }` (the
 * `tools` array of GET /admin/discover). A server with no entry here is unpinned:
 * see decide.ts. Adding a snapshot file means importing it here.
 */
import type { Snapshot } from "./decide";

export const SNAPSHOTS: Record<string, Snapshot> = {};
