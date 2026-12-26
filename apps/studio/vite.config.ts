import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const staticDemo = process.env.VITE_METRICGRAPH_STATIC_DEMO === 'true';
const demoUrl = 'https://cz1993.github.io/MetricGraph/';

export default defineConfig({
  base: process.env.VITE_METRICGRAPH_BASE ?? '/',
  plugins: [
    react(),
    staticDemo && {
      name: 'metricgraph-pages-preview',
      transformIndexHtml() {
        const metadata = {
          'og:type': 'website',
          'og:title': 'MetricGraph · Trace Net Revenue in Power BI',
          'og:description':
            'See why Finance and Sales disagree. Trace the rebate calculation from invoices to Power BI visuals in the Wide World Importers demo.',
          'og:url': demoUrl,
          'og:image': demoUrl + 'demo-data/metricgraph.png',
          'og:image:alt': 'MetricGraph diagram of Net Revenue inputs and Power BI visuals',
        };
        return [
          ...Object.entries(metadata).map(([property, content]) => ({
            tag: 'meta',
            attrs: { property, content },
          })),
          { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        ];
      },
    },
  ],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:' + Number(process.env.METRICGRAPH_API_PORT ?? 4310),
    },
  },
  build: {
    sourcemap: true,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        ...(staticDemo ? {} : { redirect: resolve(import.meta.dirname, 'redirect.html') }),
      },
    },
  },
});
