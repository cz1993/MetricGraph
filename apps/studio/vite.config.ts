import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.VITE_METRICGRAPH_BASE ?? '/',
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:4310',
    },
  },
  build: {
    sourcemap: true,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        ...(process.env.VITE_METRICGRAPH_STATIC_DEMO === 'true'
          ? {}
          : { redirect: resolve(import.meta.dirname, 'redirect.html') }),
      },
    },
  },
});
