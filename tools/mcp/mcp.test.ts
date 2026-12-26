import { mcpResponseSchemas, type BindingReview } from '@metricgraph/contracts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { wwiModels, wwiRegistry } from '@metricgraph/test-fixtures';
import { vi } from 'vitest';
import { readMode } from './index.js';
import { createDemoReader, createLiveReader, createMetadataServer } from './server.js';
import {
  metadataError,
  previewArguments,
  readMetadata,
  toolNames,
  governanceEvidence,
} from './read.js';

const finance = wwiModels.find((m) => m.modelId === 'wwi-finance')!;
const sales = wwiModels.find((m) => m.modelId === 'wwi-sales')!;
const net = finance.measures.find((m) => m.name === 'Net Revenue')!;
const environment = {
  METRICGRAPH_MCP_ORIGIN: 'https://metricgraph.example',
  METRICGRAPH_MCP_GRANT: 'a'.repeat(43),
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const listResult = () => readMetadata(finance, 'mg_resolve_metric', { search: 'Net Revenue' });

describe('read-only metadata allowlist', () => {
  it('reads visible names, dependency metadata and actual PBIR visual fields', () => {
    const list = mcpResponseSchemas.mg_resolve_metric.parse(listResult());
    expect(list.measures).toContainEqual({ id: net.id, name: 'Net Revenue', table: net.tableName });
    expect(list.dataTrust).toBe('UNTRUSTED_METADATA');
    const trace = mcpResponseSchemas.mg_trace_business_lineage.parse(
      readMetadata(finance, 'mg_trace_business_lineage', { measureId: net.id }),
    );
    expect(trace.measure.id).toBe(net.id);
    expect(trace.upstream.measures.length + trace.upstream.columns.length).toBeGreaterThan(0);
    const reports = mcpResponseSchemas.mg_assess_change_impact.parse(
      readMetadata(finance, 'mg_assess_change_impact', { measureId: net.id }),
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
      readMetadata(model, 'mg_resolve_metric', { search: 'Revenue' }),
      readMetadata(model, 'mg_trace_business_lineage', { measureId: net.id }),
      readMetadata(model, 'mg_assess_change_impact', { measureId: net.id }),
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
    expect(() =>
      readMetadata(model, 'mg_trace_business_lineage', { measureId: 'hidden-measure' }),
    ).toThrow(metadataError);
  });

  it('denies stale evidence, unknown tools, oversized input and every scope override', () => {
    expect(() =>
      readMetadata({ ...finance, stale: true }, 'mg_resolve_metric', { search: 'Revenue' }),
    ).toThrow(metadataError);
    for (const [tool, args] of [
      ['execute_query', {}],
      ['mg_resolve_metric', { search: 'x'.repeat(101) }],
      ['mg_resolve_metric', { modelId: 'another' }],
      ['mg_trace_business_lineage', {}],
      ['mg_trace_business_lineage', { measureId: net.id, scopeId: 'another' }],
      ['mg_assess_change_impact', { measureId: net.id, token: 'SECRET' }],
      ['mg_resolve_metric', null],
    ] as [string, unknown][])
      expect(() => readMetadata(finance, tool, args)).toThrow(metadataError);
  });
});

describe('live metadata transport', () => {
  it('posts only the grant and strict tool arguments to the fixed HTTPS origin', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ result: listResult() }));
    const result = await createLiveReader(environment, fetchMock)('mg_resolve_metric', {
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
      body: JSON.stringify({ tool: 'mg_resolve_metric', arguments: { search: 'Net Revenue' } }),
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.stringify(options)).not.toContain('Authorization');
    await expect(
      createLiveReader(environment, fetchMock)('mg_resolve_metric', { scopeId: 'override' }),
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
      await expect(read('mg_resolve_metric', { search: 'Revenue' })).rejects.toThrow(metadataError);
    }
    const read = createLiveReader(
      environment,
      vi.fn<typeof fetch>().mockRejectedValue(new Error('PRIVATE upstream credentials')),
    );
    await expect(read('mg_resolve_metric', { search: 'Revenue' })).rejects.toThrow(metadataError);
  });
});

