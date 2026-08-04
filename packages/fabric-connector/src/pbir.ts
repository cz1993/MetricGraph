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
  let entity = 'Unknown';
  if (expression && typeof expression === 'object') {
    const sourceRef = (expression as Record<string, unknown>).SourceRef;
    if (sourceRef && typeof sourceRef === 'object') {
      const sourceEntity = (sourceRef as Record<string, unknown>).Entity;
      if (typeof sourceEntity === 'string') entity = sourceEntity;
    }
  }
  if (typeof property !== 'string') return null;
  const field = property;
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
          : 'unknown',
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
        walk(JSON.parse(decoded) as unknown, [part.path], observations);
      } catch {
        warnings.push(`Could not parse JSON definition part ${part.path}.`);
      }
    }
    return {
      observations,
      coverage: warnings.length === 0 ? 'COMPLETE' : 'PARTIAL',
      warnings,
    };
  }
}
