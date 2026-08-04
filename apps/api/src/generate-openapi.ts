import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const app = await createApp();
await app.ready();
const outputDirectory = fileURLToPath(new URL('../../../docs/api/', import.meta.url));
await mkdir(outputDirectory, { recursive: true });
await writeFile(
  new URL('openapi.json', `file://${outputDirectory}/`),
  `${JSON.stringify(app.swagger(), null, 2)}\n`,
  'utf8',
);
await app.close();
