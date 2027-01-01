import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The web package loads its worker and .wasm with new URL(..., import.meta.url); Vite's dependency pre-bundling
  // would break those paths, so leave the package out of it.
  optimizeDeps: { exclude: ['@mosinbalsing/tinyasr', '@mosinbalsing/tinyasr-web'] },
  worker: { format: 'es' },
});
