# Architecture

```
┌───────────────────────────────┐        ┌──────────────────────────────────────────┐
│  Victus Panel (Laravel 11)     │        │  Victus AI Gateway (TS / Fastify)         │
│  ─ server page "AI Builder"    │  REST  │  ─ holds DEEPSEEK_API_KEY (only here)     │
│    tab → React 18/Vite SPA     │◀──────▶│  ─ auth: panel user + per-server token    │
│  ─ permissions, file API,      │   WS   │  ─ pipeline: intent → plan → sections →    │
│    plugin install              │        │    validate → compile → preview → verify  │
└───────────────────────────────┘        │  ─ quotas, cost cap, audit, kill switch   │
                                         │  ─ Postgres (jobs/usage) + Redis (events)  │
                                         └───────────────▲──────────────────────────┘
                                                         │ outbound WebSocket (no inbound ports)
                                                         │ per-server token, rotatable
                                         ┌───────────────┴──────────────────────────┐
                                         │  Paper plugin "VictusBuilder" (Java 21)   │
                                         │  ─ DSL validator + compiler (pure Java)   │
                                         │  ─ tick-budgeted executor, undo journal   │
                                         │  ─ ghost preview, /vbuild, boss bar        │
                                         └───────────────────────────────────────────┘
                                                         │ validated DSL ops only
                                                    ┌────▼────┐
                                                    │ World   │
                                                    └─────────┘
```

## 1. Paper plugin — `VictusBuilder`

- **Java 21**, Gradle, Paper API (`paperApiVersion` in `gradle.properties`, one-line bump).
- **Pure-Java core** (`dsl`, `validator`, `compiler`, `generators`) has **no Paper dependency** and
  is unit tested offline. The Paper layer (`executor`, `preview`, `commands`) depends on the core,
  never the reverse.
- **Soft-depends** on WorldEdit/FAWE (region ops + `.schem`) and WorldGuard/claims (protected-region
  checks). Works standalone with its own async, tick-budgeted, chunk-aware block placer.
- Folia-aware where feasible: the executor schedules work per-region when running on Folia and
  falls back to the main-thread scheduler otherwise.

## 2. Gateway — `Victus AI Gateway`

- Fastify + TypeScript. Postgres for durable state (jobs, plans, usage, audit), Redis for live
  fan-out and rate-limit counters, Caddy for TLS/reverse proxy.
- **Only** place the DeepSeek key lives. OpenAI-compatible Chat Completions against
  `https://api.deepseek.com`.
- The plugin dials **out**; the gateway never needs an inbound port on a game server.
- Pipeline stages emit events over the same socket; the panel UI subscribes through the gateway.

## 3. Panel + web UI

- Standalone SPA (React 18 + Vite + Tailwind + Framer Motion + three.js) built to a static bundle,
  then mounted on the panel's server page as a tab, **or** embedded by iframe with signed
  short-lived tokens. Keeping it out of the panel's webpack avoids a React 16/18 collision.
- The panel owns identity and permissions; the gateway trusts short-lived tokens minted by the panel
  and verifies the per-server token for plugin connections.

## Branding (from the real Victus Panel)

Theming is driven by the panel's real tokens so the SPA matches exactly. Tokens are surfaced to the
SPA as CSS custom properties and mirrored in `web/src/theme/victus.css`, so the UI inherits the user's
accent + light/dark choice via `data-vb-mode` / `data-vb-accent` on `<html>`. If a token changes in
the panel, it changes in that one mapping (and the table in `docs/panel-notes.md`).

## Data flow for one build

1. User prompt (untrusted) → gateway.
2. Intent router classifies (new/modify/replace/delete/decorate/terraform/repair/explain).
3. Planner model returns a **spec** (bounds, style, palette, sections with dependencies).
4. Section builders (parallel, bounded) return Build DSL ops per section, each given the shared
   **style bible** so pieces align.
5. Validator rejects/auto-fixes; errors are fed back to the model.
6. Compiler dedupes → optimized op list + material counts + **cost estimate shown to the user**.
7. Preview: in-game ghost + 3D voxel preview in the UI → user confirms.
8. Executor places in batches, streaming progress, crash-safe journal, pause/resume/cancel.
9. Verify: scan result → critic passes → up to N auto-fix iterations.
10. Every job stores a compressed before-snapshot for undo/redo, keyed by job id.
