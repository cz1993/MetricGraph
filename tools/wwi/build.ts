import { copyFile, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import type { WwiSummary } from '@metricgraph/contracts';
import { buildModels, digest } from '../../packages/test-fixtures/src/wwi/models.js';
import { writePowerBi } from './powerbi.js';

const offline = process.argv.includes('--offline');
execFileSync('python3', ['tools/wwi/pipeline.py', ...(offline ? ['--offline'] : [])], {
  stdio: 'inherit',
});
const project = resolve('artifacts/wwi/PowerBI');
const target = resolve('packages/test-fixtures/src/wwi/snapshot.json');
const data = JSON.parse(await readFile('artifacts/wwi/pipeline.json', 'utf8')) as WwiSummary;
const previous = await readFile(target, 'utf8').catch((err: NodeJS.ErrnoException) => {
  if (err.code === 'ENOENT') return '';
  throw err;
});
// Preserve the capture time when rebuilding byte-identical evidence.
const fingerprint = digest(JSON.stringify([data, buildModels(data, '2000-01-01T00:00:00.000Z')]));
const prior = previous
  ? (JSON.parse(previous) as { fingerprint: string; observedAt: string })
  : null;
const observedAt = prior?.fingerprint === fingerprint ? prior.observedAt : new Date().toISOString();
const proposed = buildModels(data, observedAt);
const projects = await writePowerBi(project, proposed, {
  validateOfficialSchemas: !offline,
});
const reports = projects.map((m) => m.reports);
const models = buildModels(data, observedAt, reports);
await writeFile(resolve(project, 'lineage.json'), JSON.stringify(models, null, 2) + '\n');
await copyFile('tools/wwi/LICENSE-WWI.txt', resolve(project, 'LICENSE-WWI.txt'));
// Package only current build outputs. Local Desktop settings and older projects
// can coexist in this directory and must never be swept into a shareable ZIP.
const manifestPath = resolve(project, 'powerbi-manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
  files: { path: string; sha256: string }[];
};
const files: Record<string, Uint8Array> = {};
for (const item of manifest.files) {
  const bytes = await readFile(resolve(project, item.path));
  if (createHash('sha256').update(bytes).digest('hex') !== item.sha256)
    throw new Error('Project file changed: ' + item.path);
  files[item.path] = bytes;
}
for (const path of [
  'LICENSE-WWI.txt',
  'POWER-BI-README.md',
  'lineage.json',
  ...Object.keys(data.tables).map((t) => 'data/' + t + '.csv'),
]) {
  const bytes = await readFile(resolve(project, path));
  files[path] = bytes;
  manifest.files.push({ path, sha256: createHash('sha256').update(bytes).digest('hex') });
}
const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
await writeFile(manifestPath, manifestBytes);
files['powerbi-manifest.json'] = manifestBytes;
const archive = resolve('artifacts/wwi/MetricGraph-WWI-PowerBI.zip');
await writeFile(archive + '.new', zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) }));
await rename(archive + '.new', archive);
const snapshot = JSON.stringify({ fingerprint, observedAt, data, reports }) + '\n';
if (process.argv.includes('--check')) {
  if (previous !== snapshot) throw new Error('Stale WWI snapshot. Run npm run wwi:build.');
} else if (previous !== snapshot) {
  await writeFile(target + '.new', snapshot);
  await rename(target + '.new', target);
}
for (const m of models)
  console.log(
    m.name,
    m.measures.length,
    'measures,',
    m.reports.flatMap((r) => r.visuals).length,
    'PBIR visuals',
  );
