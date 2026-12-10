# Victus Panel — recon & integration notes

Distilled from a read-only reconnaissance of `../victus-panel` (2026-12-10). These are facts, not
guesses; re-verify if the panel changes.

## What the panel actually is

A heavily forked **Pterodactyl** panel. PHP namespace is still `Pterodactyl\`.

- **Backend:** Laravel 11, PHP 8.2/8.3.
- **Frontend:** React **16.14** + `react-router-dom` **v5** + `easy-peasy` v4 + `tailwindcss` v3
  (+ `twin.macro`, `styled-components` v5), bundled by **webpack 5** (`webpack.config.js`), entry
  `resources/scripts/index.tsx` → `public/assets/bundle.[hash].js`, mounted from
  `resources/views/templates/base/core.blade.php` (`<div id="app">`).
- Auth is **session-cookie** based; the user is injected into `window.PterodactylUser` from
  `resources/views/templates/wrapper.blade.php`. CSRF via `<meta name="csrf-token">`.

## Server tabs — the extension seam

`resources/scripts/routers/routes.ts` is the **single source of truth** for server tabs. The server
array drives both the sidebar and the bottom dock in
`resources/scripts/components/server/ServerLayout.tsx`, and is rendered by
`resources/scripts/routers/ServerRouter.tsx` through `<PermissionRoute>`.

A tab entry looks like:

```ts
{
  path: '/ai-builder',
  permission: 'file.create',      // string | string[] | null
  name: 'AI Builder',
  component: AiBuilderContainer,  // lazy-loaded React component
  icon: SomeHugeIcon,
  featureId: 'ai-builder',        // gate via PanelExtensionService (see below)
  category: 'Automation & AI',
}
```

- Add one entry + one container component; **no router file edits needed**.
- `featureId` is gated by `app/Services/Extensions/PanelExtensionService.php`. That service keeps a
  fixed catalogue of built-in server features (settings key `settings::victus:extensions`) toggled
  per nest/egg/server; admins manage it at `GET/PATCH /admin/extensions`
  (`app/Http/Controllers/Admin/ExtensionController.php`). **We add an `ai-builder` feature here.**
- The server payload carries `visible_features` (`ServerTransformer`) and the SPA reads it via
  `resources/scripts/lib/extensions.ts:featureVisibleForServer()`.

## Permissions

No roles table — access is **server owner + subuser permission strings**. The catalogue is
`app/Models/Permission.php`. Relevant keys for us:

| Builder capability | Panel permission(s) |
|--------------------|---------------------|
| view jobs / preview | `file.read` |
| build / edit | `file.create`, `file.update` |
| undo / rollback | `file.update` (+ backup.* if snapshots use backups) |
| install/update plugin | `file.create` (pull/upload), `file.update` |
| admin / limits | owner, or `root_admin` |

We map panel permissions → builder permissions (view/build/edit/undo/admin) in
`panel-integration/README.md`. `<Can>` and `usePermissions()` already implement wildcard matching
(e.g. `file.*`).

## Plugin install — reuse `files/pull`

`POST /api/client/servers/{uuid}/files/pull` with `{ url, directory, filename, foreground }` makes
**Wings download the JAR server-side** into `/plugins` (see
`resources/scripts/components/server/extensions/pluginInstaller.ts` — the reference flow). This is
how one-click install/update works: the panel pulls the gateway-hosted `VictusBuilder.jar`. For
config we can use `POST /files/write?file=...` (raw body). `GET /files/upload` mints a single-use
signed node URL if we ever need browser uploads.

## Schematic support is net-new

The panel stores worlds as **folders + `.tar.gz` archives only** (`WorldManagementService`,
`WorldImportService`). There is **no `.schem`/schematic reader or writer** anywhere. Therefore
`.schem` import/export lives in the **plugin** (Sponge Schematic format), and the panel just exposes
download links via the generic `/files/download` endpoint.

## The panel's existing AI service (why we build a separate gateway)

`app/Services/Ai/AiService.php` is a chat/control agent, not a builder:

- Providers: `openai`, `anthropic`, `grok`, `openrouter`, `azure_foundry`, generic `custom`, plus
  modes `local` (LocalAI container) and `victus`. **DeepSeek is not first-class.**
- Calls are **synchronous, non-streaming** `Http::post(...)`. There is **no SSE**.
- "Streaming" UX is **cache polling**: `ai_progress:<id>` (steps) + `ai_cancel:<id>`, polled by the
  widget every 1.2s. A 55s wall-clock budget works around Cloudflare's ~100s proxy timeout by
  returning `paused:true` and auto-continuing.
- Tools are parsed from ` ```action ` blocks by regex and executed by
  `AiActionExecutor::execute()` (a big `switch`). ~40 tools (files, power, databases, backups,
  schedules, Modrinth/CurseForge search).
