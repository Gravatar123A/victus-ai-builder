# Victus AI Gateway — design & runbook

The gateway is the trust boundary of Victus AI Builder. It is the only process that holds the
DeepSeek key, the only process that talks to the model, and the only process that can dispatch a
build. The plugin never sees the key; the browser never sees the key.

```
Panel UI ──REST/WS──┐                      ┌──WS (outbound)── Game server (VictusBuilder plugin)
                    ├──► Gateway ──────────┤
Panel (PHP) ─REST───┘   (this service)     └──► DeepSeek /chat/completions
```

## Process model

- One Fastify instance (`src/app.ts` → `buildApp`) with Postgres + Redis clients.
- **Nothing is dialled by the gateway.** Game servers open an outbound WebSocket to `/ws/server`;
  panel clients open `/ws/panel`. The gateway is the server for both.
- A single `Hub` (`src/ws/hub.ts`) holds the live connection registry and does JSON fan-out. Multi-
  replica pub/sub is a later refinement; Milestone 3 targets one replica.
- Prefer Postgres for durable state (jobs, plans, usage, audit, library) and Redis for ephemeral
  counters (rate windows, concurrency leases).

## Request flow

1. A build request arrives from the panel (`POST /api/v1/servers/{id}/jobs`) or, in future, the
   plugin (`job.request`). `JobService.submitBuild` is the single admission point.
2. **Admission** (before any model call):
   - rate limit — fixed 60s window per caller (`quotas/limiter.checkRate`, Redis);
   - monthly token budgets + hard monthly cost cap (`quotas/usage.checkQuota`, Postgres);
   - concurrency lease per server and globally (`quotas/limiter.acquireConcurrency`, Redis Lua).
3. `Orchestrator.runBuild` runs the pipeline, emitting a `stage` event at every step:
   - **routing** — a cheap intent classifier (`new`/`modify`/`edit`/…);
   - **planning** — the planner model returns a `PlanSpec` (bounds, style bible, palette, sections);
   - **sections** — section builders run in dependency order, independent sections in parallel
     (`pipeline/sections.ts`), each with one repair attempt if the loose validator complains;
   - **validating** — `dsl/validate.ts` runs the JSON Schema **and** the semantic checks (palette-key
     resolution, section dependency existence + acyclicity, known generators, denied blocks);
   - **estimating** — `dsl/estimate.ts` computes an upper-bound block count and `quotas/cost.ts` a
     pre-run USD estimate; a plan over the cap is refused here.
4. The composed plan is stored, a preview is built (`dsl/preview.ts`), and either:
   - it needs admin approval (`blocks ≥ ADMIN_APPROVAL_ABOVE_BLOCKS`) → status `awaiting_approval`; or
   - `plan.apply` is dispatched to the plugin over `/ws/server`.
5. The plugin re-validates, compiles and places. It reports `job.accepted`, `job.progress` and then
   `job.result` (with a compact `scan`). On success the gateway may run the **verify/critic** loop:
   the critic model returns `fix_ops`, dispatched as a child `plan.apply`, up to
   `AUTOFIX_ITERATIONS` times.
6. Usage is rolled up to the user and server scopes; the job is marked `done`/`failed`/`cancelled`.

Every stage is persisted to `job_events` (so a reconnecting panel can replay it) and pushed live to
subscribed panel sockets.

## Security

| Concern | Where |
|---------|-------|
| DeepSeek key never leaves the backend | `config.deepseek.apiKey`; never serialized by a route |
| Prompt injection | user text is fenced (`<<<USER_REQUEST>>>…`) and sanitized; model output is parsed as data only |
| No command execution | only Build DSL ops are ever emitted; the validator rejects anything else |
| Server auth | rotatable per-server token; only the SHA-256 hash is stored (`server_tokens.token_hash`) |
| Panel auth | HS256 JWT (`PANEL_JWT_SECRET`); permissions mapped to view/build/edit/undo/admin |
| BYO key at rest | AES-256-GCM under a key derived from `PANEL_SHARED_SECRET` (`auth/crypto.encryptSecret`) |
| Audit | `audit_log` records server create/enable, token rotation, key set, job submit/approve/stop |
| Kill switch | `POST /api/v1/servers/{id}/stop` → `stop_all` to the plugin; delete the concurrency keys to drain |

