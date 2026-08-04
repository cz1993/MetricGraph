import { createApp } from './app.js';

const app = await createApp();
const port = Number(process.env.METRICGRAPH_API_PORT ?? 4310);

try {
  await app.listen({ port, host: '127.0.0.1' });
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
