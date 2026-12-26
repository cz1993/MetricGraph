import { createHash } from 'node:crypto';
import type { ModelRelationship, ModelSources, SourceAsset } from '@metricgraph/contracts';
import type { DefinitionResult } from './providers.js';

export interface Datasource {
  id: string;
  connector: string;
  server?: string;
  database?: string;
}

interface Upstream {
  groupId?: string;
  workspaceId?: string;
  targetWorkspaceId?: string;
  targetDatasetId?: string;
  targetDataflowId?: string;
  targetDatamartId?: string;
}
interface InputItem {
  name: string;
  datasourceUsages?: { datasourceInstanceId?: string }[];
  misconfiguredDatasourceUsages?: unknown[];
  upstreamDatasets?: Upstream[];
  upstreamDataflows?: Upstream[];
  upstreamDatamarts?: Upstream[];
  UpstreamDataflows?: Upstream[];
}
interface SourceTable {
  name: string;
  source?: { expression?: string }[];
  matchedSources?: string[];
  matchedFlows?: string[];
}
export interface SourceDataset extends InputItem {
  id: string;
  tables?: SourceTable[];
  schemaMayNotBeUpToDate?: boolean;
  schemaRetrievalError?: string;
  expressions?: unknown[];
  scannerChecksum?: string;
}
export interface SourceWorkspace {
  id: string;
  datasets?: SourceDataset[];
  dataflows?: (InputItem & { objectId: string })[];
  datamarts?: (InputItem & { id: string })[];
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function safeLabel(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[\p{L}\p{N}_][\p{L}\p{N} ._,-]{0,199}$/u.test(value) &&
    !/\b(bearer|token|password|secret|authorization)\b/i.test(value)
  );
}

// Never carry a connection string, URL, path, gateway credentials or arbitrary
// connection properties across the connector boundary.
export function readDatasources(values: unknown): Datasource[] {
  if (!Array.isArray(values)) return [];
  return values.flatMap((value): Datasource[] => {
    if (!record(value)) return [];
    const id = value.datasourceInstanceId ?? value.datasourceId;
    if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id)) return [];
    const details = record(value.connectionDetails) ? value.connectionDetails : {};
    return [
      {
        id,
        connector: safeLabel(value.datasourceType) ? value.datasourceType : 'Unknown connector',
        ...(safeLabel(details.server) ? { server: details.server } : {}),
        ...(safeLabel(details.database) ? { database: details.database } : {}),
      },
    ];
  });
}

function refs(item: InputItem) {
  return (item.datasourceUsages ?? []).flatMap((u) =>
    typeof u?.datasourceInstanceId === 'string' ? [u.datasourceInstanceId] : [],
  );
}

export function scopedDatasources(workspaces: SourceWorkspace[], sources: Datasource[]) {
  const used = new Set(
    workspaces.flatMap((w) =>
      [...(w.datasets ?? []), ...(w.dataflows ?? []), ...(w.datamarts ?? [])].flatMap(refs),
    ),
  );
  return sources.filter((d) => used.has(d.id));
}

// Recognize a literal Sql.Database call only. Strings, comments, expressions
// with computed endpoints and ambiguous matches cannot identify a table source.
function sqlInputs(table: SourceTable, candidates: Datasource[]) {
  const ids = new Set<string>();
  for (const part of table.source ?? []) {
    if (typeof part.expression !== 'string') continue;
    const token =
      /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"]|"")*"|\bSql\.Database\s*\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*[,)]/gi;
    for (const [, server, database] of part.expression.matchAll(token)) {
      if (!server || !database) continue;
      const hits = candidates.filter(
        (d) =>
          /^sql$/i.test(d.connector) &&
          d.server?.toLowerCase() === server.toLowerCase() &&
          d.database === database,
      );
      if (hits.length === 1) ids.add(hits[0]!.id);
    }
  }
  return [...ids];
}

