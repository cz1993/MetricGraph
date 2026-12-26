import { measureNetwork, networkView } from '@metricgraph/graph';
import { demoLineage } from '@metricgraph/test-fixtures';
import { startReview } from '../lineage/fabric-definition.js';
import { buildScene } from './scene.js';
import { metricLayout } from './metric-layout.js';
import { project, home } from './camera.js';

it('pins the metric, with stable input and output positions in all branch combinations', () => {
  const model = demoLineage('model-finance')!;
  const full = measureNetwork(model, 'measure-net-revenue', startReview(model));
  const positions = metricLayout(full.nodes, full.focusNodeId);
  for (const upstream of [true, false])
    for (const downstream of [true, false])
      for (const layer of ['combined', 'lineage', 'ontology'] as const) {
        const view = networkView(full, { upstream, downstream, layer });
        const scene = buildScene(view, positions);
        expect(scene.nodes).toHaveLength(view.nodes.length);
        for (const [i, node] of scene.nodes.entries()) {
          const p = scene.positions[i]!;
          expect(p).toEqual(positions.get(node.id));
          const screen = project(p, home, { width: 800, height: 480 });
          if (node.id === view.focusNodeId) expect(screen).toMatchObject({ x: 400, y: 240 });
          if (node.kind === 'ReportVisual') expect(screen.x).toBeGreaterThan(400);
          if (['SourceAsset', 'ModelColumn', 'BookOfRecord'].includes(node.kind))
            expect(screen.x).toBeLessThan(400);
        }
      }
});
it('a real scan never inherits a synthetic book of record', () => {
  const model = { ...demoLineage('model-finance')!, synthetic: false };
  const review = startReview(model);
  expect(review.origins[0]!.bookOfRecord).toBe('');
  const graph = measureNetwork(model, 'measure-net-revenue', review);
  expect(graph.nodes.find((n) => n.kind === 'BookOfRecord')).toBeUndefined();
  expect(
    graph.nodes.find((n) => n.kind === 'SourceAsset' && n.properties.kind === 'Source')?.properties
      .proposedBookOfRecord,
  ).toBe('Unassigned');
});
