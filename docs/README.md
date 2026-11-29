# RP5 Home Server

Raspberry Pi 5 (8GB) home server running single-node Docker Swarm with ARM64-optimized containers.

## Architecture

```mermaid
flowchart TB
    subgraph Internet
        CF[Cloudflare Tunnel]
    end

    subgraph Host["pi.local"]
        subgraph Ports["Host Ports"]
            nginx["nginx :80/:443"]
            dns["AdGuard :53"]
        end

        subgraph Swarm["Docker Swarm"]
            subgraph infra["infra/ (infra release)"]
                portainer[Portainer]
                netdata[Netdata]
                backrest[Backrest]
                homepage[Homepage]
                cloudflared[Cloudflared]
            end

            subgraph services["services/ (service release)"]
                n8n[N8N]
                firefly[Firefly III]
                adguard[AdGuard]
                ollama[Ollama]
                langfuse[Langfuse]
                ntfy[Ntfy]
                observability[Observability]
            end
        end
    end

    CF --> nginx
    nginx --> infra
    nginx --> services
    dns --> adguard

    style infra fill:#FFF3E0
    style services fill:#E3F2FD
```

## Structure

| Directory | Deployment | Description |
|-----------|------------|-------------|
| `infra/` | `infra` release → `deploy-infra.yml` (`sync_infra.sh --local`) | Core infrastructure: nginx, portainer, backrest, homepage |
| `services/` | `<stack>` release → `deploy-services.yml` → Portainer webhook | Application stacks |
| `docs/` | — | Architecture documentation |
| `cloud/` | Terraform, apply on merge (`apply-cloud.yml`) | Cloudflare, GCS resources |

## Documentation

| Document | Purpose |
|----------|---------|
| [Setup](./setup.md) | Initial deployment, Docker Swarm init |
| [Cloud](./cloud.md) | Terraform: Cloudflare tunnel, GCS backup bucket |
| [Networking](./networking.md) | Network topology, DNS resolution, nginx routing |
| [Access JWT](./access-jwt.md) | Cloudflare Access JWT check at nginx: per-host flag, rollout and rollback runbook |
| [Backup](./backup.md) | Backrest setup, restore procedures |
| [GitOps](./gitops.md) | Portainer webhooks, automated deployment |
| [Releases](./releases.md) | release-please versioning, tags, changelogs, commit/PR-title contract |
| [Monitoring](./monitoring.md) | Observability stack (Grafana, Loki, Tempo, Prometheus) |
| [Naming and Labels](./naming_labels.md) | Docker label schema for service identification |
| [Compose Standards](./compose_standards.md) | YAML anchors, service template, Swarm guidelines |
| [Deployment Reference](./deployment.md) | Component→workflow map, Portainer mounts, infra VERSION, Homepage |
| [CI/CD](./ci_cd.md) | Workflows, cloud/ Terraform auth and wiring, adding a public service |
| [Pocket ID](./pocket-id.md) | Runbook: passkey login for Cloudflare Access (setup, day-to-day, recovery, rollback) |
| [MCP control tower](./mcp-tower.md) | Runbook: connector registry and tool policy, snapshots and drift, audit queries, Portainer read-only/ops, add/remove a server, rollback |
| [MCP stdio](./mcp-stdio.md) | Runbook: add a stdio-only MCP server (supergateway stack, Access, connector) |
| [Browser](./RUNBOOKS/browser.md) | Runbook: camofox stealth browser for the MCP server (deploy, logins over noVNC, egress, smoke test, upgrade) |
| [Image updates](./RUNBOOKS/image-updates.md) | Runbook: pinned images, Dependabot bump PRs, rollback, Trivy scan |
| [Firefly fork image](./RUNBOOKS/firefly-fork-image.md) | Runbook: build, promote, roll back the Firefly MCP fork image (`<X.Y.Z>-mcp`) |
| [Ollama benchmark](./ollama-benchmark.md) | Small-model benchmark on the Pi: method, results, Netdata data; runbook in [RUNBOOKS](./RUNBOOKS/run-ollama-benchmark.md) |

## Services

| Service | URL | Stack |
|---------|-----|-------|
| Homepage | `https://homepage.home` | infra |
| Portainer | `https://portainer.home` | infra |
| Netdata | `https://netdata.home` | infra |
| Backrest | `https://backrest.home` | infra |
| N8N | `https://n8n.home` | services/n8n |
| Firefly III | `https://firefly.home` | services/firefly |
| AdGuard | `https://adguard.home` | services/adguard |
| AI (Ollama + OpenWebUI) | `https://chat.home`, `https://ai.home` | services/ai |
| Langfuse | `https://langfuse.home` | services/langfuse |
| Ntfy | `https://ntfy.home` | services/ntfy |
| Grafana | `https://grafana.home` | services/observability |
| Greenhouse | `http://greenhouse.home` | services/greenhouse |
| CRM | `https://crm.<domain>` | services/crm |
| Calibre | `https://calibre.<domain>` | services/calibre |
| Miniflux | `https://miniflux.<domain>` | services/miniflux |
| Pocket ID | `https://id.<domain>` | services/pocket-id |
| MCP stdio | `https://mcp-stdio.<domain>/<server>/mcp` (Worker only) | services/mcp-stdio |

## Quick Start

```bash
# 1. Initialize Swarm
ssh pi@pi.local "docker swarm init"

# 2. Create secrets, copy infra, deploy
PI_SSH_USER=pi DOMAIN=<domain> ./scripts/sync_infra.sh

# 3. Deploy services via Portainer GitOps
# Access https://portainer.home → Stacks → Git Repository
```

See [Setup](./setup.md) for complete instructions.

## Documentation conventions

- Technical, direct, no filler.
- Always keep docs updated with architecture changes.
- Follow current structure and style.
- Explain only what's needed to execute or maintain.
- Use `pi@pi.local` and `/home/pi/rp5-homeserver` (no personal info).
- Use Mermaid diagrams for architecture, STRICTLY when helpful.

**README structure (required sections):**
1. Title with emoji + one-line description
2. 🚀 Quick Start
3. 📦 Architecture — container table
4. 🔐 Secrets — with generation commands
5. ⚙️ Configuration — if needed
6. 💾 Volumes

Add service-specific sections as needed.

### File management

- No unused configs, networks, or stale stack definitions.
- No duplicate environment sources.
- No secret values in repo—only templates or references.
