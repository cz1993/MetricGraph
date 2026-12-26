import { mcpResponseSchemas } from '@metricgraph/contracts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { wwiModels } from '@metricgraph/test-fixtures';
import { vi } from 'vitest';
import { readMode } from './index.js';
import { createDemoReader, createLiveReader, createMetadataServer } from './server.js';
import { metadataError, readMetadata, toolNames } from './read.js';

const finance = wwiModels.find((m) => m.modelId === 'wwi-finance')!;
const net = finance.measures.find((m) => m.name === 'Net Revenue')!;
const environment = {
  METRICGRAPH_MCP_ORIGIN: 'https://metricgraph.example',
  METRICGRAPH_MCP_GRANT: 'a'.repeat(43),
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const listResult = () => readMetadata(finance, 'list_measures', { search: 'Net Revenue' });

describe('read-only metadata allowlist', () => {
  it('reads visible names, dependency metadata and actual PBIR visual fields', () => {
    const list = mcpResponseSchemas.list_measures.parse(listResult());
    expect(list.measures).toContainEqual({ id: net.id, name: 'Net Revenue', table: net.tableName });
    expect(list.dataTrust).toBe('UNTRUSTED_METADATA');
    const trace = mcpResponseSchemas.trace_measure.parse(
      readMetadata(finance, 'trace_measure', { measureId: net.id }),
    );
    expect(trace.measure.id).toBe(net.id);
    expect(trace.upstream.measures.length + trace.upstream.columns.length).toBeGreaterThan(0);
    const reports = mcpResponseSchemas.report_usage.parse(
      readMetadata(finance, 'report_usage', { measureId: net.id }),
    );
    expect(reports.reports.length).toBeGreaterThan(0);
    expect(reports.reports[0]!.visuals[0]!.fields.some((f) => f.role)).toBe(true);
  });

  it('omits hidden fields, connection details, expressions, descriptions, amounts and actor data', () => {
    const model = structuredClone(finance);
    model.assets = [
      {
        id: 'secret-source',
        kind: 'Source',
        name: 'PRIVATE_SERVER',
        connector: 'SECRET_CONNECTION',
        upstream: [],
      },
    ];
    model.sources = [{ id: 'secret-source', name: 'PRIVATE_DATABASE' }];
    model.gaps = ['PRIVATE_GAP'];
    model.measures[0]!.expression = 'PRIVATE_DAX';
    model.measures[0]!.description = 'PRIVATE_DESCRIPTION';
    model.measures.push({
      ...model.measures[0]!,
      id: 'hidden-measure',
      name: 'HIDDEN_MEASURE',
      hidden: true,
    });
    model.dimensions.push({
      ...model.dimensions[0]!,
      id: 'hidden-column',
      columnName: 'HIDDEN_COLUMN',
      hidden: true,
    });
    model.reports[0]!.visuals[0]!.fields.push({
      kind: 'MEASURE',
      fieldId: 'hidden-measure',
      role: 'Data',
    });
    const outputs = JSON.stringify([
      readMetadata(model, 'list_measures', {}),
      readMetadata(model, 'trace_measure', { measureId: net.id }),
      readMetadata(model, 'report_usage', { measureId: net.id }),
    ]);
    for (const secret of [
      'PRIVATE_SERVER',
      'SECRET_CONNECTION',
      'PRIVATE_DATABASE',
      'PRIVATE_GAP',
      'PRIVATE_DAX',
      'PRIVATE_DESCRIPTION',
      'HIDDEN_MEASURE',
      'HIDDEN_COLUMN',
    ])
      expect(outputs).not.toContain(secret);
    for (const forbidden of [
      'expression',
      'description',
      'sourceId',
      'connector',
      'workspaceId',
      'amount',
      'rows',
      'actor',
    ])
      expect(outputs).not.toContain('"' + forbidden + '"');
    expect(() => readMetadata(model, 'trace_measure', { measureId: 'hidden-measure' })).toThrow(
      metadataError,
    );
  });

  it('denies stale evidence, unknown tools, oversized input and every scope override', () => {
    expect(() => readMetadata({ ...finance, stale: true }, 'list_measures', {})).toThrow(
      metadataError,
    );
    for (const [tool, args] of [
      ['execute_query', {}],
      ['list_measures', { search: 'x'.repeat(101) }],
      ['list_measures', { modelId: 'another' }],
      ['trace_measure', {}],
      ['trace_measure', { measureId: net.id, scopeId: 'another' }],
      ['report_usage', { measureId: net.id, token: 'SECRET' }],
      ['list_measures', null],
    ] as [string, unknown][])
      expect(() => readMetadata(finance, tool, args)).toThrow(metadataError);
  });
});

describe('live metadata transport', () => {
  it('posts only the grant and strict tool arguments to the fixed HTTPS origin', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ result: listResult() }));
    const result = await createLiveReader(environment, fetchMock)('list_measures', {
      search: 'Net Revenue',
    });
    expect(result).toEqual(listResult());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://metricgraph.example/api/v1/mcp/read');
    expect(options).toMatchObject({
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-metricgraph-mcp-grant': environment.METRICGRAPH_MCP_GRANT,
      },
      body: JSON.stringify({ tool: 'list_measures', arguments: { search: 'Net Revenue' } }),
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.stringify(options)).not.toContain('Authorization');
    await expect(
      createLiveReader(environment, fetchMock)('list_measures', { scopeId: 'override' }),
    ).rejects.toThrow(metadataError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects missing credentials, credentials in URLs, paths and non-HTTPS origins', () => {
    for (const config of [
      {},
      { ...environment, METRICGRAPH_MCP_GRANT: '' },
      { ...environment, METRICGRAPH_MCP_GRANT: 'Bearer secret' },
      { ...environment, METRICGRAPH_MCP_ORIGIN: 'http://metricgraph.example' },
      { ...environment, METRICGRAPH_MCP_ORIGIN: 'https://user:secret@metricgraph.example' },
      { ...environment, METRICGRAPH_MCP_ORIGIN: 'https://metricgraph.example/path' },
      { ...environment, METRICGRAPH_MCP_ORIGIN: 'https://metricgraph.example/' },
    ])
      expect(() => createLiveReader(config)).toThrow('configuration is invalid');
  });

  it('fails closed on denial, redirect, oversized, malformed and unexpected metadata responses', async () => {
    const allowed = listResult() as Record<string, unknown>;
    const responses = [
      json({ result: allowed, secret: 'PRIVATE' }),
      json({ result: { ...allowed, expression: 'PRIVATE' } }),
      json({ message: 'PRIVATE' }, 401),
      json({ message: 'PRIVATE' }, 403),
      new Response('PRIVATE', { status: 302, headers: { location: 'https://other.example' } }),
      new Response('bad json', { headers: { 'content-type': 'application/json' } }),
      new Response('x'.repeat(256_001), { headers: { 'content-type': 'application/json' } }),
      new Response('{}', {
        headers: { 'content-type': 'application/json', 'content-length': '256001' },
      }),
      new Response(JSON.stringify({ result: allowed }), {
        headers: { 'content-type': 'text/plain' },
      }),
    ];
    for (const response of responses) {
      const read = createLiveReader(environment, vi.fn<typeof fetch>().mockResolvedValue(response));
      await expect(read('list_measures', {})).rejects.toThrow(metadataError);
    }
    const read = createLiveReader(
      environment,
      vi.fn<typeof fetch>().mockRejectedValue(new Error('PRIVATE upstream credentials')),
    );
    await expect(read('list_measures', {})).rejects.toThrow(metadataError);
  });
});

