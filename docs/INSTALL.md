# Install guide (Victus admins)

This walks an admin through standing up Victus AI Builder on Victus infrastructure: the gateway stack,
the paper plugin, and the panel tab. It is the operational companion to
[`docs/ARCHITECTURE.md`](ARCHITECTURE.md) and [`docs/gateway.md`](gateway.md).

The model API key lives **only** in the gateway container. The plugin and the browser never see it.

```
Panel UI ──REST/WS──┐                       ┌──outbound WS── Paper server (VictusBuilder)
                    ├──► Gateway stack ─────┤
Panel (PHP) ─REST───┘  (Caddy+gateway+PG+Redis)└──► DeepSeek /chat/completions
```

## Prerequisites

| Need | Version | Notes |
|------|---------|-------|
| Docker Engine + Compose v2 | any current | runs the gateway stack |
| A public DNS name + TLS | — | Caddy issues the certificate automatically |
| Paper server | 1.21.x, Java 21 | one per game server |
| Node.js | 22+ | only for building the UI from source |
| JDK | 21 | only for building the plugin from source |
| A DeepSeek API key | — | `sk-…`; goes in the gateway `.env` only |

## 1. Deploy the gateway stack

```bash
git clone https://github.com/Gravatar123A/victus-ai-builder.git
cd victus-ai-builder
cp .env.example .env          # then edit it
```

Fill in at minimum:

| Key | Value |
|-----|-------|
| `POSTGRES_PASSWORD` | a strong random password |
| `AI_BUILDER_DOMAIN` | e.g. `ai-builder.victus.example` (must resolve to this host) |
| `CADDY_EMAIL` | ACME contact email |
| `DEEPSEEK_API_KEY` | your `sk-…` key |
| `PANEL_SHARED_SECRET` | a long random string (shared with the panel) |
| `PANEL_JWT_SECRET` | another long random string (shared with the panel) |
| `CORS_ORIGINS` | `https://panel.victus.example` |

Generate the two secrets with `openssl rand -hex 32`. Then:

```bash
docker compose up -d --build
docker compose exec gateway npm run migrate    # create the database schema
```

Caddy terminates TLS and proxies `/api/*`, `/healthz`, `/readyz`, `/ws/server` and `/ws/panel` to the
gateway. Postgres and Redis persist in named volumes.

## 2. Verify the gateway

```bash
curl -fsS https://ai-builder.victus.example/healthz     # {"status":"ok"}
curl -fsS https://ai-builder.victus.example/readyz      # postgres+redis true, servers count
```

`/readyz` returning `ok:false` means Postgres or Redis is unreachable — check `docker compose logs`.
Hardening, resource limits and a production compose override live in
[`deploy/examples/`](../deploy/examples/README.md).

## 3. Register a server and issue its token

A game server is identified by the UUID the panel gives it. Register it and mint a token (shown
once — only its hash is stored):

```bash
docker compose exec gateway node dist/auth/cli.js token \
  --server <server-uuid> --name "My SMP" --label initial
# → server_token_id=…  server_id=…  token=<copy me>
```

Or, once the panel is wired up, from the panel admin API:

```bash
curl -X POST https://ai-builder.victus.example/api/v1/servers \
  -H "Authorization: Bearer <panel-admin-jwt>" \
  -H "Content-Type: application/json" \
  -d '{"id":"<server-uuid>","name":"My SMP"}'
```

Rotate later with `POST /api/v1/servers/{id}/tokens` (`{"revokeExisting": true}`). Rotating
invalidates the old token immediately; re-push the new one to the plugin.

## 4. Install the VictusBuilder plugin

**From the panel (recommended):** enable the **AI Builder** feature for the server and click
**AI Developer → AI Builder → Install / update plugin**. The panel requests the jar download and
writes a rendered `config.yml` (with `gateway.url`, `gateway.token`, `server.id`) through its file API.
Verify the jar exists in Files, then restart the Paper server yourself to load it. See
[`panel-integration/install-controller.md`](../panel-integration/install-controller.md).

**Manually:** build or download `VictusBuilder-<version>.jar` into the server's `plugins/`
directory, start once to generate `plugins/VictusBuilder/config.yml`, then edit it:

