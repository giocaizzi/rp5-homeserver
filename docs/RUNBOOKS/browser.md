# Browser (camofox)

**When:** first deploy of `services/browser` and the `camofox` MCP server, logging the browser in to a site, checking egress, upgrading camofox.
**Preconditions:** SSH to the Pi (`ssh pi.local`), Secrets Manager access (`bws`), Portainer admin.

How it fits: claude.ai → [MCP connector](../../workers/mcp-connector/README.md) → `https://mcp-stdio.<domain>/camofox/mcp` → mcp-stdio gateway (`@askjo/camofox-browser-mcp`) → `browser_app:9377` on the internal `rp5_browser_api` overlay → Camoufox → Squid (`browser_egress:3128`) → internet. Stack details: [services/browser](../../services/browser/README.md); gateway side: [mcp-stdio](../mcp-stdio.md#camofox).

## Deploy order

Each step is its own PR and release; do not skip ahead.

1. **Network** (once): `docker network create --driver overlay --attachable --internal rp5_browser_api`
2. **Browser secrets** (Secrets Manager, project `rp5-homeserver`, each `openssl rand -hex 32` with no trailing newline): `browser_access_key`, `browser_api_key`, `browser_vnc_password`. Sync: `PI_SSH_USER=pi ./scripts/create_secrets.sh browser`
3. **Browser stack:** Portainer → Stacks → Add stack → Repository (Swarm, GitOps webhook), path `services/browser/docker-compose.yml`, env `CAMOFOX_LOCALE` and `CAMOFOX_TIMEZONE` (both, matching the egress IP's country). Put the webhook id in the `WEBHOOK_ID_BROWSER` secret of the `pi-services` environment, then merge the `browser` Release PR.
4. **Gateway:** create `mcp-stdio_camofox_api_key` (`openssl rand -hex 32`), sync with `create_secrets.sh mcp-stdio`, build and push the gateway image ([mcp-stdio](../mcp-stdio.md#4-secrets-and-deploy-operator)), merge the `mcp-stdio` Release PR.
5. **Access:** apply `cloud/` (service token and path app for `/camofox/mcp`), put its `aud` in the new `cf_access_v<N>` secret and `LEAK_PATTERNS`, sync infra, merge the `infra` Release PR ([Access JWT](../access-jwt.md)).
6. **Connector:** deploy the `camofox` entry of `workers/mcp-connector` and add the connector URL in claude.ai.

## Log in to a site (noVNC)

noVNC is never published. Open it for the login only, then close it.

1. On the Pi, start a temporary relay on loopback and join it to the browser's API network:
   ```sh
   docker run -d --rm --name browser-vnc -p 127.0.0.1:6080:6080 \
     alpine/socat:1.8.1.3 TCP-LISTEN:6080,fork,reuseaddr TCP:browser_app:6080
   docker network connect rp5_browser_api browser-vnc
   ```
2. From the Mac: `ssh -N -L 6080:127.0.0.1:6080 pi.local`, then open `http://localhost:6080/vnc.html`. The password is `browser_vnc_password` (`bws secret get <id> | jq -r .value`).
3. Ask the MCP server to open the site (for example "open https://<site>/login" in claude.ai, which uses the `owner` profile), log in through the noVNC view, finish any 2FA.
4. Close it: `docker stop browser-vnc` (the `--rm` removes it). Stop the SSH tunnel.

The session lives in the `owner` profile in `camofox_data` and survives restarts ([persistence plugin](../../services/browser/camofox.config.json)). The display only exists while a browser runs: if noVNC shows nothing, open a tab through the MCP server first.

## Host firewall backstop

Optional, applied by hand on the Pi; not managed by the repo and not reapplied by Portainer. The browser has no route out except Squid; this rule covers the case Squid's ACL fails. Swarm sends every task's outside traffic through `docker_gwbridge` from a per-task address that changes on restart, so the rule keys on the bridge, not on one task:

```sh
# Check first: no stack may need a LAN address over docker_gwbridge (published ports and
# replies are unaffected; only NEW connections from containers are dropped).
sudo iptables -I DOCKER-USER -i docker_gwbridge -d 192.168.0.0/16 -m conntrack --ctstate NEW -j DROP
sudo iptables -I DOCKER-USER -i docker_gwbridge -d 10.0.0.0/8      -m conntrack --ctstate NEW -j DROP
sudo iptables -I DOCKER-USER -i docker_gwbridge -d 172.16.0.0/12   -m conntrack --ctstate NEW -j DROP
```

Docker's embedded DNS (`127.0.0.11`) is container-local and unaffected. To keep it across reboots, save it with `netfilter-persistent save` (package `iptables-persistent`) or a systemd unit that runs after `docker.service`. Undo: the same commands with `-D` instead of `-I`. Verify with step 5 of the smoke test below.

## Smoke test

Run after the first deploy and after every camofox upgrade. Items marked *(unverified)* were not proven before merge and gate the rollout.

1. `docker service ls --filter name=browser_` shows `browser_app` and `browser_egress` at 1/1, healthy.
2. API auth: `docker run --rm --network rp5_browser_api curlimages/curl -s -o /dev/null -w '%{http_code}\n' http://browser_app:9377/tabs` prints `401` (no Bearer).
3. Through the MCP server: open `https://example.com`, take a snapshot, close the tab.
4. Proxy is used *(unverified)*: `docker service logs browser_egress --since 5m | grep example.com` shows the request. Squid logs an HTTPS `CONNECT` only when the tunnel closes, so close the tab and allow for keep-alive (a few minutes) before grepping.
5. No direct egress *(unverified)*: `docker exec $(docker ps -qf name=browser_app) env -u HTTP_PROXY -u HTTPS_PROXY NODE_USE_ENV_PROXY=0 node -e "fetch('https://example.com').then(r=>console.log(r.status)).catch(e=>console.log('blocked', e.cause?.code))"` prints `blocked`. The proxy variables are cleared so the request goes direct.
6. No LAN through Squid: through the MCP server, open `http://<pi LAN IP>/` and `http://192.168.1.1/`; both fail with Squid's access-denied page.
7. `/dev/shm` *(unverified under Swarm)*: `docker exec $(docker ps -qf name=browser_app) df -h /dev/shm` shows 512M.
8. Persistence *(unverified)*: log in to one site (above), `docker service update --force browser_app`, open the site again: still logged in.
9. RAM *(unverified)*: with 4 tabs open, `docker stats --no-stream` keeps `browser_app` under 1 GiB, and the browser recycles above 900 MB RSS. Check `free -m` on the host first and stop if available memory is under 1.5 GiB.
10. noVNC (verified with `docker run` and `no-new-privileges`; *unverified under Swarm*): the login steps above show the browser.

## Incident 2026-11-29

**What happened:** the first rollout merged one batched Release PR that published six releases at once (infra, browser, mcp-stdio, observability, cloud, mcp-connector). The Pi ran the infra redeploy (its second in about 15 minutes), the browser, mcp-stdio and observability stack deploys in parallel. With `browser_app` allowed 2 GiB, plus the per-session camofox MCP process the gateway spawns, the 8 GB Pi ran out of RAM: SSH timed out at the banner and the Cloudflare tunnel returned 1033 (no healthy connector).

**Recovery:** hard reboot of the Pi, then `docker service scale browser_app=0 browser_egress=0` before anything else started the browser again.

**Changes:** `browser_app` limited to 1 GiB (reservation 768 MiB, recycle above 900 MB RSS); heavy stack deploys staggered ([Releases → one heavy deploy at a time](../releases.md#one-heavy-deploy-at-a-time)); persistent journald on the host so OOM-killer evidence survives a reboot ([Setup → Persistent journal](../setup.md#persistent-journal)).

**Bring the browser back:** check `free -m` (available above 2 GiB), then `docker service scale browser_egress=1 browser_app=1` and run smoke-test steps 1, 3 and 9. Look for the OOM killer afterwards: `journalctl -k -b | grep -i -E 'out of memory|oom-kill'`.

## Upgrade

`ghcr.io/jo-inc/camofox-browser` and `@askjo/camofox-browser-mcp` ship together with the same version; Dependabot ignores both ([image updates](./image-updates.md#exceptions)).

1. Read the release notes between the pinned and the new version (REST changes, new env vars, plugin changes). Compare the image's `/app/camofox.config.json` with [ours](../../services/browser/camofox.config.json) and carry new keys over.
2. One `fix(browser):` PR bumping the image tag; merge its Release PR; run the smoke test.
3. One `fix(mcp-stdio):` PR bumping the adapter in `services/mcp-stdio/gateway/package.json` (and the lockfile) to the same version plus a new gateway image tag; build and push the image, merge its Release PR; run smoke-test step 3.

## Roll back

Revert the bump PR and merge the Release PR ([image updates](./image-updates.md#roll-back)). Keep the image and the adapter on the same version: roll both back if the REST contract changed.
