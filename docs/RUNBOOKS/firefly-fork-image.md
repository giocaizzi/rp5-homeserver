# Firefly fork image: build, promote, roll back

**When:** a new `ghcr.io/giocaizzi/firefly-iii:<X.Y.Z>-mcp` image is needed (new upstream Firefly release, MCP change in the fork), is proposed by Dependabot, or a deployed one must be rolled back.
**Preconditions:** `gh` access to this repo and to the fork `giocaizzi/firefly-iii`; SSH to the Pi (`ssh pi.local`) for verification and the emergency path.

The `firefly` stack's `app` runs the fork image: upstream Firefly III plus the MCP server at `/api/v1/mcp` ([MCP connector](../firefly.md#mcp-connector)). The image is built in the fork, promoted here by an exact-tag bump, and deployed by the `firefly` release like any other image ([image updates](./image-updates.md)).

## 1. Build (fork repo)
- Workflow `upstream-sync.yml` ("Fork - Tested upstream sync") in `giocaizzi/firefly-iii`: resolves the latest **stable** upstream release (or the tag given as input), rebases the MCP branch onto it, runs the MCP test suite, and only when it passes pushes the branch and the image `ghcr.io/giocaizzi/firefly-iii` tagged `:<X.Y.Z>-mcp`, `:sha-<short>` and `:latest`.
- Schedule: weekly, Tuesday 06:00 UTC; it builds only when there is a new upstream release. `workflow_dispatch` builds **every time**, even for a version already built.
- Red run (rebase conflict or failing tests): nothing is pushed; fix it in the fork. This repo never uses `:latest`, `:mcp` or `:sha-*`.
- Check the tag exists before promoting it: `docker manifest inspect ghcr.io/giocaizzi/firefly-iii:<X.Y.Z>-mcp`.

## 2. Promote (this repo)
- Dependabot proposes it. The `docker-compose` entry for `/services/firefly` checks `ghcr.io/giocaizzi/firefly-iii` weekly (Monday) and compares only tags with the same `-mcp` suffix (`6.7.9-mcp` → `6.7.14-mcp`; `latest`, `mcp`, `sha-*` are ignored). Minor and patch bumps land in the grouped `fix(firefly): bump the firefly group ...` PR, which **auto-merges** once checks pass (`dependabot-auto-merge.yml`); a major is a separate PR merged by hand.
- By hand, when it should not wait for Monday: [Bump an image by hand](./image-updates.md#bump-an-image-by-hand) with the exact tag (`ghcr.io/giocaizzi/firefly-iii:<X.Y.Z>-mcp`), PR `fix(firefly): bump firefly-iii to <X.Y.Z>-mcp`. Dependabot then finds nothing newer and opens no PR.
- Before merging (or before the Release PR, for an auto-merged bump): read the upstream release notes and the fork's MCP changes for anything that needs action on deploy (token scopes, env, migrations); put the steps in [firefly.md](../firefly.md#mcp-connector) in the same PR.

## 3. Deploy
1. Merge the release-please Release PR (`chore(repo): release main`) containing the `firefly` bump: the `firefly-vX.Y.Z` release fires `deploy-services.yml`, which calls the stack's Portainer webhook.
2. Verify: `ssh pi.local 'docker service inspect firefly_app --format "{{.Spec.TaskTemplate.ContainerSpec.Image}}"'` shows the new tag, and `ssh pi.local 'docker stack services firefly'` shows `firefly_app` at 1/1.
3. Run the post-deploy steps from the release notes (e.g. a new connector PAT, see [MCP connector](../firefly.md#mcp-connector)).

## 4. Roll back
Follow [Roll back](./image-updates.md#roll-back): revert the bump PR, merge, then merge the Release PR. The emergency path (`docker service rollback firefly_app`) must be followed by that revert, or the next deploy brings the bad tag back.

## Manual `docker service update`: emergency only
`docker service update --image ghcr.io/giocaizzi/firefly-iii:<X.Y.Z>-mcp firefly_app` bypasses GitOps: `main` still pins the old tag, and the next Portainer redeploy of the stack (any `firefly` release) puts the old tag back. Use it only to recover a broken service now, then open the matching bump PR (step 2) and merge its Release PR at once.

Exception: the fork rebuilt a version that is already pinned (a `workflow_dispatch` run re-pushes the same `<X.Y.Z>-mcp` tag with a new digest). There is nothing to bump, and nothing auto-pulls. Roll it out with `ssh pi.local 'docker service update --image ghcr.io/giocaizzi/firefly-iii:<X.Y.Z>-mcp firefly_app'` (pulls the tag's current digest; `main` already matches), then check the digest: `docker service inspect firefly_app --format "{{.Spec.TaskTemplate.ContainerSpec.Image}}"`.
