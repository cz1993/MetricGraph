import type { CoverageState } from '@metricgraph/contracts';
import type { DefinitionResult, VisualUsageProvider } from './providers.js';

export interface ParsedVisualUsage {
  path: string;
  entity: string;
  field: string;
  fieldKind: 'MEASURE' | 'DIMENSION';
  measure?: string;
  column?: string;
  role: string;
  pageSourceId: string;
  visualSourceId: string;
  pageName?: string;
  visualType?: string;
}

function location(path: string[]): { pageSourceId: string; visualSourceId: string } {
  const match = path.join('.').match(/pages\/([^/]+)\/visuals\/([^/]+)/i);
  return {
    pageSourceId: match?.[1] ?? 'unknown-page',
    visualSourceId: match?.[2] ?? 'unknown-visual',
  };
}

function fieldUsage(
  record: Record<string, unknown>,
  path: string[],
  fieldKind: ParsedVisualUsage['fieldKind'],
): ParsedVisualUsage | null {
  const candidate = record[fieldKind === 'MEASURE' ? 'Measure' : 'Column'];
  if (!candidate || typeof candidate !== 'object') return null;
  const detail = candidate as Record<string, unknown>;
  const property = detail.Property;
  const expression = detail.Expression;
  let entity = '';
  if (expression && typeof expression === 'object') {
    const sourceRef = (expression as Record<string, unknown>).SourceRef;
    if (sourceRef && typeof sourceRef === 'object') {
      const sourceEntity = (sourceRef as Record<string, unknown>).Entity;
      if (typeof sourceEntity === 'string') entity = sourceEntity;
    }
  }
  if (typeof property !== 'string') return null;
  const field = property;
  const queryState = path.lastIndexOf('queryState');
  const projectionRole = queryState >= 0 ? path[queryState + 1] : undefined;
  return {
    path: path.join('.'),
    entity,
    field,
    fieldKind,
    ...(fieldKind === 'MEASURE' ? { measure: field } : { column: field }),
    role:
      typeof record.role === 'string'
        ? record.role
        : typeof record.Role === 'string'
          ? record.Role
          : (projectionRole ?? 'unknown'),
    ...location(path),
  };
}

function walk(value: unknown, path: string[], output: ParsedVisualUsage[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, [...path, String(index)], output));
    return;
  }
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  const measure = fieldUsage(record, path, 'MEASURE');
  const dimension = fieldUsage(record, path, 'DIMENSION');
  if (measure) output.push(measure);
  if (dimension) output.push(dimension);
  Object.entries(record).forEach(([key, item]) => walk(item, [...path, key], output));
}

export class PbirVisualUsageProvider implements VisualUsageProvider {
  async extractVisualUsage(definition: DefinitionResult): Promise<{
    observations: ParsedVisualUsage[];
    coverage: CoverageState;
    warnings: string[];
  }> {
    if (definition.coverage !== 'COMPLETE') {
      return {
        observations: [],
        coverage: definition.coverage,
        warnings: [definition.limitation ?? 'Report definition unavailable.'],
      };
    }
    const observations: ParsedVisualUsage[] = [];
    const warnings: string[] = [];
    const pages = new Map<string, string>();
    let visualParts = 0;
    for (const part of definition.parts) {
      if (!part.path.endsWith('.json')) continue;
      if (part.path.includes('..') || part.path.startsWith('/')) {
        warnings.push(`Ignored unsafe definition path ${part.path}.`);
        continue;
      }
      try {
        const decoded = Buffer.from(part.payload, 'base64').toString('utf8');
        if (decoded.length > 8_000_000) {
          warnings.push(`Ignored oversized definition part ${part.path}.`);
          continue;
        }
        const json = JSON.parse(decoded) as {
          displayName?: unknown;
          visual?: { visualType?: unknown };
        };
        const page = part.path.match(/^definition\/pages\/([^/]+)\/page\.json$/);
        if (page && typeof json?.displayName === 'string') pages.set(page[1]!, json.displayName);
        if (!/^definition\/pages\/[^/]+\/visuals\/[^/]+\/visual\.json$/.test(part.path)) {
          if (
            (page || part.path === 'definition/report.json') &&
            json &&
            typeof json === 'object' &&
            'filterConfig' in json
          ) {
            const filters: ParsedVisualUsage[] = [];
            walk(json.filterConfig, [part.path, 'filterConfig'], filters);
            if (filters.length)
              warnings.push('Report or page filters are outside visual-level lineage.');
          }
          continue;
        }
        visualParts++;
        const fields: ParsedVisualUsage[] = [];
        walk(json, [part.path], fields);
        for (const field of fields) {
          if (!field.entity || !field.field) {
            warnings.push('A visual field lacks a table or property name.');
            continue;
          }
          if (typeof json?.visual?.visualType === 'string')
            field.visualType = json.visual.visualType;
          if (field.path.includes('.filterConfig.') || field.path.includes('.filters.')) {
            field.role = 'Visual filter';
          } else if (!field.path.includes('.projections.')) {
            warnings.push('A field reference outside visual projections or filters was skipped.');
            continue;
          }
          observations.push(field);
        }
        if (!fields.length && json?.visual && 'query' in json.visual)
          warnings.push('A visual has no supported field projections.');
      } catch {
        warnings.push(`Could not parse JSON definition part ${part.path}.`);
      }
    }
    if (warnings.length) warnings.splice(0, warnings.length, ...new Set(warnings));
    if (!visualParts) warnings.push('No PBIR visual definitions could be read.');
    for (const field of observations) {
      const page = pages.get(field.pageSourceId);
      if (page) field.pageName = page;
    }
    return {
      observations,
      coverage: warnings.length === 0 ? 'COMPLETE' : 'PARTIAL',
      warnings,
    };
  }
}