- Settings: `ai_settings` (encrypted `api_key`), provider pool `ai_provider_keys`, logs
  `ai_chat_logs` (has `tokens_used`, `response_ms`). **No usage/cost table, no per-server token
  quotas.**
- ⚠️ `callVictusCloud()` embeds a hard-coded bearer literal in source; and there is no DeepSeek
  provider. Flagging both for the gateway work — the builder does **not** reuse this path.

**Conclusion:** the build pipeline (1M-token context, streaming stage events, parallel section
builders, quotas, cost cap) does not fit this synchronous, timeout-bound chat loop. We build the
standalone **Victus AI Gateway**, and the panel stays the identity/permission/file owner. The
gateway may later reuse `AiSetting`-style encrypted credential storage for the per-server
"bring your own key" option, but it never lives in the panel process.

## Branding tokens (real values)

From `resources/scripts/assets/css/GlobalStylesheet.ts` and `tailwind.config.js`:

| Token | Dark |
|-------|------|
| `--panel-accent` | `#a855f7` (violet) |
| `--panel-accent-soft` | `rgba(168,85,247,0.18)` |
| `--panel-bg-base` | `#08080c` |
| `--panel-bg-elevated` | `rgba(18,17,24,0.72)` |
| `--panel-bg-card` | `rgba(18,17,24,0.84)` |
| `--panel-bg-muted` | `rgba(29,28,36,0.78)` |
| `--panel-border` | `rgba(255,255,255,0.08)` |
| `--panel-border-strong` | `rgba(255,255,255,0.14)` |
| `--panel-text` | `#f5f3ff` |
| `--panel-text-muted` | `rgba(255,255,255,0.56)` |
| font (UI) | `IBM Plex Sans` |
| font (mono) | `IBM Plex Mono` |

Accent options (15): violet `#a855f7`, cyan `#06b6d4`, emerald `#22c55e`, rose `#f43f5e`,
amber `#f59e0b`, blue `#3b82f6`, teal `#14b8a6`, indigo `#6366f1`, fuchsia `#d946ef`,
orange `#f97316`, sky `#0ea5e9`, lime `#84cc16`, red `#ef4444`, slate `#64748b`, mono `#d4d4d8`.
Glassmorphism uses `backdrop-filter: blur(18–24px) saturate(140–150%)`. The Victus wordmark is an
**inline SVG** in `components/NavigationBar.tsx` (no standalone file).

`web/src/theme/victus.css` mirrors these as CSS variables so the SPA matches the panel exactly and
follows `data-panel-accent` / `data-panel-mode`.

## UI delivery decision

Two mount modes, both supported:

1. **Panel tab (preferred):** a thin React-16 container added to `routes.ts` renders a host `<div>`
   and loads our **self-contained IIFE bundle** (`victus-builder-ui.js`), which brings its own React
   18. Multiple React copies coexist because ours never touches the global `React`. Permissions come
   from the existing `ServerContext`/`usePermissions`.
2. **Signed iframe (fallback / standalone):** the panel mints a short-lived signed token; the SPA is
   iframed with `postMessage` handshake. Useful for embedding outside the panel or in the future
   web/app surfaces.

Either way the SPA talks only to the **gateway** REST+WS API (never the DeepSeek key).
