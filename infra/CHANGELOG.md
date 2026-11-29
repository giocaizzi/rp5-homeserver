# Changelog

## [1.31.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.30.0...v1.31.0) (2026-11-29)


### Features

* **scripts:** load Secrets Manager from the personal vault ([#669](https://github.com/giocaizzi/rp5-homeserver/issues/669)) ([7eb22d8](https://github.com/giocaizzi/rp5-homeserver/commit/7eb22d81ee3478133566fc36cfd4b6d4b894ec84))

## [1.30.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.29.1...v1.30.0) (2026-11-29)


### Features

* **mcp-stdio:** drop fli MCP server ([#658](https://github.com/giocaizzi/rp5-homeserver/issues/658)) ([50b59fc](https://github.com/giocaizzi/rp5-homeserver/commit/50b59fc07ae1ebea2e7af57bbe8a1eb825b3cfc8))


### Bug Fixes

* **infra:** make Portainer MCP read-only, add LAN write sidecar ([#659](https://github.com/giocaizzi/rp5-homeserver/issues/659)) ([12ead13](https://github.com/giocaizzi/rp5-homeserver/commit/12ead13f71e045376c70ee38ab3f1c1aff5d66c2))

## [1.29.1](https://github.com/giocaizzi/rp5-homeserver/compare/v1.29.0...v1.29.1) (2026-11-29)


### Bug Fixes

* **infra:** bump docker from 29.10.0-cli to 29.10.1-cli in /infra in the infra group ([#640](https://github.com/giocaizzi/rp5-homeserver/issues/640)) ([1b936ff](https://github.com/giocaizzi/rp5-homeserver/commit/1b936ff497ec9774868676af89200b1b3db31f32))
* **infra:** check the camofox MCP Access token at nginx ([#638](https://github.com/giocaizzi/rp5-homeserver/issues/638)) ([a204eb1](https://github.com/giocaizzi/rp5-homeserver/commit/a204eb1280b3dc3d3173426bcffb904894b22581))

## [1.29.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.28.0...v1.29.0) (2026-11-25)


### Features

* **infra:** replace shepherd with pinned images, dependabot auto-merge and drop code stack ([#603](https://github.com/giocaizzi/rp5-homeserver/issues/603)) ([df3b419](https://github.com/giocaizzi/rp5-homeserver/commit/df3b41981d11d14e382f171dc9ba1e468c245328))

## [1.28.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.27.1...v1.28.0) (2026-11-08)


### Features

* **infra:** add shared postgresql service and exporter ([#576](https://github.com/giocaizzi/rp5-homeserver/issues/576)) ([1417fd0](https://github.com/giocaizzi/rp5-homeserver/commit/1417fd0390a30cea077d6e28a817403f4b753823))
* **infra:** add shared redis service and remove postgres exporter ([#584](https://github.com/giocaizzi/rp5-homeserver/issues/584)) ([d85a635](https://github.com/giocaizzi/rp5-homeserver/commit/d85a635bcdba3e86265bbe351dfd25244c3dbc72))
* **infra:** provision langfuse role and database in postgres init script ([#590](https://github.com/giocaizzi/rp5-homeserver/issues/590)) ([a43b094](https://github.com/giocaizzi/rp5-homeserver/commit/a43b094a8ab8dcf1e29737bdad72dc45597cf43a))


### Bug Fixes

* **infra:** allow infra_postgres in socket-proxy for db dumps ([#580](https://github.com/giocaizzi/rp5-homeserver/issues/580)) ([823a8ac](https://github.com/giocaizzi/rp5-homeserver/commit/823a8ac48eb9fc79eae16b30016b609375304ae9))
* **infra:** prevent sigpipe in dump-dbs check with psql query ([#582](https://github.com/giocaizzi/rp5-homeserver/issues/582)) ([7fc5251](https://github.com/giocaizzi/rp5-homeserver/commit/7fc52513f212965812c18c65c29d80a622483834))

## [1.27.1](https://github.com/giocaizzi/rp5-homeserver/compare/v1.27.0...v1.27.1) (2026-11-06)


### Bug Fixes

* **infra:** skip the Access JWT check on n8n /webhook/ ([#569](https://github.com/giocaizzi/rp5-homeserver/issues/569)) ([d6b6602](https://github.com/giocaizzi/rp5-homeserver/commit/d6b66025af9e15c3709c68e0b2fc7d595d6fd102))

## [1.27.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.26.0...v1.27.0) (2026-11-06)


### Features

* **infra:** send netdata alerts to the rp5 topic with a netdata tag ([#557](https://github.com/giocaizzi/rp5-homeserver/issues/557)) ([b470b2a](https://github.com/giocaizzi/rp5-homeserver/commit/b470b2a13484b8a6a52c6f7bfebe7840d4bb0f81))
* **infra:** verify the Access JWT on service-token paths in log mode ([#551](https://github.com/giocaizzi/rp5-homeserver/issues/551)) ([81d0e27](https://github.com/giocaizzi/rp5-homeserver/commit/81d0e27e03bf137e63e0d293851c697ae903c0e3))


### Bug Fixes

* **infra:** stop the tunnel cleanly and drop the openclaw routes ([#548](https://github.com/giocaizzi/rp5-homeserver/issues/548)) ([590bf1b](https://github.com/giocaizzi/rp5-homeserver/commit/590bf1bed2e8b90a237f78f0b1177107ee1ec92f))
* **observability:** cap Grafana Go heap and alert on container RAM near limit ([#546](https://github.com/giocaizzi/rp5-homeserver/issues/546)) ([f1ccf2d](https://github.com/giocaizzi/rp5-homeserver/commit/f1ccf2ddbab54935db399c4e3d1c2a55b6797a92))

## [1.26.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.25.0...v1.26.0) (2026-11-04)


### Features

* **infra:** key nginx rate limits on the real client address ([#542](https://github.com/giocaizzi/rp5-homeserver/issues/542)) ([949ada6](https://github.com/giocaizzi/rp5-homeserver/commit/949ada6a5d6ba5523a1458e56d851ff71a692c68))

## [1.25.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.24.3...v1.25.0) (2026-11-04)


### Features

* **infra:** route id.&lt;domain&gt; to Pocket ID and back up its data ([#523](https://github.com/giocaizzi/rp5-homeserver/issues/523)) ([b98df99](https://github.com/giocaizzi/rp5-homeserver/commit/b98df995ba9e99496bc9470d597c4d0390637847))

## [1.24.3](https://github.com/giocaizzi/rp5-homeserver/compare/v1.24.2...v1.24.3) (2026-10-23)


### Bug Fixes

* **infra:** log Shepherd in to Docker Hub ([#518](https://github.com/giocaizzi/rp5-homeserver/issues/518)) ([f118038](https://github.com/giocaizzi/rp5-homeserver/commit/f1180382498780614148ab2c5f0d2e4f922d68d1))

## [1.24.2](https://github.com/giocaizzi/rp5-homeserver/compare/v1.24.1...v1.24.2) (2026-10-23)


### Bug Fixes

* **infra:** pin nginx-prometheus-exporter to 1.5.3 ([#510](https://github.com/giocaizzi/rp5-homeserver/issues/510)) ([2cf02df](https://github.com/giocaizzi/rp5-homeserver/commit/2cf02df2f164b5e7fd9a70248f357651389a3f87))

## [1.24.1](https://github.com/giocaizzi/rp5-homeserver/compare/v1.24.0...v1.24.1) (2026-10-19)


### Bug Fixes

* **infra:** enforce the Access JWT check on miniflux ([#498](https://github.com/giocaizzi/rp5-homeserver/issues/498)) ([52d6004](https://github.com/giocaizzi/rp5-homeserver/commit/52d60046542fb812727533e340d8a0a5ac2ebcfb))

## [1.24.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.23.3...v1.24.0) (2026-10-19)


### Features

* **infra:** route miniflux.&lt;domain&gt; and dump its database ([#495](https://github.com/giocaizzi/rp5-homeserver/issues/495)) ([ebdfcd5](https://github.com/giocaizzi/rp5-homeserver/commit/ebdfcd5f4a17ee2aa097cd5595bb851174d3e377))

## [1.23.3](https://github.com/giocaizzi/rp5-homeserver/compare/v1.23.2...v1.23.3) (2026-10-18)


### Bug Fixes

* **infra:** bypass the Access JWT check for the lamma MCP path ([#483](https://github.com/giocaizzi/rp5-homeserver/issues/483)) ([ba44815](https://github.com/giocaizzi/rp5-homeserver/commit/ba44815298b8a7a5cade0c72ead3229a9f907bfd))

## [1.23.2](https://github.com/giocaizzi/rp5-homeserver/compare/v1.23.1...v1.23.2) (2026-10-18)


### Bug Fixes

* **infra:** bypass the Access JWT check for the surfline MCP path ([#474](https://github.com/giocaizzi/rp5-homeserver/issues/474)) ([6662e3e](https://github.com/giocaizzi/rp5-homeserver/commit/6662e3e8b4eaed72a4ade337fc98a5e6954e424d))

## [1.23.1](https://github.com/giocaizzi/rp5-homeserver/compare/v1.23.0...v1.23.1) (2026-10-18)


### Bug Fixes

* **infra:** skip databases of stopped stacks in the dump hook ([#464](https://github.com/giocaizzi/rp5-homeserver/issues/464)) ([23b58e5](https://github.com/giocaizzi/rp5-homeserver/commit/23b58e5a805234d5a129f1ed6f0953392e929ce9))

## [1.23.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.22.0...v1.23.0) (2026-10-18)


### Features

* **infra:** prune old docker images daily and alert on disk growth ([#462](https://github.com/giocaizzi/rp5-homeserver/issues/462)) ([da80938](https://github.com/giocaizzi/rp5-homeserver/commit/da809387c0c4eea9b4bb6ccb0bf83fda6b4db07d))


### Bug Fixes

* **infra:** use ON_ERROR_FATAL for the backrest dump hook ([#459](https://github.com/giocaizzi/rp5-homeserver/issues/459)) ([be36556](https://github.com/giocaizzi/rp5-homeserver/commit/be36556f76721c145437efabfc4e8869ad33ad9e))

## [1.22.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.21.4...v1.22.0) (2026-10-18)


### Features

* **infra:** dump databases before each backrest snapshot ([#457](https://github.com/giocaizzi/rp5-homeserver/issues/457)) ([f8f4998](https://github.com/giocaizzi/rp5-homeserver/commit/f8f49986ba3bba680c06c9bff360b33043f8d0e9))

## [1.21.4](https://github.com/giocaizzi/rp5-homeserver/compare/v1.21.3...v1.21.4) (2026-10-17)


### Bug Fixes

* **infra:** enforce the Access JWT check on every host ([#444](https://github.com/giocaizzi/rp5-homeserver/issues/444)) ([01037bd](https://github.com/giocaizzi/rp5-homeserver/commit/01037bda3e5971d45b5b0e6e433a66134c4603ba))

## [1.21.3](https://github.com/giocaizzi/rp5-homeserver/compare/v1.21.2...v1.21.3) (2026-10-17)


### Bug Fixes

* **infra:** log the Access JWT check on every host ([#442](https://github.com/giocaizzi/rp5-homeserver/issues/442)) ([67a89a2](https://github.com/giocaizzi/rp5-homeserver/commit/67a89a2bc9987678b17a85c591b8abfa6e966445))

## [1.21.2](https://github.com/giocaizzi/rp5-homeserver/compare/v1.21.1...v1.21.2) (2026-10-17)


### Bug Fixes

* **infra:** enforce the Access JWT check on homepage ([#440](https://github.com/giocaizzi/rp5-homeserver/issues/440)) ([9ad675e](https://github.com/giocaizzi/rp5-homeserver/commit/9ad675e63af77d1f367c8961edfef2b9bbf6a71f))

## [1.21.1](https://github.com/giocaizzi/rp5-homeserver/compare/v1.21.0...v1.21.1) (2026-10-17)


### Bug Fixes

* **infra:** log the Access JWT check on homepage ([#438](https://github.com/giocaizzi/rp5-homeserver/issues/438)) ([6fddcd1](https://github.com/giocaizzi/rp5-homeserver/commit/6fddcd18102411877a461eb815687052d1c9c716))

## [1.21.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.20.0...v1.21.0) (2026-10-17)


### Features

* **infra:** put the mcp-stdio host behind the Access JWT flag ([#413](https://github.com/giocaizzi/rp5-homeserver/issues/413)) ([76464dd](https://github.com/giocaizzi/rp5-homeserver/commit/76464ddc42bce0af9e34c683df8f4c9fa1a7e5c7))

## [1.20.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.19.6...v1.20.0) (2026-10-17)


### Features

* **infra:** route mcp-stdio host to the stdio MCP gateway ([#406](https://github.com/giocaizzi/rp5-homeserver/issues/406)) ([9c3a033](https://github.com/giocaizzi/rp5-homeserver/commit/9c3a0332ffdca35c245b368ed977c4dfef0bd27e))
* **infra:** verify the Cloudflare Access JWT at nginx behind a per-host flag ([#412](https://github.com/giocaizzi/rp5-homeserver/issues/412)) ([51445f3](https://github.com/giocaizzi/rp5-homeserver/commit/51445f38811dfee0168f70a2934faef17d79efea))


### Bug Fixes

* **infra:** keep calibre kobo logs token-free on errors and parseable ([#411](https://github.com/giocaizzi/rp5-homeserver/issues/411)) ([4601acb](https://github.com/giocaizzi/rp5-homeserver/commit/4601acbef0e24a23bfce6069f0c1b24fc718623f))
* **infra:** rate-limit calibre reader paths and keep the kobo token out of logs ([#404](https://github.com/giocaizzi/rp5-homeserver/issues/404)) ([b9f89ed](https://github.com/giocaizzi/rp5-homeserver/commit/b9f89edee95067568f68201833cf67eade901b0a))

## [1.19.6](https://github.com/giocaizzi/rp5-homeserver/compare/v1.19.5...v1.19.6) (2026-10-17)


### Bug Fixes

* **infra:** stop proxying non-OTLP paths on the otel host ([#389](https://github.com/giocaizzi/rp5-homeserver/issues/389)) ([c6d4164](https://github.com/giocaizzi/rp5-homeserver/commit/c6d4164f4f5835a6dfd1af897fffdf6b133ef517))

## [1.19.5](https://github.com/giocaizzi/rp5-homeserver/compare/v1.19.4...v1.19.5) (2026-10-15)


### Bug Fixes

* **infra:** stop proxy and monitoring cleanly on update ([#374](https://github.com/giocaizzi/rp5-homeserver/issues/374)) ([717b6e5](https://github.com/giocaizzi/rp5-homeserver/commit/717b6e5f4283a7ad891b32ba06e8d69fc473f415))

## [1.19.4](https://github.com/giocaizzi/rp5-homeserver/compare/v1.19.3...v1.19.4) (2026-10-15)


### Bug Fixes

* **infra:** raise management-mcp memory limit to 256M ([#364](https://github.com/giocaizzi/rp5-homeserver/issues/364)) ([802ae3c](https://github.com/giocaizzi/rp5-homeserver/commit/802ae3c100f7b628384fea0ff9c6d07e27e18bcf))

## [1.19.3](https://github.com/giocaizzi/rp5-homeserver/compare/v1.19.2...v1.19.3) (2026-10-12)


### Code Refactoring

* **infra:** stop committing the public domain and pi user in infra ([#343](https://github.com/giocaizzi/rp5-homeserver/issues/343)) ([f0a4724](https://github.com/giocaizzi/rp5-homeserver/commit/f0a47247bba59a02117a053ab012401c9e61f74a))

## [1.19.2](https://github.com/giocaizzi/rp5-homeserver/compare/v1.19.1...v1.19.2) (2026-10-11)


### Bug Fixes

* **infra:** run shepherd under an init so it stops on SIGTERM ([#321](https://github.com/giocaizzi/rp5-homeserver/issues/321)) ([1605c4f](https://github.com/giocaizzi/rp5-homeserver/commit/1605c4f20f6c7d3a4a380773161b333879bb44d7)), closes [#316](https://github.com/giocaizzi/rp5-homeserver/issues/316)

## [1.19.1](https://github.com/giocaizzi/rp5-homeserver/compare/v1.19.0...v1.19.1) (2026-10-11)


### Bug Fixes

* **infra:** mount netdata pi_temp alarm as a file, not a read-only directory ([#310](https://github.com/giocaizzi/rp5-homeserver/issues/310)) ([d5b5512](https://github.com/giocaizzi/rp5-homeserver/commit/d5b55122a26ff9fbdefd630bd7ee49a922296287))

## [1.19.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.18.1...v1.19.0) (2026-10-11)


### Features

* **infra:** add netdata pi cpu temperature alert ([#308](https://github.com/giocaizzi/rp5-homeserver/issues/308)) ([4eb39f3](https://github.com/giocaizzi/rp5-homeserver/commit/4eb39f3e54827ec33f0abe60117276b2c368ed12))

## [1.18.1](https://github.com/giocaizzi/rp5-homeserver/compare/v1.18.0...v1.18.1) (2026-10-11)


### Bug Fixes

* **infra:** return 429 on nginx rate limit and raise homepage burst ([#284](https://github.com/giocaizzi/rp5-homeserver/issues/284)) ([0f82682](https://github.com/giocaizzi/rp5-homeserver/commit/0f82682a4d1c7756e01dafb72509dd6a3fe36d69))
* **infra:** unquote version in homepage greeting widget ([#294](https://github.com/giocaizzi/rp5-homeserver/issues/294)) ([969184f](https://github.com/giocaizzi/rp5-homeserver/commit/969184fcaa018954ef1778d1c3c76e4d2da07939)), closes [#185](https://github.com/giocaizzi/rp5-homeserver/issues/185)

## [1.18.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.17.1...v1.18.0) (2026-10-11)


### Features

* **infra:** route calibre.<domain> ([#263](https://github.com/giocaizzi/rp5-homeserver/issues/263)) ([6a08b06](https://github.com/giocaizzi/rp5-homeserver/commit/6a08b064527a18b44812f084d6529acc13eb3733))
* **repo:** add grafana, netdata, portainer and langfuse MCP connectors ([#265](https://github.com/giocaizzi/rp5-homeserver/issues/265)) ([3b89a38](https://github.com/giocaizzi/rp5-homeserver/commit/3b89a3826e5320a46cd94bb2c994311eb08ce1c0))

## [1.17.1](https://github.com/giocaizzi/rp5-homeserver/compare/v1.17.0...v1.17.1) (2026-10-04)


### Bug Fixes

* **infra:** filter netdata ntfy alerts to critical in the notify config ([#246](https://github.com/giocaizzi/rp5-homeserver/issues/246)) ([de15af7](https://github.com/giocaizzi/rp5-homeserver/commit/de15af7e723c3743519b5f63d06389499c76e69a))

## [1.17.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.16.0...v1.17.0) (2026-10-04)


### Features

* **infra:** push netdata critical alerts to ntfy and serve public ntfy host ([#243](https://github.com/giocaizzi/rp5-homeserver/issues/243)) ([253aceb](https://github.com/giocaizzi/rp5-homeserver/commit/253aceb77903b77fd5527129e7fcdb8ac840d97e))

## [1.16.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.15.7...v1.16.0) (2026-10-03)


### Features

* **repo:** materialise infra secrets from bitwarden secrets manager ([#230](https://github.com/giocaizzi/rp5-homeserver/issues/230)) ([165c13f](https://github.com/giocaizzi/rp5-homeserver/commit/165c13fadae793e8b3803d05906f9d015d6ae530))


### Bug Fixes

* **infra:** trim netdata collectors and tune nginx/homepage ([#229](https://github.com/giocaizzi/rp5-homeserver/issues/229)) ([5d746f3](https://github.com/giocaizzi/rp5-homeserver/commit/5d746f34afd35430c804ce85f693d6ae42e820b0))

## [1.15.7](https://github.com/giocaizzi/rp5-homeserver/compare/v1.15.6...v1.15.7) (2026-10-03)


### Bug Fixes

* **infra:** raise netdata memory limit to 1280M ([#222](https://github.com/giocaizzi/rp5-homeserver/issues/222)) ([807265c](https://github.com/giocaizzi/rp5-homeserver/commit/807265c8e8e23f3fb9b523ae7293135e81fbff91))

## [1.15.6](https://github.com/giocaizzi/rp5-homeserver/compare/v1.15.5...v1.15.6) (2026-10-03)


### Bug Fixes

* **infra:** restore homepage after VERSION gained a trailing newline ([#212](https://github.com/giocaizzi/rp5-homeserver/issues/212)) ([ce9c667](https://github.com/giocaizzi/rp5-homeserver/commit/ce9c6671ebfd42b54b6992e660be479a8bff26b3))

## [1.15.5](https://github.com/giocaizzi/rp5-homeserver/compare/v1.15.4...v1.15.5) (2026-10-03)


### Bug Fixes

* **infra:** pin floating images to major tags ([#185](https://github.com/giocaizzi/rp5-homeserver/issues/185)) ([#207](https://github.com/giocaizzi/rp5-homeserver/issues/207)) ([4038029](https://github.com/giocaizzi/rp5-homeserver/commit/403802904ecd1f1c496a78ac50544c802f4ff428))


### Documentation

* **repo:** update add-a-service guide ([#5](https://github.com/giocaizzi/rp5-homeserver/issues/5)) ([#203](https://github.com/giocaizzi/rp5-homeserver/issues/203)) ([cd9eca5](https://github.com/giocaizzi/rp5-homeserver/commit/cd9eca57dbf330c86e00863093dd05c8b68a00cb))

## [1.15.4](https://github.com/giocaizzi/rp5-homeserver/compare/v1.15.3...v1.15.4) (2026-10-03)


### Bug Fixes

* **infra:** raise netdata memory limit to 1024M ([#197](https://github.com/giocaizzi/rp5-homeserver/issues/197)) ([2bb2437](https://github.com/giocaizzi/rp5-homeserver/commit/2bb2437be2fd1fad35eaaf9175f1132d220a7362))

## [1.15.3](https://github.com/giocaizzi/rp5-homeserver/compare/v1.15.2...v1.15.3) (2026-09-27)


### Bug Fixes

* **infra:** pin homepage image to the v2 major tag ([#186](https://github.com/giocaizzi/rp5-homeserver/issues/186)) ([240583b](https://github.com/giocaizzi/rp5-homeserver/commit/240583bc9fd42ab95102fb401170ffc786b2231a))

## [1.15.2](https://github.com/giocaizzi/rp5-homeserver/compare/v1.15.1...v1.15.2) (2026-09-27)


### Bug Fixes

* **infra:** stop rate-limiting Twenty CRM asset chunks ([#177](https://github.com/giocaizzi/rp5-homeserver/issues/177)) ([b3254dd](https://github.com/giocaizzi/rp5-homeserver/commit/b3254dd5ebe6ef3b1cdb7eeca5f06293bc7afc15))

## [1.15.1](https://github.com/giocaizzi/rp5-homeserver/compare/v1.15.0...v1.15.1) (2026-09-27)


### Bug Fixes

* **infra:** point homepage healthcheck at 127.0.0.1/api/healthcheck ([#175](https://github.com/giocaizzi/rp5-homeserver/issues/175)) ([e7b2265](https://github.com/giocaizzi/rp5-homeserver/commit/e7b2265cfb1337ddc526ae8b209706b3a25d35ef))

## [1.15.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.14.0...v1.15.0) (2026-09-27)


### Features

* **infra:** route crm.<domain> to Twenty CRM ([#168](https://github.com/giocaizzi/rp5-homeserver/issues/168)) ([24b2aa0](https://github.com/giocaizzi/rp5-homeserver/commit/24b2aa09812b84790c8aa882f8de86fcbae070d1))

## [1.14.0](https://github.com/giocaizzi/rp5-homeserver/compare/v1.13.0...v1.14.0) (2026-06-24)


### Features

* **code:** remote Claude Code dev environment (CloudCLI) ([#149](https://github.com/giocaizzi/rp5-homeserver/issues/149)) ([dbce3ac](https://github.com/giocaizzi/rp5-homeserver/commit/dbce3ac1df062063856db600f35d004246b53702))
