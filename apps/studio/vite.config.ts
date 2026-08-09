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
  },
});