describe('MCP SDK protocol', () => {
  it('initializes, advertises exactly three read-only tools, reads metadata and denies overrides', async () => {
    const server = createMetadataServer(createDemoReader(finance));
    const client = new Client({ name: 'offline-protocol-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name)).toEqual([...toolNames]);
      expect(
        tools.tools.every(
          (t) => t.annotations?.readOnlyHint && t.inputSchema.additionalProperties === false,
        ),
      ).toBe(true);
      for (const name of toolNames) {
        const result = await client.callTool({
          name,
          arguments: name === 'list_measures' ? { search: 'Net Revenue' } : { measureId: net.id },
        });
        expect(result.isError).not.toBe(true);
        expect(result.structuredContent).toMatchObject({
          dataTrust: 'UNTRUSTED_METADATA',
          model: { id: finance.modelId },
        });
      }
      const denied = await client.callTool({
        name: 'trace_measure',
        arguments: { measureId: net.id, scopeId: 'other' },
      });
      expect(denied.isError).toBe(true);
      const unknown = await client.callTool({
        name: 'execute_query',
        arguments: { sql: 'select *' },
      });
      expect(unknown.isError).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('returns a generic tool failure when a live grant is denied', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(json({ error: 'PRIVATE_SECRET' }, 403));
    const server = createMetadataServer(createLiveReader(environment, fetchMock));
    const client = new Client({ name: 'offline-denial-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const result = await client.callTool({ name: 'list_measures', arguments: {} });
      expect(result).toMatchObject({
        isError: true,
        content: [{ type: 'text', text: metadataError }],
      });
      expect(JSON.stringify(result)).not.toContain('PRIVATE_SECRET');
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('runs the real stdio CLI with only local demo data and ignores live environment values', async () => {
    const client = new Client({ name: 'stdio-test', version: '1' });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'tools/mcp/index.ts', '--demo'],
      env: { METRICGRAPH_MCP_ORIGIN: 'http://invalid.example', METRICGRAPH_MCP_GRANT: 'invalid' },
      stderr: 'pipe',
    });
    let errors = '';
    transport.stderr?.on('data', (chunk: Buffer) => {
      errors += chunk.toString('utf8');
    });
    await client.connect(transport);
    try {
      const result = await client.callTool({
        name: 'list_measures',
        arguments: { search: 'Net Revenue' },
      });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({ model: { id: 'wwi-finance' } });
      expect(errors).toBe('');
    } finally {
      await client.close();
    }
  });

  it('requires an explicit mode and rejects command-line secrets or scope settings', () => {
    expect(readMode(['--demo'])).toBe('demo');
    expect(readMode(['--live'])).toBe('live');
    for (const args of [
      [],
      ['--demo', '--live'],
      ['--live', '--grant', 'secret'],
      ['--demo', '--origin', 'https://other.example'],
    ])
      expect(() => readMode(args)).toThrow('exactly one mode');
  });
});
