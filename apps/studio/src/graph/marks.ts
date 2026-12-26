import { recordState, type DiagramNode } from './scene.js';
import type { Mark, Tone, SymbolStyle } from '../DiagramSymbol.js';

export function kindLabel(kind: string) {
  if (kind === 'BookOfRecord') return 'Book of record';
  return kind.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^KPI([A-Z])/, 'KPI $1');
}

export function symbolFor(node: DiagramNode): SymbolStyle {
  switch (node.kind) {
    case 'SourceAsset':
      return { mark: 'globe', tone: 'ink' };
    case 'BookOfRecord':
      return { mark: 'facet', tone: 'amber' };
    case 'ModelTable':
      return { mark: 'cube', tone: 'blue' };
    case 'ModelColumn':
      return { mark: 'square', tone: 'slate' };
    case 'OntologyEntity':
      return { mark: 'cube', tone: 'cyan' };
    case 'ReportVisual':
      return { mark: 'facet', tone: 'violet' };
    case 'DataProduct':
      return { mark: 'globe', tone: 'ink' };
    case 'Workspace':
    case 'SemanticModel':
      return { mark: 'cube', tone: 'blue' };
    case 'Report':
      return { mark: 'cube', tone: 'violet' };
    case 'KPIConcept':
      return { mark: 'facet', tone: 'cyan' };
    case 'KPIVariant':
    case 'KPIContractVersion':
    case 'KPIProjection':
      return { mark: 'facet', tone: 'violet' };
    case 'ObservedMeasure': {
      const state = recordState(node.record);
      if (/CONFLICT/i.test(state)) return { mark: 'dot', tone: 'red' };
      if (/DUPLICATE|REPLICATED/i.test(state)) return { mark: 'dot', tone: 'amber' };
      if (/GOVERNED_KPI|KPI_CANDIDATE/i.test(state)) return { mark: 'dot', tone: 'cyan' };
      return { mark: 'dot', tone: 'slate' };
    }
    default:
      return { mark: 'square', tone: 'slate' };
  }
}
const symbols: [Mark, Tone, string][] = [
  ['globe', 'ink', 'Data product'],
  ['facet', 'cyan', 'KPI'],
  ['facet', 'violet', 'KPI details'],
  ['cube', 'blue', 'Workspace'],
  ['cube', 'violet', 'Report'],
  ['dot', 'slate', 'Measure'],
  ['dot', 'cyan', 'KPI / candidate'],
  ['dot', 'red', 'Conflict'],
  ['dot', 'amber', 'Duplicate'],
  ['square', 'slate', 'Other record'],
];

export function legendFor(nodes: DiagramNode[], network = false) {
  if (network) {
    const names: Record<string, string> = {
      SourceAsset: 'Source',
      BookOfRecord: 'Proposed book',
      ModelTable: 'Table',
      ModelColumn: 'Field',
      OntologyEntity: 'Entity',
      ObservedMeasure: 'Measure',
      ReportVisual: 'Visual',
    };
    return [
      ...new Map(
        nodes.map((n) => [n.kind, { ...symbolFor(n), label: names[n.kind] ?? kindLabel(n.kind) }]),
      ).values(),
    ];
  }
  const styles = nodes.map(symbolFor);
  return symbols
    .filter(([m, t]) => styles.some(({ mark, tone }) => m === mark && t === tone))
    .map(([mark, tone, label]) => {
      if (tone === 'blue' && nodes.some((n) => n.kind === 'SemanticModel'))
        label = nodes.some((n) => n.kind === 'Workspace') ? 'Workspace / model' : 'Model';
      if (
        mark === 'square' &&
        nodes.every((n, i) => styles[i]?.mark !== 'square' || n.kind === 'ObservedDimension')
      )
        label = 'Dimension';
      return { mark, tone, label };
    });
}