// Power Platform navigation identifies the workspace and the dataflow in
// separate record selectors. Only accept a single unambiguous pair per partition.
function flowInputs(table: SourceTable) {
  const ids = new Set<string>();
  for (const part of table.source ?? []) {
    if (typeof part.expression !== 'string') continue;
    const groups = new Set<string>();
    const flows = new Set<string>();
    let connector = false;
    const token =
      /\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"]|"")*"|\b(PowerPlatform|PowerBI)\.Dataflows\s*\(|\{\s*\[\s*(workspaceId|dataflowId)\s*=\s*"([\w-]+)"\s*\]\s*\}/gi;
    for (const [, provider, key, id] of part.expression.matchAll(token)) {
      if (provider) connector = true;
      if (key && id) (key.toLowerCase() === 'workspaceid' ? groups : flows).add(id);
    }
    if (connector && groups.size === 1 && flows.size === 1)
      ids.add(`flow:${[...groups][0]}:${[...flows][0]}`);
  }
  return [...ids];
}

export function normalizeScannerWorkspace(value: unknown, sources: Datasource[]): unknown {
  if (!record(value) || !Array.isArray(value.datasets)) return value;
  return {
    ...value,
    datasets: value.datasets.map((item: SourceDataset) => {
      const ids = new Set(refs(item));
      const candidates = sources.filter((d) => ids.has(d.id));
      const dataset = {
        ...item,
        scannerChecksum: createHash('sha256').update(JSON.stringify(item)).digest('hex'),
      };
      delete dataset.expressions;
      if (item.tables)
        dataset.tables = item.tables.map((table) => {
          const safe = {
            ...table,
            matchedSources: sqlInputs(table, candidates),
            matchedFlows: flowInputs(table),
          };
          delete safe.source;
          return safe;
        });
      return dataset;
    }),
  };
}

export interface RelationshipEvidence {
  workspaceId: string;
  datasetId: string;
  relationships: ModelRelationship[];
  complete: boolean;
}

function unquote(value: string) {
  return value.startsWith("'") && value.endsWith("'")
    ? value.slice(1, -1).replaceAll("''", "'")
    : value;
}

// Only read the relationship file. Leave partition expressions and credentials with Fabric.
export function modelRelationships(
  definition: DefinitionResult,
): Pick<RelationshipEvidence, 'relationships' | 'complete'> {
  const part = definition.parts.find((p) => p.path === 'definition/relationships.tmdl');
  const relationships: ModelRelationship[] = [];
  if (!part || definition.coverage !== 'COMPLETE' || part.payload.length > 8_000_000)
    return { relationships, complete: false };
  let complete = true;
  const text = Buffer.from(part.payload, 'base64').toString('utf8');
  for (const block of text.split(/^relationship[ \t]+/m).slice(1)) {
    const endpoint = (side: string) => {
      const line = block
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.startsWith(side + 'Column:'));
      const field = line
        ?.slice(side.length + 7)
        .trim()
        .match(/^('(?:[^']|'')+'|[^.']+)\.('(?:[^']|'')+'|[^.']+)$/);
      return field ? ([unquote(field[1]!), unquote(field[2]!)] as const) : null;
    };
    const from = endpoint('from');
    const to = endpoint('to');
    if (!from || !to) {
      complete = false;
      continue;
    }
    relationships.push({
      name: unquote(block.split('\n', 1)[0]!.trim()),
      fromTable: from[0],
      fromColumn: from[1],
      toTable: to[0],
      toColumn: to[1],
      active: !/^\s*isActive:\s*false\s*$/im.test(block),
    });
  }
  return { relationships, complete: complete && relationships.length > 0 };
}