The gateway logs **never** include prompts or completions at info level; `redactPayload` is available
for opt-in debug previews.

## Quotas & cost

- `QUOTA_MONTHLY_TOKENS_PER_USER`, `QUOTA_MONTHLY_TOKENS_PER_SERVER`, `QUOTA_MONTHLY_COST_USD`
  (0 = unlimited). Counters live in the `usage` table keyed by `(scope, scope_id, yyyy-mm)`.
- `RATE_LIMIT_RPM`, `MAX_CONCURRENT_PER_SERVER`, `MAX_CONCURRENT_GLOBAL`.
- Pricing (`PRICE_*_PER_M_USD`) drives both the pre-run estimate the player sees and the exact
  post-hoc charge, billed on cache-miss input, cache-hit input and output separately (DeepSeek
  reports `prompt_cache_hit_tokens`).

## Prompt caching

DeepSeek prefix-caches the leading bytes of the message array. Every prompt file is split into a
byte-stable **static prefix** and a volatile request tail (`ai/prompts.ts`). `prompts.lock.json`
records a hash per file and of the static prefix; the boot log prints the combined static-prefix hash
so a prompt edit that would invalidate the cache is visible (`index.ts`). Change prompts by adding a
new `*.vN.md` version, not by editing a live one.

## Environment

See [`gateway/.env.example`](../gateway/.env.example) for the full list. The important ones:

| Var | Meaning |
|-----|---------|
| `DEEPSEEK_API_KEY` | the model key (required) |
| `DEEPSEEK_BASE_URL` / `_BUILDER_MODEL` / `_PLANNER_MODEL` | endpoint + the two models |
| `DATABASE_URL`, `REDIS_URL` | Postgres + Redis |
| `PANEL_SHARED_SECRET`, `PANEL_JWT_SECRET` | panel ↔ gateway HMAC + session JWT |
| `CORS_ORIGINS` | origins allowed to call the API/open the panel socket |

## Deploy

```bash
# from the repo root
cp gateway/.env.example .env      # then fill it in (never commit .env)
docker compose up --build
```

The compose stack is `gateway + postgres + redis + caddy`. Caddy terminates TLS and proxies
`/api/*`, `/healthz`, `/readyz`, `/ws/server`, `/ws/panel`. Postgres/redis use named volumes. The
`gateway` image builds from the repo root so it can bundle `spec/` and `prompts/`, which it reads at
runtime (`PROMPTS_DIR`, `BUILD_DSL_SCHEMA`).

Health: `GET /healthz` (liveness) and `GET /readyz` (Postgres + Redis + connected-server list).

## Tests

```bash
cd gateway && npm test          # vitest, 107 tests, fully offline
```

- unit tests cover the JSON repair, prompt splitting, the DeepSeek client (retries, streaming,
  usage), crypto/JWT, the DSL validator + estimator + compose/preview, cost, the section scheduler,
  the WS hub, and the Milestone 5 scan helpers + edit/scan/undo routes;
- `test/pipeline-mock-llm.test.ts` runs the **real** Agents + Orchestrator + prompt loading against a
  scripted fake model and asserts the composed plan satisfies both the JSON Schema and the semantic
  validator — the mocked-LLM integration test;
- `test/jobs-edit.test.ts` exercises the `region.request` ↔ `region.result` round-trip (including the
  timeout) and the critic fix dispatch; `test/pipeline-edit.test.ts` drives `runEdit` + `critique`
  against a scripted editor/critic and checks `priorPlanContext`;
- `test/evals.test.ts` validates the 30-prompt eval set and the deterministic rubric scorer
  (`src/evals/`); run the scorecard with `npm run eval` (see [`evals/README.md`](../evals/README.md)).

## Not in Milestone 3

- Multi-replica WS via Redis pub/sub (single replica today).
- Redis-backed durable job queue with worker_leases (jobs currently run in-process per gateway).
- The panel UI itself and the Laravel integration (Milestone 4).
- Real region scans (Milestone 5) — **now landed**: `gateway/src/dsl/scan.ts` mirrors the plugin's
  compact `RegionScan`, `POST /servers/{id}/scan` round-trips `region.request`/`region.result`, the
  Editor runs over that context, and the critic loop dispatches `plan.apply` fixes. See
  [`plugin-gateway-protocol.md`](./plugin-gateway-protocol.md).
