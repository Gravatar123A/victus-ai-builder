# Accessibility

The Builder UI targets **WCAG 2.1 AA** where the panel's own tokens allow it. This is what is done
today, how to verify it, and the known gaps.

## What's implemented

| Area | Detail |
|------|--------|
| Landmarks | one `<main id="main-content">`; the sidebar and drawer use `<nav aria-label>`, the top bar a `<header>` |
| Skip link | "Skip to main content" is the first focusable element; it appears on focus and jumps to `#main-content` |
| Keyboard | `Ctrl/Cmd-K` opens the command palette; `Esc` closes dialogs; `↑`/`↓`/`Enter` drive the palette list |
| Focus | a visible `:focus-visible` ring on every interactive element, on the accent token |
| Dialogs | `role="dialog"` + `aria-modal="true"` + `aria-label` (command palette, modal); the drawer too |
| Live regions | the toaster is a `role="region" aria-live="polite"`; errors use `role="alert"`; busy overlays are `role="status"` |
| Icon-only buttons | every icon-only control has an `aria-label` (command, theme, close, dismiss, server, navigation) |
| State | the active tab/route uses `aria-current="page"`; the command list uses `role="listbox"`/`option` with `aria-selected` |
| Decorative art | brand/flourish SVGs are `aria-hidden` |
| Reduced motion | Framer Motion reads `useReducedMotion`, and `src/index.css` disables CSS transitions/animations under `prefers-reduced-motion: reduce` |
| Colour | text uses the panel's `--vb-text`/`--vb-text-muted` tokens; interactive states rely on more than colour (borders, spacing, focus ring) |
| Language | `<html lang>` follows the active locale (`src/state/app.tsx`) |

## Verify

```bash
cd web && npm run dev      # VITE_USE_MOCK=1 for no gateway
```

- **Keyboard only:** Tab from the top of the page — the skip link appears first; reach every control
  without a mouse; `Esc` closes the palette and modals.
- **Screen reader:** landmarks are announced; toasts are read politely; dialogs are announced by name.
- **Zoom / reflow:** the layout is responsive down to mobile widths using the drawer nav.
- **Reduced motion:** enable "reduce motion" in the OS and confirm the tab transition and drawer are
  effectively instant.

A browser axe/Lighthouse pass (contrast + names) is a good pre-merge check even though it is not wired
into CI.

## Known gaps

- No automated axe-core run in CI yet (the checks above are manual).
- Some per-feature micro-labels inside heavier tabs are not yet translated — see
  [`I18N.md`](I18N.md) for the migration path (they are English-only text, not missing labels).
- Focus trapping inside the command palette and modal is "focus on open + Esc to close", not a full
  cyclic trap; add `focus-trap` if strict modal trapping is required.
