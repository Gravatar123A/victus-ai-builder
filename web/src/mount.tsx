import { createRoot, type Root } from 'react-dom/client';
import { App } from './App';
import { AppProvider } from './state/app';
import type { RuntimeConfig } from './api/client';
import './index.css';

/**
 * IIFE entry for the Victus Panel's React-16 container / signed iframe.
 *
 * The Vite lib build names this bundle `VictusBuilderUI`, so the exports below become
 * `window.VictusBuilderUI.mount(...)` and `window.VictusBuilderUI.unmount(...)`. On load we also
 * auto-mount if a `#victus-builder-root` element exists, so a plain `<script src>` + `<div>` works
 * without writing a line of container code.
 *
 * The bundle ships its own React 18, so it never collides with the panel's React 16 global.
 */
export type MountOptions = Partial<RuntimeConfig>;

const ROOTS = new WeakMap<Element, Root>();

export function mount(target: Element | string, options: MountOptions = {}): void {
  const el = typeof target === 'string' ? document.getElementById(target) : target;
  if (!el) {
    // eslint-disable-next-line no-console
    console.error('[VictusBuilderUI] mount target not found:', target);
    return;
  }
  // Merge into the injected runtime config before React renders (resolveRuntime reads it once).
  window.__VICTUS_BUILDER__ = { ...(window.__VICTUS_BUILDER__ ?? {}), ...options };

  let root = ROOTS.get(el);
  if (!root) {
    root = createRoot(el);
    ROOTS.set(el, root);
  }
  root.render(
    <AppProvider>
      <App />
    </AppProvider>,
  );
}

export function unmount(target: Element | string): void {
  const el = typeof target === 'string' ? document.getElementById(target) : target;
  if (!el) return;
  const root = ROOTS.get(el);
  if (root) {
    root.unmount();
    ROOTS.delete(el);
  }
}

// Expose a helper the panel container can call to feed a newly-minted panel token (e.g. after a
// refresh) without re-mounting: `VictusBuilderUI.setToken('…')`.
export function setToken(token: string): void {
  window.__VICTUS_BUILDER__ = { ...(window.__VICTUS_BUILDER__ ?? {}), token };
}

// Auto-mount when the host page already provides the root element.
if (typeof document !== 'undefined') {
  const auto = () => {
    if (document.getElementById('victus-builder-root')) {
      mount('victus-builder-root');
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', auto, { once: true });
  } else {
    auto();
  }
}