```yaml
gateway:
  url: "wss://ai-builder.victus.example/ws/server"
  token: "<the token from step 3>"
server:
  id: "<server-uuid>"
  name: "My SMP"
```

Restart. The plugin opens an **outbound** WebSocket — no inbound port is needed on the game server.

## 5. Wire up the panel (Laravel)

Copy the drop-ins in [`panel-integration/`](../panel-integration/README.md) into `../victus-panel`
following that directory's apply order:

1. backend feature + `config/victus.php` + the three PHP classes + the two client routes
   (`/session`, `/install`);
2. frontend tab (`routes.snippet.ts`, `AiBuilderContainer.tsx`, feature id);
3. build and host the UI bundle: `cd web && npm ci && npm run build:iife`, serve `web/dist-iife/` at
   `VICTUS_BUILDER_UI_URL`;
4. toggle the **AI Builder** feature per server in `/admin/extensions`.

`PANEL_JWT_SECRET` must be identical on the panel and the gateway — it signs the session JWT the SPA
sends. Permission mapping is in
[`panel-integration/PermissionMapping.md`](../panel-integration/PermissionMapping.md).

## 6. Smoke test

In game (op) or from the panel Build tab:

```
/vbuild help
/vbuild build small oak cottage          # or type a prompt in the panel Build tab
```

A successful job: the panel timeline reaches `done`, you confirm the ghost preview, blocks appear, and
`/vbuild undo` removes them. The gateway logs stage events; the panel mirrors them live.

## 7. Example configs

- `docker-compose.yml` — the base stack (hardened; see the commented limits).
- [`deploy/examples/docker-compose.prod.yml`](../deploy/examples/docker-compose.prod.yml) — overlay
  with CPU/memory limits, log rotation and no host-published gateway port (Caddy only).
- [`deploy/examples/victusbuilder-config.yml`](../deploy/examples/victusbuilder-config.yml) — an
  annotated plugin config tuned for a medium server.
- [`.env.example`](../.env.example) and [`gateway/.env.example`](../gateway/.env.example) — every
  gateway variable with its meaning.

## Upgrade

```bash
git pull
docker compose up -d --build        # gateway + Caddy
docker compose exec gateway npm run migrate
```

The plugin is a normal Paper plugin: drop the new jar in and restart (or use the panel's Update
button). Schema/prompt changes are additive; `gateway/prompts.lock.json` pins prompt versions.

## Hardening checklist

- [ ] `DEEPSEEK_API_KEY` present **only** in the gateway `.env` (never in the plugin jar, panel, or logs).
- [ ] `POSTGRES_PASSWORD`, `PANEL_SHARED_SECRET`, `PANEL_JWT_SECRET` are long and unique.
- [ ] `CORS_ORIGINS` is your panel origin, not `*`.
- [ ] Quotas set: `QUOTA_MONTHLY_TOKENS_PER_USER`, `QUOTA_MONTHLY_COST_USD`, `RATE_LIMIT_RPM`.
- [ ] Admin approval on: `ADMIN_APPROVAL_ABOVE_BLOCKS` (e.g. 250000).
- [ ] Postgres/Redis/gateway ports not exposed publicly — put `deploy/examples/docker-compose.prod.yml` on top.
- [ ] Back up the `postgres-data` volume.
- [ ] Know the kill switch: `POST /api/v1/servers/{id}/stop` or `/vbuild killswitch on`.

## Troubleshooting

| Symptom | Check |
|---------|-------|
| Panel shows "gateway unreachable" | `curl /readyz`; CORS origin; panel `PANEL_JWT_SECRET` matches |
| Plugin never connects | `gateway.url` uses `wss://…/ws/server`; token valid & not revoked; outbound 443 allowed |
| Every job is refused | quotas / monthly cost cap; `killSwitch: true` in `config.yml`; server `disabled` |
| Jobs wait forever in `awaiting_approval` | an admin must approve; lower `ADMIN_APPROVAL_ABOVE_BLOCKS` |
| Builds don't appear | preview not confirmed (`requireConfirmation`); check the server is in `limits.allowedWorlds` |
| `region.result timeout` on edits | plugin offline or scan region too big (>1,048,576 blocks) |

Logs: `docker compose logs -f gateway`. In game: `/vbuild jobs`, `/vbuild reload`.
