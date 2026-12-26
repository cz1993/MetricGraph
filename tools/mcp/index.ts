import { pathToFileURL } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { governanceEvidence, type ToolName } from './read.js';
import { createDemoReader, createLiveReader, createMetadataServer } from './server.js';

export function readMode(args: string[]): 'demo' | 'live' {
  if (args.length !== 1 || !['--demo', '--live'].includes(args[0]!))
    throw new Error('Run MetricGraph MCP with exactly one mode, --demo or --live.');
  return args[0] === '--demo' ? 'demo' : 'live';
}

export async function main(args: string[] = process.argv.slice(2)) {
  const mode = readMode(args);
  let reader;
  if (mode === 'live') reader = createLiveReader(process.env);
  else {
    const { wwiModels, wwiRegistry } = await import('@metricgraph/test-fixtures');
    const model = wwiModels.find((m) => m.modelId === 'wwi-finance')!;
    const peer = wwiModels.find((m) => m.modelId === 'wwi-sales')!;
    reader = async (tool: ToolName, args: unknown) => {
      const input = args as { measureId?: string };
      const governance =
        tool === 'mg_get_governance_evidence' && input?.measureId
          ? governanceEvidence(model, input.measureId, { ...wwiRegistry, bindingReviews: [] })
          : undefined;
      return createDemoReader(model, { comparison: peer, ...(governance ? { governance } : {}) })(
        tool,
        args,
      );
    };
  }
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
