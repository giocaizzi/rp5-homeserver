# Changelog

## [0.4.2](https://github.com/giocaizzi/rp5-homeserver/compare/greenhouse-v0.4.1...greenhouse-v0.4.2) (2026-11-29)


### Bug Fixes

* **greenhouse:** bump greenhouse to 8.1.0 ([#633](https://github.com/giocaizzi/rp5-homeserver/issues/633)) ([f8d52a6](https://github.com/giocaizzi/rp5-homeserver/commit/f8d52a6a5c6797cdf02520d09f065d90fd5e65b5))

## [0.4.1](https://github.com/giocaizzi/rp5-homeserver/compare/greenhouse-v0.4.0...greenhouse-v0.4.1) (2026-11-29)


### Bug Fixes

* **greenhouse:** bump greenhouse to 8.0.0 ([#626](https://github.com/giocaizzi/rp5-homeserver/issues/626)) ([8bbf62e](https://github.com/giocaizzi/rp5-homeserver/commit/8bbf62e3ed4597a91638eeff71ffd036fe8d860a))

## [0.4.0](https://github.com/giocaizzi/rp5-homeserver/compare/greenhouse-v0.3.0...greenhouse-v0.4.0) (2026-11-25)


### Features

* **infra:** replace shepherd with pinned images, dependabot auto-merge and drop code stack ([#603](https://github.com/giocaizzi/rp5-homeserver/issues/603)) ([df3b419](https://github.com/giocaizzi/rp5-homeserver/commit/df3b41981d11d14e382f171dc9ba1e468c245328))

## [0.3.0](https://github.com/giocaizzi/rp5-homeserver/compare/greenhouse-v0.2.0...greenhouse-v0.3.0) (2026-11-25)


### ⚠ BREAKING CHANGES

* **greenhouse:** greenhouse stack environment variables in `services/greenhouse/docker-compose.yml` now use the `GREENHOUSE_*` prefix instead of `IRRIGATION_*`.

### Features

* **greenhouse:** rename IRRIGATION_* env vars to GREENHOUSE_* ([#598](https://github.com/giocaizzi/rp5-homeserver/issues/598)) ([a0a2b13](https://github.com/giocaizzi/rp5-homeserver/commit/a0a2b13553574591a455e88c3e26adaa04cc5e9b))

## [0.2.0](https://github.com/giocaizzi/rp5-homeserver/compare/greenhouse-v0.1.0...greenhouse-v0.2.0) (2026-10-13)


### Features

* **greenhouse:** push irrigation runs and alerts to ntfy ([#360](https://github.com/giocaizzi/rp5-homeserver/issues/360)) ([b0f934e](https://github.com/giocaizzi/rp5-homeserver/commit/b0f934ee979108d12fe7e8b7d41a3224056ee457))