describe('MCP SDK protocol', () => {
  it('initializes, advertises exactly eight read-only tools, reads metadata and denies overrides', async () => {
    const server = createMetadataServer(createDemoReader(finance, { comparison: sales }));
    const client = new Client({ name: 'offline-protocol-test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name)).toEqual([
        'mg_resolve_metric',
        'mg_compare_definitions',
        'mg_explain_variance',
        'mg_trace_business_lineage',
        'mg_assess_change_impact',
        'mg_detect_definition_drift',
        'mg_get_governance_evidence',
        'mg_get_evidence_graph',
      ]);
      expect(
        tools.tools.every(
          (t) => t.annotations?.readOnlyHint && t.inputSchema.additionalProperties === false,
        ),
      ).toBe(true);
      for (const name of toolNames) {
        const result = await client.callTool({
          name,
          arguments: previewArguments(finance, name, net.id, sales),
        });
        expect(result.isError).not.toBe(true);
        expect(result.structuredContent).toMatchObject({
          dataTrust: 'UNTRUSTED_METADATA',
          model: { id: finance.modelId },
        });
      }
      const peer = await client.callTool({
        name: 'mg_resolve_metric',
        arguments: { search: 'Net Revenue', target: 'comparison' },
      });
      expect(peer.isError).not.toBe(true);
      expect(peer.structuredContent).toMatchObject({ model: { id: sales.modelId } });
      const denied = await client.callTool({
        name: 'mg_trace_business_lineage',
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
      const result = await client.callTool({
        name: 'mg_resolve_metric',
        arguments: { search: 'Revenue' },
      });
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
        name: 'mg_resolve_metric',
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

describe('metric evidence capabilities', () => {
  it('returns candidate ambiguity without granting authority and requires a meaningful search', () => {
    const duplicate = structuredClone(finance);
    duplicate.measures.push({ ...net, id: 'other-net', tableName: 'Other' });
    expect(
      mcpResponseSchemas.mg_resolve_metric.parse(
        readMetadata(duplicate, 'mg_resolve_metric', { search: 'Net Revenue' }),
      ),
    ).toMatchObject({
      resolution: 'AMBIGUOUS',
      approval: 'NOT_ESTABLISHED',
      measures: expect.arrayContaining([{ id: 'other-net', name: 'Net Revenue', table: 'Other' }]),
    });
    for (const search of ['', '   '])
      expect(() => readMetadata(finance, 'mg_resolve_metric', { search })).toThrow();
    expect(() => readMetadata(finance, 'list_measures', {})).toThrow();
  });
  it('discovers comparison candidate IDs only within a reviewed pair', () => {
    const tool = 'mg_resolve_metric';
    const input = { search: 'Net Revenue', target: 'comparison' };
    expect(() => readMetadata(finance, tool, input)).toThrow();
    expect(() =>
      readMetadata(finance, tool, input, { comparison: { ...sales, scopeId: 'other' } }),
    ).toThrow();
    expect(() =>
      readMetadata(finance, tool, input, { comparison: { ...sales, stale: true } }),
    ).toThrow();
    const result = mcpResponseSchemas[tool].parse(
      readMetadata(finance, tool, input, { comparison: sales }),
    );
    expect(result.model.id).toBe('wwi-sales');
    expect(result.measures).toContainEqual({
      id: 'wwi-sales-net-revenue',
      name: 'Net Revenue',
      table: 'Sales',
    });
    const primary = mcpResponseSchemas[tool].parse(
      readMetadata(finance, tool, { search: 'Net Revenue' }, { comparison: sales }),
    );
    expect(primary.model.id).toBe('wwi-finance');
  });
  it('compares only the reviewed model pair and identifies inputs without inventing amounts', () => {
    const args = { measureId: net.id, comparisonMeasureId: 'wwi-sales-net-revenue' };
    for (const tool of ['mg_compare_definitions', 'mg_explain_variance'] as const) {
      const result = mcpResponseSchemas[tool].parse(
        readMetadata(finance, tool, args, { comparison: sales }),
      );
      expect(result).toMatchObject({
        definitionMatch: 'DIFFERENT',
        primaryOnlyInputs: ['Rebates'],
        comparisonOnlyInputs: [],
        numericalVariance: 'NOT_EVALUATED',
      });
      expect(result.sharedInputs).toEqual(['Gross Sales', 'Returns', 'Discounts']);
      expect(result.peer.model.id).toBe('wwi-sales');
      expect(() => readMetadata(finance, tool, args)).toThrow();
      expect(() =>
        readMetadata(finance, tool, args, { comparison: { ...sales, scopeId: 'unreviewed' } }),
      ).toThrow();
      expect(() =>
        readMetadata(finance, tool, args, { comparison: { ...sales, stale: true } }),
      ).toThrow();
      expect(() =>
        readMetadata(
          finance,
          tool,
          { ...args, comparisonMeasureId: net.id },
          { comparison: sales },
        ),
      ).toThrow();
    }
    const partial = { ...finance, gaps: ['REDACTED GAP'] };
    expect(
      mcpResponseSchemas.mg_explain_variance.parse(
        readMetadata(partial, 'mg_explain_variance', args, { comparison: sales }),
      ).evidence.status,
    ).toBe('PARTIAL');
  });
  it('detects an upstream-only definition change, and withholds conclusions for hidden or unresolved dependencies', () => {
    const current = structuredClone(finance);
    const input = current.measures.find((m) => m.name === 'Gross Sales')!;
    const baseline = { ...finance, observedAt: '2016-06-01T00:00:00Z' };
    const comparison = { ...finance, modelId: 'reviewed-peer' };
    const explain = () =>
      readMetadata(
        current,
        'mg_explain_variance',
        { measureId: net.id, comparisonMeasureId: net.id },
        { comparison },
      );
    const drift = () =>
      readMetadata(current, 'mg_detect_definition_drift', { measureId: net.id }, { baseline });
    expect(explain()).toMatchObject({ definitionMatch: 'IDENTICAL', changedInputs: [] });
    expect(drift()).toMatchObject({ status: 'UNCHANGED', changedInputs: [] });
    input.expression = '(' + input.expression + ') * 2';
    expect(explain()).toMatchObject({
      definitionMatch: 'DIFFERENT',
      explanation: 'DEFINITION_DIFFERENCE',
      changedInputs: ['Gross Sales'],
    });
    expect(drift()).toMatchObject({
      status: 'CHANGED',
      changedInputs: ['Gross Sales'],
      addedInputs: [],
      removedInputs: [],
    });
    expect(JSON.stringify([explain(), drift()])).not.toContain(input.expression);
    input.unresolved = 1;
    expect(explain()).toMatchObject({
      definitionMatch: 'UNRESOLVED',
      explanation: 'INSUFFICIENT_EVIDENCE',
      evidence: { status: 'PARTIAL' },
    });
    input.unresolved = 0;
    input.hidden = true;
    expect(drift()).toMatchObject({
      status: 'UNRESOLVED',
      changedInputs: [],
      evidence: { status: 'PARTIAL' },
    });
    expect(JSON.stringify(drift())).not.toContain('Gross Sales');
  });
  it('traces redacted source coverage and separates direct from dependent visual use', () => {
    const trace = mcpResponseSchemas.mg_trace_business_lineage.parse(
      readMetadata(finance, 'mg_trace_business_lineage', { measureId: net.id }),
    );
    expect(trace.sources).toMatchObject({ labels: 'REDACTED', bookOfRecord: 'UNASSIGNED' });
    expect(trace.sources.observedCount).toBeGreaterThan(0);
    const { steps } = trace.sources;
    expect(steps.map((s) => s.kind)).toEqual(
      expect.arrayContaining(['Source', 'Transformation', 'Warehouse table']),
    );
    expect(steps.some((s) => s.feedsTables.length > 0)).toBe(true);
    expect(
      steps.flatMap((s) => s.upstream).every((ref) => steps.some((step) => step.ref === ref)),
    ).toBe(true);
    for (const asset of finance.assets) expect(JSON.stringify(steps)).not.toContain(asset.id);
    const impact = mcpResponseSchemas.mg_assess_change_impact.parse(
      readMetadata(finance, 'mg_assess_change_impact', { measureId: net.id }),
    );
    const visuals = impact.reports.flatMap((r) => r.visuals);
    expect(visuals).toHaveLength(4);
    expect(visuals.filter((v) => v.direct)).toHaveLength(2);
    expect(visuals.find((v) => v.name === 'Cumulative revenue')).toMatchObject({
      direct: false,
      via: [{ name: 'Net Revenue YTD' }],
    });
    expect(impact.change).toBe('NOT_EXECUTED');
  });
  it('requires an earlier authorized baseline for history and suppresses newly hidden labels', () => {
    const tool = 'mg_detect_definition_drift';
    const input = { measureId: net.id };
    expect(mcpResponseSchemas[tool].parse(readMetadata(finance, tool, input))).toMatchObject({
      status: 'BASELINE_REQUIRED',
      baseline: null,
      evidence: { status: 'UNAVAILABLE' },
    });
    expect(() => readMetadata(finance, tool, input, { baseline: sales })).toThrow();
    const old = structuredClone(finance);
    old.observedAt = '2016-06-01T00:00:00Z';
    old.checksum = 'baseline-snapshot';
    old.measures[0]!.expression = '[Gross Sales] - [Returns] - [Discounts]';
    old.measures[0]!.dependencies = old.measures[0]!.dependencies.filter(
      (id) => !id.endsWith('-rebates'),
    );
    expect(
      mcpResponseSchemas[tool].parse(readMetadata(finance, tool, input, { baseline: old })),
    ).toMatchObject({ status: 'CHANGED', addedInputs: ['Rebates'], removedInputs: [] });
    const missing = { ...old, measures: old.measures.filter((m) => m.id !== net.id) };
    expect(readMetadata(finance, tool, input, { baseline: missing })).toMatchObject({
      status: 'BASELINE_REQUIRED',
    });
    expect(() =>
      readMetadata(finance, tool, input, { baseline: { ...old, sourceId: 'other' } }),
    ).toThrow();
    const hidden = structuredClone(finance);
    hidden.measures.find((m) => m.name === 'Discounts')!.hidden = true;
    hidden.measures.find((m) => m.name === 'Discounts')!.name = 'PRIVATE_DISCOUNT';
    const output = JSON.stringify(readMetadata(hidden, tool, input, { baseline: old }));
    expect(output).not.toContain('PRIVATE_DISCOUNT');
    expect(output).not.toContain('Discounts');
  });
  it('returns real in-review contract references and refuses stale or mismatched approvals', () => {
    const registry = { ...wwiRegistry, bindingReviews: [] };
    expect(governanceEvidence(finance, net.id, registry)).toMatchObject({
      status: 'IN_REVIEW',
      approvalIds: [],
      validation: 'UNKNOWN',
    });
    const governance = governanceEvidence(finance, net.id, registry);
    const result = mcpResponseSchemas.mg_get_governance_evidence.parse(
      readMetadata(finance, 'mg_get_governance_evidence', { measureId: net.id }, { governance }),
    );
    expect(result.governance.contractIds).toHaveLength(1);
    expect(() =>
      readMetadata(
        finance,
        'mg_get_governance_evidence',
        { measureId: net.id },
        { governance: { ...governance, measureId: 'other' } },
      ),
    ).toThrow();
    expect(() =>
      readMetadata(
        finance,
        'mg_get_governance_evidence',
        { measureId: net.id },
        { governance: { ...governance, status: 'APPROVED', validation: 'PASSED' } },
      ),
    ).toThrow();
    const unknown = mcpResponseSchemas.mg_get_governance_evidence.parse(
      readMetadata(finance, 'mg_get_governance_evidence', { measureId: net.id }),
    );
    expect(unknown).toMatchObject({
      governance: { status: 'UNKNOWN' },
      evidence: { status: 'UNAVAILABLE' },
    });
  });
  it('accepts approval only when the current contract, implementation and review agree', () => {
    const registry = structuredClone({
      ...wwiRegistry,
      bindingReviews: [] as BindingReview[],
    });
    const contract = registry.contractVersions.find((c) =>
      registry.implementationBindings.some(
        (b) => b.contractVersionId === c.id && b.measureId === net.id,
      ),
    )!;
    const binding = registry.implementationBindings.find((b) => b.measureId === net.id)!;
    contract.lifecycle = 'APPROVED';
    contract.immutable = true;
    binding.conformance = 'EXACT';
    binding.validationState = 'PASSED';
    registry.bindingReviews.push({
      decisionId: 'review-decision',
      bindingId: binding.id,
      semanticModelId: finance.modelId,
      sourceId: finance.sourceId,
      sourceChecksum: 'm'.repeat(64),
      validFrom: '2013-01-01',
      validTo: null,
      decidedAt: finance.observedAt,
      measureId: net.id,
      expressionHash: net.expressionHash,
      contractVersionId: contract.id,
      variantId: null,
      projectionId: null,
      grain: contract.grain,
      timeBasis: contract.timeBasis,
      unit: contract.unit,
      format: contract.format,
      conformance: 'EXACT',
    });
    expect(governanceEvidence(finance, net.id, registry, 'm'.repeat(64))).toMatchObject({
      status: 'APPROVED',
      approvalIds: ['review-decision'],
    });
    expect(governanceEvidence(finance, net.id, registry)).toMatchObject({
      status: 'UNKNOWN',
      approvalIds: [],
    });
    registry.bindingReviews[0]!.expressionHash = 'stale';
    expect(governanceEvidence(finance, net.id, registry, 'm'.repeat(64))).toMatchObject({
      status: 'UNKNOWN',
      approvalIds: [],
    });
  });
  it('returns a bounded graph with endpoint integrity and encoded scoped navigation', () => {
    const result = mcpResponseSchemas.mg_get_evidence_graph.parse(
      readMetadata(finance, 'mg_get_evidence_graph', { measureId: net.id }),
    );
    const ids = new Set(result.nodes.map((n) => n.id));
    expect(result.nodes.some((n) => n.kind === 'VISUAL' && n.name === 'Net revenue KPI')).toBe(
      true,
    );
    expect(result.edges.every((e) => ids.has(e.from) && ids.has(e.to))).toBe(true);
    expect(result.nodes.length).toBeLessThanOrEqual(120);
    const path = new URL(result.evidence.graphPath, 'https://example.invalid');
    expect(Object.fromEntries(path.searchParams)).toMatchObject({
      scopeId: finance.scopeId,
      modelId: finance.modelId,
      measureId: net.id,
    });
    expect(path.origin).toBe('https://example.invalid');
  });
  it('never exposes source labels, formulas or fact values through any of the eight tools', () => {
    const model = structuredClone(finance);
    model.sources = [{ id: 'PRIVATE_SOURCE', name: 'PRIVATE_SOURCE' }];
    model.assets.forEach((a) => {
      a.name = 'PRIVATE_SERVER';
      a.connector = 'PRIVATE_CONNECTION';
    });
    model.measures[0]!.expression = 'PRIVATE_DAX';
    const outputs = toolNames.map((tool) =>
      readMetadata(model, tool, previewArguments(model, tool, net.id, sales), {
        comparison: sales,
      }),
    );
    const json = JSON.stringify(outputs);
    for (const secret of [
      'PRIVATE_SOURCE',
      'PRIVATE_SERVER',
      'PRIVATE_CONNECTION',
      'PRIVATE_DAX',
      'sampleAmounts',
      'expression',
      'actor',
    ])
      expect(json).not.toContain(secret);
  });
});
