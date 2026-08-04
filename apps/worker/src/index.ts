import pg from 'pg';
import { createFabricProviderSet } from '@metricgraph/fabric-connector';
import { PostgresScanJobStore } from './job-store.js';
import { ScanWorker } from './worker.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  process.stdout.write(
    'MetricGraph worker running in development fixture mode; no database jobs are claimed.\n',
  );
  setInterval(() => undefined, 60_000);
} else {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 8 });
  const worker = new ScanWorker(
    new PostgresScanJobStore(pool),
    createFabricProviderSet(),
    `worker-${process.pid}`,
  );
  const run = async () => {
    const claimed = await worker.runOnce();
    setTimeout(() => void run(), claimed ? 50 : 2_000);
  };
  void run();
}
