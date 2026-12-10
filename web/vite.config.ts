import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// SPA build for panel-tab embedding (ESM chunks) and standalone hosting.
// For the single-file IIFE consumed by the React-16 panel container, see vite.config.iife.ts.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2020',
    // three.js is large; keep the warning threshold realistic.
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: 5273,
    proxy: {
      // Dev convenience: talk to a local gateway without CORS friction.
      '/api': { target: 'http://localhost:8080', changeOrigin: true },
      '/ws': { target: 'ws://localhost:8080', ws: true },
    },
  },
  define: {
    __BUILD_TARGET__: JSON.stringify('spa'),
  },
});
