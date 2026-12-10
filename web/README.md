# Victus Builder UI

The React 18 + Vite single-page app that drives Victus AI Builder from the **Victus Panel**. It is
mounted as a server-page tab (and embeddable by signed short-lived iframe) so it never collides with
the panel's React 16 bundle.

> **Status:** complete for **Milestone 6** (typecheck, both builds and the gzip budget green). Edit
> mode is live: the Edit tab scans a region and dispatches targeted edits, and the History tab's
> Undo/Redo buttons reach the plugin through the gateway. The UI ships i18n scaffolding and an
> accessibility pass (see [`../docs/I18N.md`](../docs/I18N.md), [`../docs/ACCESSIBILITY.md`](../docs/ACCESSIBILITY.md)).

Stack: React 18, TypeScript, Tailwind (Victus tokens), Framer Motion, three.js. Dark glassmorphism
with accent glow; light/dark/custom themes; accessible; `Ctrl+K` command palette.

## Two builds, one codebase

| Command | Config | Output | Used by |
|---------|--------|--------|---------|
| `npm run build` | `vite.config.ts` | `dist/` (ESM, hashed assets) | standalone hosting, e2e |
| `npm run build:iife` | `vite.config.iife.ts` | `dist-iife/victus-builder-ui.iife.js` + `dist-iife/style.css` | the panel tab container / iframe |
| `npm run dev` | `vite.config.ts` | dev server | local UI work (`VITE_USE_MOCK=1` for no gateway) |
| `npm run budget` | `perf-budget.json` | gzip budget report | CI gate after a build |
| `npm run verify` | — | typecheck + both builds + budget | pre-merge check |
| `npm run typecheck` | — | — | CI gate |

The IIFE build exposes `window.VictusBuilderUI` with `mount(target, options)`, `unmount(target)` and
`setToken(token)`, and auto-mounts `#victus-builder-root` when it exists (see `src/mount.tsx`). It
ships its own React 18, so loading it inside the panel's React 16 document is safe — it never touches
the shared `React` global.

## Runtime configuration

The host injects a small object before/after the bundle loads; both paths merge into
`window.__VICTUS_BUILDER__`:

```ts
window.__VICTUS_BUILDER__ = {
  gatewayUrl: 'https://ai-builder.victus.example',
  token: '<panel-minted gateway JWT>',
  serverId: '<panel server uuid>',
  permissions: ['view', 'build'],   // mapped builder perms (see panel-integration/PermissionMapping.md)
  username: 'Steve',
  userId: '12',
  isRootAdmin: false,
};
```

Precedence: explicit `mount()` options → `window.__VICTUS_BUILDER__` → `VITE_*` env (see
`.env.example`) → built-in defaults. There are **no secrets in this app** — the DeepSeek key lives
only in the gateway.

## Layout of `src/`

```
src/
  App.tsx                 # tab shell (internal state, NOT react-router — the panel owns the URL)
  main.tsx                # standalone (ESM) entry
  mount.tsx               # IIFE entry: window.VictusBuilderUI + auto-mount
  theme/                  # token mirroring (theme.ts) + victim.css variables
  i18n/                   # typed translator (t) + en dictionary + useT/useLocale hooks
  api/                    # gateway REST client, WS client, types, mock, hooks
  state/app.tsx           # context: session, theme, jobs, toasts, can() helper
  lib/                    # cn, format, palette, diff, preview, presets
  components/             # ui primitives, layout, toaster, CommandPalette
  features/
    nav.ts                # tab registry
    build/BuildTab.tsx    # prompt → streaming pipeline → preview → apply
    jobs/JobsTab.tsx      # queue/progress/cancel; stop-all
    history/HistoryTab.tsx# timeline diff + panel Undo/Redo dispatch
    library/LibraryTab.tsx# saved builds / presets / .schem import-export
    edit/EditTab.tsx      # region scan + targeted edit, and a two-plan voxel diff
    settings/SettingsTab  # plugin config, quotas, usage charts
    logs/LogsTab.tsx      # live log stream
    pipeline/StageTimeline# streaming stage timeline
    preview/Preview3D, RegionPicker  # three.js voxel preview + top-down region picker
```

## Theming

Themes are CSS variables (`src/theme/victus.css`) that **mirror the panel's `--panel-*` tokens**, so
the SPA inherits the user's accent + light/dark choice. The host sets `data-vb-mode` and
`data-vb-accent` on `<html>` (see `panel-integration/AiBuilderContainer.tsx`). Accent names match the
panel's 15 presets (violet, cyan, emerald, …). `bg`/`line`/`content` tokens are `rgb(var(--vb-*))`
triplets so Tailwind opacity modifiers (`bg-bg-muted/60`) work.

## Develop

```bash
cd web
npm install
npm run dev          # http://localhost:5173
VITE_USE_MOCK=1 npm run dev   # no gateway required (built-in mock fixtures)
npm run typecheck
npm run build && npm run build:iife
npm run budget       # gzip performance-budget gate (after a build)
```

## Internationalisation, accessibility & performance

- **i18n** — a dependency-free, typed translator: keys are a union of the English dictionary's keys,
  so a typo is a compile error. `useApp().t` / `useT()` translate; `LOCALES` drives the Settings
  language selector. Add a locale by copying `src/i18n/en.ts`. Details: [`../docs/I18N.md`](../docs/I18N.md).
- **Accessibility** — skip link, single `<main>` landmark, `aria-current` on nav, labelled icon-only
  buttons, `aria-modal` dialogs, polite/alert live regions for toasts, `prefers-reduced-motion`
  support, visible focus ring. Details: [`../docs/ACCESSIBILITY.md`](../docs/ACCESSIBILITY.md).
- **Performance** — `perf-budget.json` caps the gzip size of each built artifact; `npm run budget`
  fails over budget or when a chunk rename stops matching. Details: [`../docs/PERFORMANCE.md`](../docs/PERFORMANCE.md).

## Gateway API surface used

The client is hand-written against the gateway's real routes (see
[`../spec/openapi.yaml`](../spec/openapi.yaml)). It uses only endpoints that exist; anything not yet
implemented (edit dispatch, undo/redo) is visibly gated. Cross-cutting notes live in
[`../docs/gateway.md`](../docs/gateway.md).
