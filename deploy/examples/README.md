# Example deployment configs

Copy-paste starting points for a production Victus AI Builder deployment.

| File | Use |
|------|-----|
| [`docker-compose.prod.yml`](docker-compose.prod.yml) | overlay: no host-published gateway port + CPU/memory/pid limits |
| [`gateway.env.example`](gateway.env.example) | production `.env` profile for the compose stack |
| [`victusbuilder-config.yml`](victusbuilder-config.yml) | annotated Paper plugin config for a busy server |
| [`../../deploy/Caddyfile`](../Caddyfile) | the TLS front that proxies REST + both WebSocket endpoints |

## Bring up a hardened stack

```bash
cp deploy/examples/gateway.env.example .env    # then fill in the secrets
docker compose -f docker-compose.yml -f deploy/examples/docker-compose.prod.yml up -d --build
docker compose exec gateway npm run migrate
```

The base `docker-compose.yml` already runs every service with `no-new-privileges`, size-capped logs,
and the gateway read-only with a tmpfs scratch dir. The overlay adds resource ceilings and keeps the
gateway off the host network so **Caddy is the only public entry point**.

## Plugin config

`victusbuilder-config.yml` is an example to copy over a server's
`plugins/VictusBuilder/config.yml`. The plugin merges it onto its built-in defaults at boot, so you
can start from this file and delete keys you don't need. Reload live with `/vbuild reload`.

## Every variable, with defaults

- gateway: [`gateway/.env.example`](../../gateway/.env.example)
- compose/root: [`.env.example`](../../.env.example)
- plugin: [`plugin/src/main/resources/config.yml`](../../plugin/src/main/resources/config.yml)