export function sourceInventory(
  workspaces: SourceWorkspace[],
  sourcesFor: (workspace: string) => Datasource[],
) {
  type Asset = { item: InputItem; workspace: string; kind: SourceAsset['kind'] };
  const inventory = new Map<string, Asset>();
  for (const w of workspaces) {
    for (const item of w.datasets ?? [])
      inventory.set(`dataset:${w.id}:${item.id}`, {
        item,
        workspace: w.id,
        kind: 'Upstream model',
      });
    for (const item of w.dataflows ?? [])
      inventory.set(`flow:${w.id}:${item.objectId}`, { item, workspace: w.id, kind: 'Dataflow' });
    for (const item of w.datamarts ?? [])
      inventory.set(`mart:${w.id}:${item.id}`, { item, workspace: w.id, kind: 'Datamart' });
  }
  return (
    workspace: string,
    dataset: SourceDataset,
    evidence?: RelationshipEvidence,
  ): ModelSources => {
    const gaps = new Set<string>();
    const assets = new Map<string, SourceAsset>();
    const pending = new Set<string>([`dataset:${workspace}:${dataset.id}`]);
    function visit(item: InputItem, w: string, depth: number): string[] {
      const result = new Set<string>();
      if (item.misconfiguredDatasourceUsages?.length)
        gaps.add('A source connection is misconfigured.');
      for (const sourceId of refs(item)) {
        const matches = sourcesFor(w).filter((d) => d.id === sourceId);
        if (matches.length !== 1) {
          gaps.add('A source connection could not be resolved.');
          continue;
        }
        const source = matches[0]!;
        const id = 'source:' + source.id;
        const name =
          [source.database, source.server].filter(Boolean).join(' · ') ||
          `${source.connector} · ${source.id}`;
        assets.set(id, { id, name, connector: source.connector, kind: 'Source', upstream: [] });
        result.add(id);
      }
      for (const ref of [
        ...(item.upstreamDataflows ?? item.UpstreamDataflows ?? []),
        ...(item.upstreamDatamarts ?? []),
        ...(item.upstreamDatasets ?? []),
      ]) {
        const group = ref.groupId ?? ref.targetWorkspaceId ?? ref.workspaceId;
        const key = ref.targetDatasetId
          ? `dataset:${group}:${ref.targetDatasetId}`
          : ref.targetDataflowId
            ? `flow:${group}:${ref.targetDataflowId}`
            : `mart:${group}:${ref.targetDatamartId}`;
        const asset = inventory.get(key);
        if (!group || !asset) {
          gaps.add('An upstream item is outside the scan or unavailable.');
          continue;
        }
        if (pending.has(key) || depth >= 16 || assets.size >= 1000) {
          gaps.add('Upstream traversal stopped at a cycle or limit.');
          continue;
        }
        if (!assets.has(key)) {
          pending.add(key);
          const upstream = visit(asset.item, asset.workspace, depth + 1);
          pending.delete(key);
          assets.set(key, { id: key, kind: asset.kind, name: asset.item.name, upstream });
          if (!upstream.length) gaps.add('An upstream item has no visible inputs.');
        }
        result.add(key);
      }
      return [...result];
    }
    const inputs = visit(dataset, workspace, 0);
    const tables = (dataset.tables ?? []).map((table) => ({
      name: table.name,
      sourceIds: [
        ...(table.matchedSources ?? sqlInputs(table, sourcesFor(workspace))).map(
          (id) => 'source:' + id,
        ),
        ...(table.matchedFlows ?? flowInputs(table)),
      ].filter((id) => inputs.includes(id)),
    }));
    if (!inputs.length) gaps.add('No source connection was resolved for this model.');
    if (!tables.length || dataset.schemaMayNotBeUpToDate || dataset.schemaRetrievalError)
      gaps.add('The model schema is unavailable or may be out of date.');
    if (!evidence?.complete) gaps.add('Model relationships are unavailable or incomplete.');
    return {
      assets: [...assets.values()],
      inputs,
      tables,
      relationships: evidence?.relationships ?? [],
      gaps: [...gaps],
    };
  };
}
