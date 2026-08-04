import { renderToStaticMarkup } from 'react-dom/server';
import type { GraphViewModel } from '@metricgraph/contracts';
import { graphEdges, graphNodes } from '@metricgraph/test-fixtures';
import { CoverageBadge, ExplanationPath, StatusBadge } from './components.js';
import { GraphTable, TwoGraph } from './GraphCanvas.js';

const model: GraphViewModel = {
  focusNodeId: 'graph-kpi-net-revenue',
  nodes: graphNodes.slice(0, 5),
  edges: graphEdges
    .filter((edge) => graphNodes.slice(0, 5).some((node) => node.id === edge.sourceNodeId))
    .filter((edge) => graphNodes.slice(0, 5).some((node) => node.id === edge.targetNodeId)),
  coverage: {
    state: 'COMPLETE',
    freshness: '2026-08-04T05:00:00.000Z',
    limitations: [],
    nodeCount: 5,
    edgeCount: 4,
    capped: false,
  },
  explanationPaths: [],
};

describe('MetricGraph UI primitives', () => {
  it('renders independent trust and coverage states as text', () => {
    const html = renderToStaticMarkup(
      <div>
        <StatusBadge tone="success">Approved</StatusBadge>
        <CoverageBadge state="PARTIAL" />
      </div>,
    );
    expect(html).toContain('Approved');
    expect(html).toContain('PARTIAL');
  });

  it('provides a text relationship explanation', () => {
    const html = renderToStaticMarkup(
      <ExplanationPath items={['Net Revenue', 'Finance.[Net Revenue]', 'Executive Scorecard']} />,
    );
    expect(html).toContain('aria-label="Relationship explanation"');
    expect(html).toContain('Executive Scorecard');
  });

  it('renders keyboard-addressable 2D nodes and an equivalent relationship table', () => {
    const map = renderToStaticMarkup(
      <TwoGraph model={model} selectedId={model.focusNodeId} onSelect={() => undefined} />,
    );
    expect(map).toContain('Focused MetricGraph relationship map');
    expect(map).toContain('tabindex="0"');
    expect(map).toContain('Select Net Revenue, KPIConcept');

    const table = renderToStaticMarkup(
      <GraphTable model={model} selectedId={model.focusNodeId} onSelect={() => undefined} />,
    );
    expect(table).toContain('<table>');
    expect(table).toContain('Relationship');
    expect(table).toContain('Evidence');
  });
});
