/// <reference types="vite/client" />

/** Injected by the Vite configs (`'spa'` | `'iife'`). */
declare const __BUILD_TARGET__: 'spa' | 'iife';

interface ImportMetaEnv {
  readonly VITE_GATEWAY_URL?: string;
  readonly VITE_PANEL_TOKEN?: string;
  readonly VITE_SERVER_ID?: string;
  readonly VITE_PERMISSIONS?: string;
  readonly VITE_USERNAME?: string;
  readonly VITE_USER_ID?: string;
  readonly VITE_MOCK?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
