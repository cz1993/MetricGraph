import { pathToFileURL } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createDemoReader, createLiveReader, createMetadataServer } from './server.js';

export function readMode(args: string[]): 'demo' | 'live' {
  if (args.length !== 1 || !['--demo', '--live'].includes(args[0]!))
    throw new Error('Run MetricGraph MCP with exactly one mode, --demo or --live.');
  return args[0] === '--demo' ? 'demo' : 'live';
}

export async function main(args: string[] = process.argv.slice(2)) {
  const mode = readMode(args);
  const reader =
    mode === 'live'
      ? createLiveReader(process.env)
      : createDemoReader(
          (await import('@metricgraph/test-fixtures')).wwiModels.find(
            (m) => m.modelId === 'wwi-finance',
          )!,
        );
  const server = createMetadataServer(reader);
  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    process.stderr.write(
      'MetricGraph MCP could not start. Check its mode and local configuration.\n',
    );
    process.exitCode = 1;
  });
}
