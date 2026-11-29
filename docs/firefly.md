# Firefly III: ledger model and automation

How the finance stack (`services/firefly`) keeps Firefly equal to the bank without manual work. Procedures live in [RUNBOOKS](./RUNBOOKS/); the stack itself in [services/firefly/README.md](../services/firefly/README.md).

## Data flow

| Source | Path into Firefly | Cadence |
|---|---|---|
| Bank accounts and wallets | Bank-data provider → Data Importer auto-import (`firefly_importer_config`, one mapping per provider account) | 06:00 daily |
| Credit card | Not exposed by the provider. Statement debit arrives with the settlement account; card rows are optional, from file exports ([Import a credit-card statement](./RUNBOOKS/import-card-statement.md)) | When a statement is available |
| Checks and residuals | `firefly_jobs.py daily` in the scheduler | 07:00 daily |

## Balances: booked only

Firefly holds **booked** transactions (the importer skips pending ones), so the provider must report **booked** balances for the balance check to compare like with like. Opening balances are real bank figures; nothing else (virtual balance, plug transactions) absorbs differences.

## Credit card

The card is an asset account:

- statement debit → transfer settlement account → card;
- top-ups paid with the card → transfer card → the receiving asset;
- itemized purchases → withdrawals from the card, `book_date` = statement registration date, external id `cc:<hash>`;
- anything a statement covers that is not itemized → one residual withdrawal per cycle to the residual expense account, tag `cc-residual`.

`firefly_jobs.py` recomputes the residual of the last four cycles every day and after each card import: residual = statement − itemized purchases − card-funded top-ups + refunds, cycle membership by `book_date`. Importing a card file later shrinks or deletes the residual; skipping one leaves the residual line. After each statement the card balance equals the open cycle's itemized spending.

Caveat: a top-up booked from the receiving account carries that account's date; one on a cycle boundary shows up as a residual on one cycle and an "itemized exceeds the statement" alert on the other.

## Daily checks (ntfy topic `firefly`)

| Check | Alert when |
|---|---|
| Card residuals | itemized spending exceeds a statement |
| Balance | provider balance ≠ Firefly current balance for any mapped account |
| Connection | provider account not `ACTIVE` (bank consent expired) or no longer listed |
| Import lag | provider has transactions within the last 30 days that are more than a day newer than Firefly's latest (a dormant account does not alert) |
| API token | `firefly_access_token` expires within 30 days |
| Review (Mondays) | transactions carry a tag listed in `FIREFLY_REVIEW_TAGS` |

## MCP connector

The app image is the fork `ghcr.io/giocaizzi/firefly-iii:<X.Y.Z>-mcp` (upstream Firefly III plus the MCP server); how it is built and promoted: [Firefly fork image](./RUNBOOKS/firefly-fork-image.md).

- **One endpoint, every tool.** `/api/v1/mcp` serves all 61 tools (plus prompts and resources) to one connector. There is no `toolset` parameter and no admin connector any more: an old `?toolset=...` URL is ignored and gets the full set. Delete any second "Firefly admin" / `firefly-admin` connector from clients.
- **Protocol.** MCP `2026-07-28` (stateless, via `laravel/mcp` 1.3). Clients that open with `initialize` on an older revision are still accepted. A proxy in front must forward the `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers unchanged; the Worker (`mcp-connector-firefly`, [workers/mcp-connector](../workers/mcp-connector/README.md)) does.
- **Tokens need an MCP scope.** `mcp:use` allows every tool; OAuth tokens may instead carry `mcp:read` (read-only tools and resources) or `mcp:write` (the other tools); a call outside the scope is a `403 insufficient_scope`. A Personal Access Token created on `6.7.14-mcp` or later (from 2026-11-29) gets `mcp:use` automatically. A PAT created before has no scope: `401` on `/api/v1/mcp`, while the REST API (scheduler, Data Importer) keeps accepting it.
- **Rotate the connector token** after deploying an image that introduces scopes: create a new PAT (Profile → OAuth → Personal Access Tokens) and pipe it into the Worker secret, never as an argument. From `workers/mcp-connector`, without a rendered config (with one, use `-c wrangler.deploy.jsonc --env firefly`; both forms: [Worker secrets](../workers/mcp-connector/README.md#-secrets)):
  ```bash
  <print the new PAT from your secret store> | npx wrangler secret put UPSTREAM_BEARER --name mcp-connector-firefly
  ```
- **Never `php artisan route:cache`** in the app container (or a custom entrypoint): the MCP scope registration does not run on cached routes, so new tokens get no `mcp:use` and MCP answers `401`.
- **The app needs a real `APP_KEY`** (secret `firefly_app_key`, `base64:` + 32 random bytes, [README](../services/firefly/README.md#-secrets)); never a placeholder.

## Stack env (Portainer)

| Variable | Required | Meaning |
|---|---|---|
| `CC_ACCOUNT_ID` | yes | Firefly id of the card asset account |
| `CC_SETTLEMENT_SOURCE_ID` | yes | Firefly id of the account the statement is debited from |
| `CC_RESIDUAL_ACCOUNT_ID` | yes | Firefly id of the expense account for unitemized card spending |
| `FIREFLY_CC_CLOSE_MARKER` | no | word before the close date (`dd/mm/yy`) in the statement debit text; unset = cycle closes at month end |
| `FIREFLY_CC_SKIP_PREFIXES` | no | `;`-separated description prefixes of card rows to skip on import (card-funded top-ups already booked) |
| `FIREFLY_REVIEW_TAGS` | no | `;`-separated tags listed every Monday |

Portainer's API replaces the whole env list on update: send every variable. Separate list values with `;`: Portainer cuts a swarm stack env value at the first comma when it deploys (`,` still works when the value reaches the container intact).
