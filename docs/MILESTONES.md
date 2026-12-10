# Milestones

Each milestone is a shippable slice. "Complete" means: real files, no `...`/TODO placeholders,
tests where the slice can be tested offline, and a doc update.

## Milestone 1 — Repo structure, DSL schema, validator, generator core

- [x] Monorepo layout (`plugin/`, `gateway/`, `web/`, `panel-integration/`, `spec/`, `prompts/`, `docs/`)
- [x] `spec/build-dsl.v1.schema.json` — versioned Build DSL contract (JSON Schema 2020-12)
- [x] `prompts/` — planner, section-builder, editor, critic, json-repair (each with few-shot DSL)
- [x] Java DSL model (`dsl/`) — relative coordinates, rotation/mirror aware, full block-state support
- [x] Validator (`validator/`) — schema-ish checks, bounds, allow/deny lists, block-state sanity,
      world-border + protected-region hooks, max blocks/height, clear machine-readable errors
- [x] Compiler (`compiler/`) — DSL → optimized, deduplicated op list + block/material counts + cost estimate
- [x] Generator library core (`generators/`) — parameterized, extensible registry
- [x] Unit tests for validator / compiler / generators (pure Java, no server required) — **63 tests, all green offline** (JDK 21 + Gson + JUnit console)
- [x] Gradle wrapper (8.10.2) + `build.gradle.kts` with bumpable `paperApiVersion`, shaded+relocated Gson
- [x] (M1 stretch) `.schem` reader/writer — landed in M2 with the executor (`schem/` + `nbt/`)

## Milestone 2 — Plugin executor, undo, preview

- [x] Outbound WS client to the gateway (bearer token, heartbeat, reconnect, capped backoff)
- [x] Async, tick-budgeted, chunk-aware batcher with auto-throttle on TPS drop (`exec/`)
- [x] Job journal (crash-safe resume by job id) + cancel + global "stop all jobs"
- [x] Boss bar / progress, resume-after-restart via `JobJournal` checkpoint + `PlacementCursor.seek`
- [x] Before-snapshot per job; undo/redo per owner; retention (jobs / age / bytes)
- [x] Ghost preview (client-only block changes, capped) + confirm/cancel handshake
- [x] `/vbuild` commands w/ tab completion, build wand, chest GUI, clickable chat confirmations
- [x] TPS impact meter (`TickThrottle` + `TpsMeter`)
- [x] `.schem` reader/writer (Sponge v2/v3 read, v2 write) + NBT codec (M1 stretch, landed in M2)
- [x] Soft-dep WorldGuard/claims (reflective `WorldGuardProbe` + built-in config/border guard)
- [x] Pause/resume command, memory-cap auto-pause, per-tick chunk-load limiting
- [ ] Offload to WorldEdit/FAWE's block engine when present (faster mass edits) — **remaining**
      (WorldEdit/FAWE declared as soft-deps; the standalone placer is always used today)
- [ ] Folia per-region dispatch for far-from-player placement — **remaining** (global scheduler used
      today; `folia-supported: false` in `plugin.yml` until this lands)

Milestone 2 core is Paper-free and unit-tested offline; the Paper glue (`com.victus.builder.plugin`)
compiles against `paper-api:1.21.11-R0.1-SNAPSHOT` (see `docs/DEFAULTS.md`).

## Milestone 3 — Gateway + LLM pipeline + quotas (complete)

- [x] Fastify service, Postgres + Redis, docker-compose, OpenAPI spec
- [x] Server + panel-user auth; per-server WS token provisioning/rotation
- [x] DeepSeek client: streaming, tool-calls, JSON mode, retries w/ backoff, timeouts, JSON repair
- [x] Static prefix (prefix caching), planner model vs builder model split
- [x] Intent router → planner → parallel section builders → validate → compile → preview → execute → verify
- [x] Quotas: per-user/per-server tokens, rate + concurrency limits, monthly cost cap, usage tracking
- [x] Prompt-injection hardening; audit log; admin approval mode; global kill switch
- [x] Relay live events between panel UI and plugins
- [x] 78 offline vitest tests incl. a mocked-LLM end-to-end pipeline test; `npm run build` + `tsc --noEmit` clean

Deploy artifacts: `docker-compose.yml` (gateway + postgres + redis + caddy), `gateway/Dockerfile`
(build context = repo root, bundles `spec/` + `prompts/`), `deploy/Caddyfile`, `spec/openapi.yaml`,
`gateway/prompts.lock.json`. See [`docs/gateway.md`](gateway.md) for the runbook and
[`gateway/README.md`](../gateway/README.md) for layout.

