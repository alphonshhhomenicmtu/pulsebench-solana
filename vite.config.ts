import { defineConfig } from 'vite';

// Relative base so the build works on GitHub Pages under /pulsebench-solana/.
export default defineConfig({
  root: '.',
  base: './',
  publicDir: 'web/public',
  define: {
    global: 'globalThis',
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
