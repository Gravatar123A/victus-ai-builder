import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Library (IIFE) build: a single JS file the Victus Panel's React-16 container loads into a host
// <div>. It bundles its own React 18, so it never touches the panel's React 16 global.
//
//   npm run build:iife   →   web/dist-iife/victus-builder-ui.iife.js  (+ .css)
//
// It auto-mounts to the element with id `victus-builder-root` if present, and otherwise exposes
// `window.VictusBuilderUI.mount(el, options)` for the panel container to call.
export default defineConfig({
  plugins: [react()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __BUILD_TARGET__: JSON.stringify('iife'),
  },
  build: {
    outDir: 'dist-iife',
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: true,
    target: 'es2020',
    lib: {
      entry: 'src/mount.tsx',
      name: 'VictusBuilderUI',
      formats: ['iife'],
      fileName: () => 'victus-builder-ui.iife.js',
    },
    rollupOptions: {
      output: {
        // `name` above makes the whole bundle attach to window.VictusBuilderUI.
        inlineDynamicImports: true,
      },
    },
    chunkSizeWarningLimit: 2000,
  },
});
