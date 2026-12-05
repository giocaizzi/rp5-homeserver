# Changelog

## [0.12.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.11.1...mcp-connector-v0.12.0) (2026-12-05)


### Features

* **mcp-connector:** pin tool snapshots and fix the drift handshake ([#672](https://github.com/giocaizzi/rp5-homeserver/issues/672)) ([42359b4](https://github.com/giocaizzi/rp5-homeserver/commit/42359b47bdaca8e3fe7d9f9b6d57d54d288cbe3f))


### Bug Fixes

* **mcp-connector:** hash tool schemas independently of the jq version ([#675](https://github.com/giocaizzi/rp5-homeserver/issues/675)) ([b1fc2e5](https://github.com/giocaizzi/rp5-homeserver/commit/b1fc2e5cdb4925acc167d91450746e7d570e3a30))
* **mcp-connector:** pin camofox and netdata snapshots ([#674](https://github.com/giocaizzi/rp5-homeserver/issues/674)) ([b14dfdc](https://github.com/giocaizzi/rp5-homeserver/commit/b14dfdc5369edd724da7ad59ab00c8ead90c5a64))

## [0.11.1](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.11.0...mcp-connector-v0.11.1) (2026-11-29)


### Bug Fixes

* **mcp-connector:** mark call_tool read-only in search mode ([#668](https://github.com/giocaizzi/rp5-homeserver/issues/668)) ([64d1e9d](https://github.com/giocaizzi/rp5-homeserver/commit/64d1e9dd247e75f58b67ad368699180efe7d56a2))

## [0.11.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.10.0...mcp-connector-v0.11.0) (2026-11-29)


### Features

* **mcp-connector:** add search-mode progressive tool discovery ([#666](https://github.com/giocaizzi/rp5-homeserver/issues/666)) ([943edd7](https://github.com/giocaizzi/rp5-homeserver/commit/943edd7b0584fa84224b868e9979df7a28907af9))

## [0.10.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.9.0...mcp-connector-v0.10.0) (2026-11-29)


### Features

* **mcp-connector:** add audit lines and drift detection ([#661](https://github.com/giocaizzi/rp5-homeserver/issues/661)) ([46bccc2](https://github.com/giocaizzi/rp5-homeserver/commit/46bccc25043260493e4ea81c8b0dd488a7ab67eb))
* **mcp-connector:** add the registry policy engine ([#660](https://github.com/giocaizzi/rp5-homeserver/issues/660)) ([594face](https://github.com/giocaizzi/rp5-homeserver/commit/594faceff2a3e6a3f585a65e31a54d111a9dbeff))
* **mcp-connector:** adopt the MCP 2026-07-28 baseline ([#657](https://github.com/giocaizzi/rp5-homeserver/issues/657)) ([66835d9](https://github.com/giocaizzi/rp5-homeserver/commit/66835d932c84cfe7d4171d53b4bbe32604ab5fe2)), closes [#656](https://github.com/giocaizzi/rp5-homeserver/issues/656) [#261](https://github.com/giocaizzi/rp5-homeserver/issues/261)
* **mcp-stdio:** drop fli MCP server ([#658](https://github.com/giocaizzi/rp5-homeserver/issues/658)) ([50b59fc](https://github.com/giocaizzi/rp5-homeserver/commit/50b59fc07ae1ebea2e7af57bbe8a1eb825b3cfc8))


### Bug Fixes

* **infra:** make Portainer MCP read-only, add LAN write sidecar ([#659](https://github.com/giocaizzi/rp5-homeserver/issues/659)) ([12ead13](https://github.com/giocaizzi/rp5-homeserver/commit/12ead13f71e045376c70ee38ab3f1c1aff5d66c2))
* **mcp-connector:** bump the mcp-connector group across 1 directory with 3 updates ([#644](https://github.com/giocaizzi/rp5-homeserver/issues/644)) ([f0d9372](https://github.com/giocaizzi/rp5-homeserver/commit/f0d9372a25dc751ccec133a89eaf042c5a2fae41))


### Documentation

* **mcp-connector:** add the MCP control tower runbook ([#663](https://github.com/giocaizzi/rp5-homeserver/issues/663)) ([2157966](https://github.com/giocaizzi/rp5-homeserver/commit/215796632c81fe3e13a670a74fa207968c99aa29))

## [0.9.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.8.3...mcp-connector-v0.9.0) (2026-11-29)


### Features

* **mcp-connector:** add the camofox browser connector ([#639](https://github.com/giocaizzi/rp5-homeserver/issues/639)) ([530c7b5](https://github.com/giocaizzi/rp5-homeserver/commit/530c7b58b80918eaec39174a077fc8d160db38b7))

## [0.8.3](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.8.2...mcp-connector-v0.8.3) (2026-11-29)


### Documentation

* **firefly:** fix stale stack and connector secret docs ([#631](https://github.com/giocaizzi/rp5-homeserver/issues/631)) ([f339275](https://github.com/giocaizzi/rp5-homeserver/commit/f339275d1e0d459d779c111a27350e2ab13832f9))

## [0.8.2](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.8.1...mcp-connector-v0.8.2) (2026-11-29)


### Documentation

* **mcp-connector:** drop the firefly admin connector, require an mcp:use PAT ([#629](https://github.com/giocaizzi/rp5-homeserver/issues/629)) ([9edfb8f](https://github.com/giocaizzi/rp5-homeserver/commit/9edfb8fe16e9e077ab5b2c7ecb10e933ec8ef7e1))

## [0.8.1](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.8.0...mcp-connector-v0.8.1) (2026-11-26)


### Bug Fixes

* **mcp-connector:** bump the mcp-connector group in /workers/mcp-connector with 2 updates ([#618](https://github.com/giocaizzi/rp5-homeserver/issues/618)) ([b3ed554](https://github.com/giocaizzi/rp5-homeserver/commit/b3ed554b611d919ee636ddb27164cc7157fc1e4a))

## [0.8.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.7.0...mcp-connector-v0.8.0) (2026-11-04)


### Features

* **mcp-connector:** allow Antigravity and Cursor OAuth callback redirects ([#531](https://github.com/giocaizzi/rp5-homeserver/issues/531)) ([c8ae8d7](https://github.com/giocaizzi/rp5-homeserver/commit/c8ae8d7fb380e0245d174413cc0a703555d8da6f))

## [0.7.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.6.0...mcp-connector-v0.7.0) (2026-10-18)


### Features

* **mcp-connector:** add the lamma connector ([#484](https://github.com/giocaizzi/rp5-homeserver/issues/484)) ([b6a0a90](https://github.com/giocaizzi/rp5-homeserver/commit/b6a0a906552924642afba4f54ba4a2d1cf6792ee))


### Documentation

* **firefly:** document disjoint everyday and admin MCP toolsets ([#478](https://github.com/giocaizzi/rp5-homeserver/issues/478)) ([20813bb](https://github.com/giocaizzi/rp5-homeserver/commit/20813bb096c5e1f8c05ae63fb1ff138e6a94a126))

## [0.6.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.5.1...mcp-connector-v0.6.0) (2026-10-18)


### Features

* **mcp-connector:** add the surfline connector ([#475](https://github.com/giocaizzi/rp5-homeserver/issues/475)) ([aff502c](https://github.com/giocaizzi/rp5-homeserver/commit/aff502c45cbd471e8a5f82119b03697e24a84cdb))

## [0.5.1](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.5.0...mcp-connector-v0.5.1) (2026-10-18)


### Documentation

* **firefly:** document everyday and full MCP toolsets ([#469](https://github.com/giocaizzi/rp5-homeserver/issues/469)) ([890ec5f](https://github.com/giocaizzi/rp5-homeserver/commit/890ec5fceedfcf5e70978d30d5bca945ddd8a999))

## [0.5.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.4.0...mcp-connector-v0.5.0) (2026-10-17)


### Features

* **mcp-connector:** add the garmin connector ([#437](https://github.com/giocaizzi/rp5-homeserver/issues/437)) ([77c2a69](https://github.com/giocaizzi/rp5-homeserver/commit/77c2a69d2b8c287abd21c3a6f7bd91d4a59d67a7))

## [0.4.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.3.0...mcp-connector-v0.4.0) (2026-10-17)


### Features

* **mcp-connector:** add the fli (Google Flights) connector ([#409](https://github.com/giocaizzi/rp5-homeserver/issues/409)) ([3c69d1e](https://github.com/giocaizzi/rp5-homeserver/commit/3c69d1ec4a349053240784da1662103de5b7bd5c))

## [0.3.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.2.6...mcp-connector-v0.3.0) (2026-10-17)


### Features

* **mcp-connector:** registry-driven connectors with per-connector groups and audit log ([#405](https://github.com/giocaizzi/rp5-homeserver/issues/405)) ([48b321f](https://github.com/giocaizzi/rp5-homeserver/commit/48b321fbb9f346552cfa5a604a1390ad7d93737e))

## [0.2.6](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.2.5...mcp-connector-v0.2.6) (2026-10-17)


### Bug Fixes

* **mcp-connector:** require consent and allowlisted redirects for OAuth ([#388](https://github.com/giocaizzi/rp5-homeserver/issues/388)) ([d92b481](https://github.com/giocaizzi/rp5-homeserver/commit/d92b481db413c728717415003997252254ee559c))

## [0.2.5](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.2.4...mcp-connector-v0.2.5) (2026-10-15)


### Code Refactoring

* **mcp-connector:** migrate to workers-oauth-provider 1.x ([#379](https://github.com/giocaizzi/rp5-homeserver/issues/379)) ([ddd90f6](https://github.com/giocaizzi/rp5-homeserver/commit/ddd90f6e4d493e7df0c3b54ae13705e6a498b06a))

## [0.2.4](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.2.3...mcp-connector-v0.2.4) (2026-10-12)


### Bug Fixes

* **mcp-connector:** render private config from secrets, not variables ([#339](https://github.com/giocaizzi/rp5-homeserver/issues/339)) ([b756bc8](https://github.com/giocaizzi/rp5-homeserver/commit/b756bc85404ed68ab9cb1edda227dfb4526d61e5))

## [0.2.3](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.2.2...mcp-connector-v0.2.3) (2026-10-12)


### Code Refactoring

* **mcp-connector:** render domain and kv ids into wrangler config at deploy ([#335](https://github.com/giocaizzi/rp5-homeserver/issues/335)) ([b2964cb](https://github.com/giocaizzi/rp5-homeserver/commit/b2964cbd1fa21902194052c561fa4f1287fed134))

## [0.2.2](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.2.1...mcp-connector-v0.2.2) (2026-10-11)


### Bug Fixes

* **mcp-connector:** forward Mcp-Method and Mcp-Name headers upstream ([#318](https://github.com/giocaizzi/rp5-homeserver/issues/318)) ([b5fcf45](https://github.com/giocaizzi/rp5-homeserver/commit/b5fcf45d82574236d32df60e5c0d502fa1339785)), closes [#314](https://github.com/giocaizzi/rp5-homeserver/issues/314)

## [0.2.1](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.2.0...mcp-connector-v0.2.1) (2026-10-11)


### Bug Fixes

* **observability:** require caller token on mcp-grafana ([#298](https://github.com/giocaizzi/rp5-homeserver/issues/298)) ([f26e1fa](https://github.com/giocaizzi/rp5-homeserver/commit/f26e1fa218ca8a0d63e2da1c5626bc29cac4afc5))

## [0.2.0](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.1.1...mcp-connector-v0.2.0) (2026-10-11)


### Features

* **repo:** add grafana, netdata, portainer and langfuse MCP connectors ([#265](https://github.com/giocaizzi/rp5-homeserver/issues/265)) ([3b89a38](https://github.com/giocaizzi/rp5-homeserver/commit/3b89a3826e5320a46cd94bb2c994311eb08ce1c0))

## [0.1.1](https://github.com/giocaizzi/rp5-homeserver/compare/mcp-connector-v0.1.0...mcp-connector-v0.1.1) (2026-10-11)


### Bug Fixes

* **mcp-connector:** pin workers-oauth-provider to 0.8.x ([#255](https://github.com/giocaizzi/rp5-homeserver/issues/255)) ([7498785](https://github.com/giocaizzi/rp5-homeserver/commit/749878554d3b1d2fc2c7eb9163eab50be548c7cb))
