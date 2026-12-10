# Victus AI Gateway

TypeScript + Node (Fastify) service that is the **only** component holding the DeepSeek API key. It
authenticates game servers (rotatable per-server WebSocket tokens) and panel users, runs the AI build
pipeline, enforces quotas, and relays live events between the panel UI and plugins.

> **Status: Milestones 3, 5 and 6 (gateway) implemented.** REST + two WebSocket endpoints, the full AI
> pipeline (intent router → planner → parallel section builders → validate → estimate → preview →
> execute → verify/critic), edit mode (`region.request`/`edit.apply`/undo/redo), quotas, usage/cost
> tracking, audit log, library and admin controls are all in place. The deterministic eval scorer and
> the 30-prompt set live in [`src/evals/`](src/evals) + [`../evals/`](../evals). Covered by offline
> tests (`npm test`, 107 tests, no network/DB required).

## Layout

```
gateway/
  src/
    config.ts          # zod-validated env → typed Config
    logger.ts          # pino; never logs prompts/completions at info
    errors.ts          # GatewayError + factories mapped to HTTP statuses
    app.ts / index.ts  # buildApp() wiring, boot, graceful shutdown
    ai/                # DeepSeek client (stream, retries, backoff, timeouts, JSON repair, usage)
                       # + AI client seam (AiClient) so the pipeline is testable with a fake model
    dsl/               # schema loader, ajv validator, PlanSpec/compose, block estimate, preview
    pipeline/          # Agents (router/planner/section/editor/critic) + section scheduler + orchestrator
    quotas/            # rate + concurrency (Redis), usage roll-up + monthly cost cap (Postgres), pricing
    jobs/              # JobService: admission, dispatch, verify/critic loop, cancel, stop-all
    ws/                # Hub (fan-out) + /ws/server (plugin) + /ws/panel (UI) sockets
    routes/            # health, servers, jobs, library, usage, config
    store/             # pg pool + repositories, schema.sql, redis (client + subscriber)
    auth/              # token hashing, panel HMAC signing, BYO-key AES-GCM, panel JWT, operator CLI
    evals/             # 30-prompt eval scorer (deterministic rubric) + CLI scorecard
  test/                # vitest: unit + a mocked-LLM end-to-end pipeline test + eval set/rubric
  scripts/prompt-lock.mjs
  prompts.lock.json    # static-prefix + content hashes per prompt (cache-drift guard)
  Dockerfile           # build context = repo root; image also carries spec/ + prompts/
  .env.example
```

The gateway shares the Java-side contract exactly: it emits and consumes the same
[`spec/build-dsl.v1.schema.json`](../spec/build-dsl.v1.schema.json) and uses the prompts in
[`prompts/`](../prompts/) verbatim — **static prefix first**, for DeepSeek prefix caching.

## Run

```bash
cp .env.example .env      # fill in DEEPSEEK_API_KEY + the two panel secrets
npm ci
npm run dev               # tsx watch
# or, the whole stack (gateway + postgres + redis + caddy):
#   docker compose up --build   (from the repo root)
```

Operator helpers (no server needed):

```bash
npm run build
node dist/auth/cli.js token   --server <panelServerId> [--revoke-existing]
node dist/auth/cli.js jwt     --sub <panelUserId> [--admin] [--permissions view,build]
node dist/auth/cli.js encrypt --value "sk-..."       # BYO-key blob for the DB
node dist/evals/cli.js                                 # score the eval set (or: npm run eval)
node scripts/prompt-lock.mjs                          # refresh prompts.lock.json
```

## Contract

- Panel REST + `/ws/panel`: see [`spec/openapi.yaml`](../spec/openapi.yaml) and the JWT claims in
  `src/auth/panelAuth.ts`.
- Plugin `/ws/server`: see [`docs/plugin-gateway-protocol.md`](../docs/plugin-gateway-protocol.md).
- DeepSeek API facts (models, thinking, JSON mode, tool calls, limits): see
  [`docs/deepseek-api-notes.md`](../docs/deepseek-api-notes.md).
- Design + runbook: see [`docs/gateway.md`](../docs/gateway.md).