## Milestone 4 — Panel UI + integration

- [x] React 18 + Vite SPA (dark glassmorphism, Victus tokens), Ctrl+K palette, light/dark/custom
- [x] Streaming stage timeline, live 3D voxel preview (three.js), region picker, job manager
- [x] History timeline w/ diff, build library/gallery, style/palette editor
- [x] Settings (models, limits, allow/deny lists, speed, approvals, quotas, usage charts)
- [x] Panel server-page tab + one-click plugin install/update via file API + permission mapping
- [x] Signed short-lived iframe embedding path (documented + token minting)
- [x] Plugin settings surface mirrored in the UI; REST + WS contract kept in `spec/openapi.yaml`
- [x] Two builds (`npm run build` ESM, `npm run build:iife` single-file IIFE) + `npm run typecheck` green
- [x] Gateway add: `POST /api/v1/servers/{id}/config/reload` (admin) → relayed to the plugin
- [x] `panel-integration/` drop-ins: routes, React-16 container, feature-id + backend catalogue patches,
      permission mapping, session/install controllers, `config/victus.php` block, iframe doc

**Milestone 5 (edit mode) is landed:** the gateway dispatches `edit.apply`, `region.request` and
`history.undo`/`history.redo` to the plugin over the same outbound socket; the panel Edit tab scans a
region, previews it and submits targeted edits, and the History tab's Undo/Redo buttons dispatch to
the plugin on behalf of a job's owner.

## Milestone 5 — Edit mode + verification/critic loop

- [x] Compact region serialization (palette-indexed, layer-sliced, RLE) + semantic feature detection
      (`plugin/…/scan/`: `RegionScanner`, `FeatureDetector`, `OverhangDetector`; gateway mirror in
      `gateway/src/dsl/scan.ts`)
- [x] Targeted diff edits with selectors (by type, sub-box, facing, height range, outer layer, …)
      (`prompts/editor.v1.md` → `edit.apply`; plugin wraps the diff into a normal validated plan)
- [x] Post-placement scan → critic pass (floating blocks, unfinished walls, missing doors/windows/
      lighting, symmetry) → up to N auto-fix iterations (`region.result` → `JobService.runCritic` →
      `plan.apply` fix jobs, bounded by `AUTOFIX_ITERATIONS`)
- [x] Continue/expand build using the previous plan as context (`continueFrom` on
      `POST /api/v1/servers/{id}/jobs` → `priorPlanContext` fed to the planner)
- [x] Panel wiring: Edit tab (scan + targeted edit + scanned-structure preview), History tab
      (Undo/Redo dispatch), gateway `POST /servers/{id}/scan`, `/edit`, `/jobs/{jobId}/undo|redo`

## Milestone 6 — Polish, docs, tests

- [x] Integration test with a mocked LLM — `gateway/test/pipeline-mock-llm.test.ts` runs the real
      Agents + Orchestrator + prompt loading against a scripted model and asserts the composed plan
      passes the JSON Schema and the semantic validator
- [x] Eval set: 30 varied build/edit prompts + scoring rubric — `evals/prompts.jsonl` (18 build + 12
      edit-family, one per intent), `evals/RUBRIC.md`, fixtures + `gateway/src/evals/*` scorer,
      `gateway/test/evals.test.ts` (8 tests), `npm run eval` scorecard
- [x] Install guide (Victus admins) + user guide — [`docs/INSTALL.md`](INSTALL.md),
      [`docs/USER-GUIDE.md`](USER-GUIDE.md)
- [x] Example configs, example `.env`, docker-compose hardening — `deploy/examples/`
      (`docker-compose.prod.yml`, `gateway.env.example`, `victusbuilder-config.yml`); base
      `docker-compose.yml` now runs no-new-privileges + capped logs + a read-only gateway with a tmpfs
- [x] Accessibility pass, i18n scaffolding, performance budget — skip link + landmarks + aria on
      dialogs/live regions + reduced-motion ([`docs/ACCESSIBILITY.md`](ACCESSIBILITY.md)); typed
      translator with `en` dictionary ([`docs/I18N.md`](I18N.md)); gzip budget gate
      (`web/perf-budget.json` + `npm run budget`, [`docs/PERFORMANCE.md`](PERFORMANCE.md))

Delivery: gateway **107 offline vitest tests** (99 pipeline/auth/dsl + 8 eval) across 17 files and
plugin **137**, both green; web `typecheck` + `build` + `build:iife` + `budget` green. Guides, rubric
and example configs are real files with no placeholders.
