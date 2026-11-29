# 🦊 Browser

> Stealth browser for the `camofox` MCP server ([jo-inc/camofox-browser](https://github.com/jo-inc/camofox-browser): Camoufox, a fingerprint-hardened Firefox, behind a REST API), owner only

**URL**: none. Not published, not behind nginx. Only the mcp-stdio gateway reaches it, on the internal `rp5_browser_api` overlay; claude.ai reaches the gateway at `https://mcp-stdio.<domain>/camofox/mcp` through the [MCP connector](../../workers/mcp-connector/README.md).

---

## 🚀 Quick Start

1. One-time network (internal overlay, shared with mcp-stdio): `docker network create --driver overlay --attachable --internal rp5_browser_api`
2. Create the secrets in Secrets Manager (project `rp5-homeserver`), each `openssl rand -hex 32` without a trailing newline:

   | Key | Used by |
   |-----|---------|
   | `browser_access_key` | Bearer token on every REST call (the mcp-stdio gateway mounts the same secret) |
   | `browser_api_key` | Cookie-import route |
   | `browser_vnc_password` | x11vnc password for the noVNC login view |

3. Sync them to the Pi: `PI_SSH_USER=pi ./scripts/create_secrets.sh browser`
4. Portainer → Stacks → Add stack → Repository (Swarm, GitOps webhook), compose path `services/browser/docker-compose.yml`, env `CAMOFOX_LOCALE` and `CAMOFOX_TIMEZONE` (see [Configuration](#️-configuration)). Copy the webhook id into the `WEBHOOK_ID_BROWSER` secret of the `pi-services` environment.
5. Deploy the `camofox` server in [mcp-stdio](../mcp-stdio/README.md), log in to sites over noVNC, run the smoke test: [browser runbook](../../docs/RUNBOOKS/browser.md).

---

## 📦 Architecture

| Container | Image | Purpose |
|-----------|-------|---------|
| app | `ghcr.io/jo-inc/camofox-browser` | Camoufox + REST API (`:9377`), noVNC for logins (`:6080`, not published) |
| egress | `ubuntu/squid` | Forward proxy: the browser's only way out |

| Network | Internal | Members |
|---------|----------|---------|
| `rp5_browser_api` (external) | yes | `app`, `mcp-stdio_gateway` |
| `rp5_browser` | yes | `app`, `egress` |
| `rp5_browser_egress` | no | `egress` |

The browser has no route out except Squid ([`squid.conf`](./squid.conf)): ports 80/443 only, `CONNECT` to 443 only, no private, loopback, link-local, CGNAT or multicast destination. That ACL is the only thing between Squid and the LAN; the optional host rule in [networking](../../docs/networking.md#browser-egress) backs it up. Confinement is partly enforced by Swarm (internal overlays) and fully only with that host rule.

---

## 🔐 Secrets

All Swarm secrets, mode `0400`, read by the entrypoint into the env vars camofox expects (`CAMOFOX_ACCESS_KEY`, `CAMOFOX_API_KEY`, `VNC_PASSWORD`). Rotating `browser_access_key` means redeploying `browser` and `mcp-stdio`.

---

## ⚙️ Configuration

| Setting | Value | Purpose |
|---------|-------|---------|
| `CAMOFOX_OS` | `windows` | Fingerprint OS |
| `CAMOFOX_LOCALE` / `CAMOFOX_TIMEZONE` | stack env, default `en-US` / `Etc/UTC` | Set both (camofox rejects one alone) to match the home egress IP's country, e.g. a BCP 47 tag and an IANA zone |
| `PROXY_HOST` / `PROXY_PORT` | `browser_egress` / `3128` | All page traffic through Squid |
| `MAX_SESSIONS` / `MAX_TABS_PER_SESSION` | `2` / `4` | Bounded for the Pi: the owner profile plus the smoke test |
| `BROWSER_RSS_RESTART_THRESHOLD_MB` | `900` | Recycle the browser before the 1 GiB limit (reservation 768 MiB) |
| `BROWSER_IDLE_TIMEOUT_MS` | `300000` | Close the browser after 5 min idle |
| `CAMOFOX_CRASH_REPORT_ENABLED` | `false` | No crash reports to the vendor |
| `ENABLE_VNC` / `VNC_BIND` | `1` / `0.0.0.0` | noVNC on the overlays only; raw VNC stays on loopback |

[`camofox.config.json`](./camofox.config.json) replaces the image's copy: plugins `persistence` and `vnc` on, `youtube` (yt-dlp) off. Default add-ons (ad blocking) stay on. Firefox gets a 512 MB tmpfs `/dev/shm` (Swarm ignores `shm_size`).

The image and the `@askjo/camofox-browser-mcp` adapter in mcp-stdio are bumped together by hand ([image updates](../../docs/RUNBOOKS/image-updates.md#exceptions)).

---

## 💾 Volumes

| Volume | Path | Contents |
|--------|------|----------|
| `camofox_data` | `/root/.camofox` | Browser profiles (`owner`), cookies, uploads, traces |

**Sensitive:** the profile holds live logged-in sessions (cookies, local storage) for every site logged in over noVNC. Backrest backs it up with the other volumes (encrypted restic repo). Losing it only means logging in again; leaking it means session theft, so treat a restore copy like a password vault.
