/**
 * Pinned tool snapshots, bundled into the Worker: one `snapshots/<id>.json` per
 * server, `{ "tools": [{ "name", "annotations", "inputSchemaHash" }] }` (the
 * `tools` array of GET /admin/discover). A server with no entry here is unpinned:
 * see decide.ts. Adding a snapshot file means importing it here.
 */
import type { Snapshot } from "./decide";
import camofox from "../snapshots/camofox.json";
import firefly from "../snapshots/firefly.json";
import garmin from "../snapshots/garmin.json";
import grafana from "../snapshots/grafana.json";
import greenhouse from "../snapshots/greenhouse.json";
import lamma from "../snapshots/lamma.json";
import netdata from "../snapshots/netdata.json";
import n8n from "../snapshots/n8n.json";
import portainer from "../snapshots/portainer.json";
import surfline from "../snapshots/surfline.json";

export const SNAPSHOTS: Record<string, Snapshot> = {
  camofox,
  firefly,
  garmin,
  grafana,
  greenhouse,
  lamma,
  n8n,
  netdata,
  portainer,
  surfline,
};
