# Performance budget

The web bundle is measured in **gzip KiB** and gated by `web/perf-budget.json`. The check fails when
the largest artifact for a rule exceeds its limit, or when a rule matches no file at all (so a renamed
chunk never silently stops being checked).

## Run it

```bash
cd web
npm run build && npm run build:iife
npm run budget          # table + exit 1 when over budget; --json for machine output
npm run verify          # typecheck + both builds + budget
```

`evaluateBudget(rules, sizes)` is exported from `web/scripts/check-budget.mjs`, so CI can reuse the
logic without the filesystem.

## Budgets and current sizes

| Artifact | Limit | Current (gzip) |
|----------|-------|----------------|
| SPA JavaScript (`dist/assets/*.js`) | 300 KiB | ~241 KiB |
| SPA CSS (`dist/assets/*.css`) | 15 KiB | ~6.2 KiB |
| SPA HTML (`dist/index.html`) | 2 KiB | ~0.4 KiB |
| IIFE bundle (`dist-iife/*.iife.js`) | 300 KiB | ~241 KiB |
| IIFE CSS (`dist-iife/*.css`) | 15 KiB | ~6.2 KiB |

The limits sit ~20% above the measured values, which is headroom for small feature work without
letting a regression (or a duplicated dependency) slip through. Raise a limit only with a note in the
PR explaining the increase.

## What drives the size

- **three.js** dominates the JavaScript (the 3D voxel preview and region picker). It is a first-load
  cost today; a future win is to lazy-load the `features/preview/*` modules behind `React.lazy` so the
  3D engine is only fetched when a preview is opened. The build already warns above 1200 KiB
  uncompressed (`chunkSizeWarningLimit`), so a split would show up immediately.
- Framer Motion and lucide-react are small by comparison; icons are imported per-name.
- The IIFE build inlines everything into one file (needed for the panel's React-16 container), so it
  tracks the SPA size closely.

## Other budgets

- **Plugin TPS**: `execution.tickBudgetMs` (default 25) and `execution.blocksPerTick` (400) cap the
  placer; the auto-throttle backs off on a TPS drop. See `plugin/src/main/resources/config.yml`.
- **Gateway**: per-server and global concurrency limits (`MAX_CONCURRENT_*`) bound how many jobs can
  run at once; rate limits (`RATE_LIMIT_RPM`) and the monthly cost cap bound spend. See
  [`docs/gateway.md`](gateway.md).
