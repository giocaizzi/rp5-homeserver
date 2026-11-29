# 💰 Firefly III

> Personal finance manager with data importer

**URLs**:
- Main app: `https://firefly.home`
- Data Importer: `https://firefly-importer.home`

---

## 🚀 Quick Start

1. Create secrets (see below)
2. Deploy via Portainer → Swarm mode
3. Register first user at `https://firefly.home`
4. Generate OAuth client for Data Importer

---

## 📦 Architecture

| Container | Image | Purpose |
|-----------|-------|---------|
| `postgres` (infra) | `postgres:16-alpine` | Shared PostgreSQL database |
| firefly-app | `ghcr.io/giocaizzi/firefly-iii:<X.Y.Z>-mcp` | Finance app: Firefly III fork with the MCP server at `/api/v1/mcp` ([MCP connector](../../docs/firefly.md#mcp-connector), [fork image](../../docs/RUNBOOKS/firefly-fork-image.md)) |
| firefly-importer | `fireflyiii/data-importer` | Bank imports |
| firefly-scheduler | `python:<X.Y>-alpine` | Scheduled jobs: `crond` plus `firefly_jobs.py` |

---

## 🔐 Secrets

Secrets live in the Secrets Manager project `rp5-homeserver`; `scripts/create_secrets.sh firefly` syncs them to Swarm.

| Secret | Generate (`<pid>` = project id) |
|--------|----------|
| `firefly_app_key` | `bws secret create firefly_app_key "base64:$(openssl rand -base64 32)" <pid>` |
| `firefly_db_password` | `bws secret create firefly_db_password "$(openssl rand -base64 32)" <pid>` |
| `firefly_static_cron_token` | `bws secret create firefly_static_cron_token "$(openssl rand -hex 16)" <pid>` (must be exactly 32 chars) |
| `firefly_auto_import_secret` | `bws secret create firefly_auto_import_secret "$(openssl rand -hex 16)" <pid>` |

**After deployment** (from Firefly UI):
| Secret | Source |
|--------|--------|
| `firefly_client_id` | Profile → OAuth → Create Personal Access Client |
| `firefly_access_token` | Profile → OAuth → Personal Access Tokens (REST only: scheduler and auto-import; the MCP connector uses its own PAT, see [MCP connector](../../docs/firefly.md#mcp-connector)) |
| `firefly_lunch_flow_api_key` | External: the bank-data provider's API key (Data Importer provider) |
| `firefly_ntfy_token` | `ntfy token add --label firefly alerts` in the ntfy container (see [ntfy alert topics](../ntfy/README.md#-alert-topics)) |

### Rotating `firefly_access_token`

A Personal Access Token is a Laravel Passport JWT signed by `storage/oauth-private.key`. Generating a new token in the UI does **not** invalidate the previous one — but losing the key pair does (every JWT signed by the old private key fails verification, all at once). The `firefly_storage` volume persists those keys across container restarts; rotation is only needed when you want to revoke an existing token or when the keys were regenerated (e.g. by a deploy that predated `firefly_storage`).

Naive `docker secret rm` + `create` crash-loops the scheduler container, because its startup script `cat`s the secret. Detach first, then swap, then reattach:

```bash
# 1. Generate a new token in the Firefly UI (Profile → OAuth → Personal Access Tokens)
#    and store it in Secrets Manager: bws secret edit <firefly_access_token id> --value '<token>'.

# 2. Rotate the Swarm secret in three steps from the Pi.
NEW_TOKEN=$(bws secret list <project-id> --output json | jq -j '.[] | select(.key=="firefly_access_token") | .value')
ssh pi@pi.local "TOKEN=$(printf %q "$NEW_TOKEN") bash -s" <<'EOF'
set -euo pipefail
docker service update --secret-rm firefly_access_token firefly_scheduler >/dev/null
docker secret rm firefly_access_token >/dev/null
printf %s "$TOKEN" | docker secret create firefly_access_token - >/dev/null
docker service update \
  --secret-add source=firefly_access_token,target=firefly_access_token \
  firefly_scheduler >/dev/null
EOF

# 3. Confirm
ssh pi@pi.local '
  SCHED=$(docker ps -qf "label=com.docker.swarm.service.name=firefly_scheduler" | head -1)
  docker exec "$SCHED" head -c 30 /run/secrets/firefly_access_token; echo
'
```

The scheduler will briefly fail one task while the secret is detached — Swarm reschedules within ~5 s as soon as the new secret is attached.

---

## 📖 Initial Setup

### 1. First User Registration

Navigate to `https://firefly.home` and create your account (first user = admin).

### 2. OAuth Client for Data Importer

1. Login to Firefly III
2. Profile → OAuth → **Create New Personal Access Client**
3. Settings:
   - Name: `Data Importer`
   - Redirect URL: `https://firefly-importer.home/callback`
   - **Uncheck** "Confidential"
4. Copy Client ID → create secret:
   ```bash
   echo -n "YOUR_CLIENT_ID" | docker secret create firefly_client_id -
   ```
5. Restart stack in Portainer

### 3. Access Data Importer

- Navigate to `https://firefly-importer.home`
- Firefly III URL: `http://firefly-app:8080` (internal)
- Enter Client ID from step 2

---

## 🔄 Data Importer & bank-data provider

### Bank-data provider

1. Sign up with a bank-data provider supported by the Firefly Data Importer
2. Connect your bank accounts
3. Destinations → Add Destination → API → Firefly III
4. Copy API key → create secret:
   ```bash
   echo -n "YOUR_API_KEY" | docker secret create firefly_lunch_flow_api_key -
   ```

### Automated Imports

Imports run from config files placed in the importer container.

1. **Create config manually first**:
   - Access `https://firefly-importer.home`
   - Configure import settings
   - Download JSON config

2. **Deploy config**: it is the external Swarm config `firefly_importer_config` (importer and scheduler read it); see [Update the importer config](../../docs/RUNBOOKS/update-firefly-importer-config.md).

3. **Add Personal Access Token to config**:
   - Edit config.json: `"access_token": "eyJ0eXAi..."`

See [Data Importer docs](https://docs.firefly-iii.org/how-to/data-importer/import/automated/) for config reference.

---

## ⏰ Cron Jobs

| Time (Europe/Rome) | Job | Purpose |
|------------|-----|---------|
| 06:00 daily | Firefly web cron (`/api/v1/cron/<STATIC_CRON_TOKEN>`) | Recurring transactions, auto-budgets, exchange rates |
| 06:00 daily | Auto-import (`POST /autoimport`, directory and secret in the form body) | Import from the bank-data provider via config.json |
| 07:00 daily | `firefly_jobs.py daily` | Credit-card cycle residuals, bank-balance and connection checks, token expiry; alerts to ntfy topic `firefly` ([model](../../docs/firefly.md)) |

All run in the `scheduler` Alpine container over HTTP — no Docker socket. Stack env for `firefly_jobs.py`: [Firefly](../../docs/firefly.md#stack-env-portainer).

No secret reaches a log: the crontab holds `$(cat /run/secrets/...)` (expanded only when the job runs), the auto-import secret travels in the POST body, and the app's nginx skips `/api/v1/cron/*` in its access log (`nginx/log-map.conf` + `nginx/access-log.conf`, bind-mounted into `conf.d` and `server-opts.d`).

---

## 💾 Volumes

| Volume | Mount | Purpose |
|--------|-------|---------|
| `firefly_storage` | `/var/www/html/storage` | Laravel storage tree — **persists `oauth-{public,private}.key`** so Personal Access Tokens survive container recreate. Also keeps `framework/`, `logs/`, `app/`. |
| `firefly_upload` | `/var/www/html/storage/upload` | User attachments. Nested-mounted inside `firefly_storage` so uploads are isolated from the rest of `storage/` for backups. |

The stack has no database volume: the data lives in database `firefly` on the shared PostgreSQL (`infra_postgres`, volume `postgres_data` in the infra stack), dumped as `firefly.sql` before each Backrest snapshot ([backup](../../docs/backup.md)).

> Without `firefly_storage`, every container recreate regenerates the OAuth signing keys, invalidating every existing Personal Access Token at once. See [Rotating `firefly_access_token`](#rotating-firefly_access_token) for recovery.

### First deploy of `firefly_storage` (one-time)

When the volume is first created, Docker only auto-copies the image's `storage/*` contents into the volume if the volume is **empty** at mount time. The moment anything exists in the volume, Docker treats it as already-initialized and uses it as-is — the image's `app/`, `build/`, `framework/`, `logs/`, etc. are then **not** copied, and Firefly crashes on boot because Laravel can't find them.

The image itself ships no OAuth keys (they are generated by Passport at runtime), so on a normal first deploy the volume gets populated cleanly with everything *except* the keys, Passport then writes fresh keys into it, and **every existing PAT is invalidated**. Two paths:

1. **Easy path — rotate the PAT once after deploy.** Deploy normally, then follow [Rotating `firefly_access_token`](#rotating-firefly_access_token). Every future redeploy is safe.

2. **Preserve current PAT — pre-seed the volume.** The pre-seed must be **all-or-nothing**: the volume needs both the full Laravel `storage/` tree from the image *and* the live OAuth keys before the new container ever mounts it. Otherwise the volume is "partly initialized" and Firefly crashes (see paragraph above).

   ```bash
   ssh pi@pi.local '
     # 1. Capture the live OAuth keys from the running container.
     APP=$(docker ps -qf "label=com.docker.swarm.service.name=firefly_app" | head -1)
     docker cp "$APP":/var/www/html/storage/oauth-private.key /tmp/op.key
     docker cp "$APP":/var/www/html/storage/oauth-public.key  /tmp/oP.key

     # 2. Create the volume.
     docker volume create firefly_firefly_storage

     # 3. Populate with the FULL storage tree from the image, then overlay the
     #    captured keys. Use the app image pinned in docker-compose.yml (the
     #    tag the stack deploys), so the tree matches the version that mounts it.
     #    --entrypoint sh bypasses the Firefly bootstrap (which
     #    would otherwise try to boot Laravel without env vars and exit 1).
     #    --user 0 gives us write perms inside /dst (image user is www-data).
     IMAGE=ghcr.io/giocaizzi/firefly-iii:<X.Y.Z>-mcp
     docker run --rm --entrypoint /bin/sh --user 0 \
       -v firefly_firefly_storage:/dst -v /tmp:/src \
       "$IMAGE" -c "
         set -e
         for entry in app build database debugbar export framework logs upload .htaccess; do
           cp -a /var/www/html/storage/\$entry /dst/\$entry
         done
         cp /src/op.key /dst/oauth-private.key
         cp /src/oP.key /dst/oauth-public.key
         chown -R www-data:www-data /dst
         chmod 600 /dst/oauth-*.key
       "

     shred -u /tmp/op.key /tmp/oP.key
   '
   ```

   The volume now contains the same layout the image would have produced *plus* the working keys. When Portainer redeploys, Docker sees a non-empty volume → skips initialization → Firefly boots with everything in place → the existing PAT keeps working.


