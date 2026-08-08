import { renderToStaticMarkup } from 'react-dom/server';
import type { GraphViewModel } from '@metricgraph/contracts';
import { graphEdges, graphNodes } from '@metricgraph/test-fixtures';
import { CoverageBadge, ExplanationPath, StatusBadge } from './components.js';
import { GraphCanvas, graphNodeVolume } from './GraphCanvas.js';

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

  it('renders one keyboard-addressable 3D graph surface', () => {
    const graph = renderToStaticMarkup(
      <GraphCanvas model={model} selectedId={model.focusNodeId} onSelect={() => undefined} />,
    );
    expect(graph).toContain('Interactive 3D MetricGraph');
    expect(graph).toContain('<select>');
    expect(graph).toContain('Net Revenue · KPIConcept');
    expect(graph).not.toContain('<svg');
  });

  it('keeps the required domain, report, and measure radius hierarchy', () => {
    const domainRadius = Math.cbrt(graphNodeVolume('DataProduct'));
    const reportRadius = Math.cbrt(graphNodeVolume('Report'));
    const measureRadius = Math.cbrt(graphNodeVolume('ObservedMeasure'));
    expect(reportRadius / domainRadius).toBe(0.5);
    expect(measureRadius / reportRadius).toBe(0.5);
  });
});
