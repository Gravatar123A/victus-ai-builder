# Victus AI Builder

AI-powered Minecraft building inside Victus-hosted servers, controllable from the Victus Panel.
A customer types *"build a huge gothic cathedral with flying buttresses and stained glass"* and the
system builds it in the live world — from one-block tweaks to multi-million-block builds — without
tanking TPS.

This is a monorepo for the three deliverables:

| Path | Deliverable | Stack | Milestone |
|------|-------------|-------|-----------|
| `plugin/` | **VictusBuilder** Paper plugin | Java 21 / Gradle / Paper API | 1–2, 5 |
| `gateway/` | **Victus AI Gateway** | TypeScript / Node / Fastify | 3 |
| `web/` | **Builder UI** | React + TS + Tailwind + Framer Motion + three.js | 4 |
| `panel-integration/` | Laravel drop-in for Victus Panel | PHP / Blade / routes | 4 |
| `spec/` | Build DSL JSON Schema + protocol | JSON Schema 2020-12 | 1 |
| `prompts/` | Versioned system prompts w/ few-shot DSL | Markdown | 1 |
| `evals/` | 30-prompt eval set + scoring rubric | JSONL + Markdown | 6 |
| `deploy/` | Compose hardening, Caddyfile, example configs | Docker / YAML | 3, 6 |
| `docs/` | Architecture, install/user guides, milestones, defaults, API notes | Markdown | 1, 6 |

## Status

All six milestone implementations are present. Live acceptance testing is still in progress:
the plugin connects and region scans work, but the configured AI provider returned HTTP 402 for
the first real build. See [`docs/LIVE-VERIFICATION.md`](docs/LIVE-VERIFICATION.md) for verified paths
and remaining acceptance work. The panel now exposes the builder inside **AI Developer → AI Builder**
only for enabled Minecraft eggs/nests.

The **Builder UI** (`web/`, React 18 + Vite + Tailwind + Framer Motion + three.js) and the **panel
integration** (`panel-integration/`, a drop-in patch set) ship in two forms from one codebase — a
normal ESM build and a single-file **IIFE** bundle that the panel's React 16 container mounts as a
server-page tab (or a signed short-lived iframe). It talks only to the gateway over REST + WebSocket.
Both builds, `npm run typecheck` and the gzip **performance budget** (`npm run budget`) are green. The
UI ships **i18n scaffolding** (typed `t()` + `en` dictionary) and an **accessibility pass** (skip
link, landmarks, aria on dialogs/live regions, reduced-motion) — see [`docs/I18N.md`](docs/I18N.md)
and [`docs/ACCESSIBILITY.md`](docs/ACCESSIBILITY.md).

The **Victus AI Gateway** (TypeScript / Node / Fastify, Postgres + Redis) is the only component that
holds the DeepSeek key, authenticates game servers (rotatable per-server WS tokens) and panel users
(panel-signed JWT), runs the full AI pipeline (intent router → planner → parallel section builders →
validate → estimate → preview → execute → verify/critic), enforces quotas and the monthly cost cap,
records an audit log, and relays live stage events to the panel. It has **107 offline vitest tests**
(including a mocked-LLM end-to-end pipeline test and the eval scorer) and a clean typecheck.

Earlier milestones remain green: the Paper-free plugin core, executor, undo/redo, preview, NBT codec
and `.schem` reader/writer are covered by **137 offline plugin tests**, and the Paper glue compiles
against `paper-api:1.21.11-R0.1-SNAPSHOT`.

**Milestone 5 (edit mode) is landed:** targeted diff edits run over the plugin's outbound socket. The
gateway asks the plugin for a compact `region.request` scan, the Editor agent returns selector-based
diff ops dispatched as `edit.apply`, and the post-placement critic loop (`region.result` →
`JobService.runCritic` → `plan.apply` fixes, bounded by `AUTOFIX_ITERATIONS`) auto-refines builds.
`POST /api/v1/servers/{id}/scan` and `/edit`, plus `/api/v1/jobs/{jobId}/undo|redo`, back the panel's
Edit and History tabs; `continueFrom` on job submission feeds the previous plan back to the planner.

**Milestone 6 (polish) is landed:** a 30-prompt **eval set + rubric** (`evals/`, `npm run eval`),
**install and user guides** ([`docs/INSTALL.md`](docs/INSTALL.md),
[`docs/USER-GUIDE.md`](docs/USER-GUIDE.md)), **example deploy configs** (`deploy/examples/`) with a
hardened `docker-compose.yml`, and the accessibility / i18n / performance work above.

Start here: [`docs/INSTALL.md`](docs/INSTALL.md) to deploy, [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md)
to use it, then [`docs/MILESTONES.md`](docs/MILESTONES.md), [`docs/gateway.md`](docs/gateway.md),
[`docs/EVALS.md`](docs/EVALS.md), [`docs/DEFAULTS.md`](docs/DEFAULTS.md) and
[`docs/plugin-gateway-protocol.md`](docs/plugin-gateway-protocol.md).

## Confirmed decisions (from the kickoff Q&A)

- **Minecraft / Paper target:** the current **1.21.x** Paper line (`1.21.11-R0.1-SNAPSHOT`), pinned in
  `plugin/gradle.properties` and trivial to bump. (Paper's calendar-versioned `26.x` line requires
  Java 25; this project targets Java 21 — see `docs/DEFAULTS.md`.)
- **Gateway language:** TypeScript + Node (Fastify).
- **Panel:** the real Victus Panel (Laravel 11 + React 16 + Pterodactyl lineage) lives in
  `../victus-panel`. The builder UI ships as a self-contained SPA (React 18/Vite) mounted as a
  server-page tab, so it does **not** fight the panel's React 16 bundle.
- **Gateway hosting:** Docker Compose (gateway + Postgres + Redis + Caddy) on Victus infra.
- **Branding:** real Victus Panel tokens (see `docs/ARCHITECTURE.md` §Branding).

## Architecture in one line

Panel UI → Gateway (holds the DeepSeek key, runs the pipeline, quotas) → outbound **WebSocket**
from the plugin to the gateway (game servers have no inbound ports) → validated Build DSL ops →
tick-budgeted block placement.

## Security non-negotiables

- The DeepSeek API key lives **only** in the gateway (`DEEPSEEK_API_KEY` env or a secrets store).
  Never in the plugin jar, never in the browser, never logged.
- Model output is **never** executed as commands or code — only validated Build DSL ops.
- All user text (chat, signs, books, build names) is treated as untrusted data to resist prompt injection.

## Getting started

```bash
# Plugin (needs JDK 21; Gradle wrapper is committed)
cd plugin && ./gradlew test build        # Windows: gradlew.bat test build

# Gateway (needs Node 22+)
cd gateway && npm ci && npm run dev
cd gateway && npm run eval              # score the 30-prompt eval set (offline scorecard)

# Web UI (needs Node 22+)
cd web && npm ci && npm run dev             # dev server (VITE_USE_MOCK=1 for no gateway)
cd web && npm run build && npm run build:iife   # ESM build + single-file IIFE build
cd web && npm run budget                    # gzip performance-budget gate
```

The panel integration is a patch set, not a package: copy the files in
[`panel-integration/`](panel-integration/README.md) into `../victus-panel` following that directory's
README. The IIFE bundle (`web/dist-iife/`) is what the panel serves and mounts.

The pure-Java core (`plugin/src/main/java/com/victus/builder/{dsl,validator,compiler,generators}`)
has **no Paper dependency** and is covered by unit tests, so it is verifiable without a server.
