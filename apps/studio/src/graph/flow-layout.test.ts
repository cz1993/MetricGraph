import { demoLineage } from '@metricgraph/test-fixtures';
import { measureNetwork, networkView } from '@metricgraph/graph';
import { startReview } from '../lineage/fabric-definition.js';
import { flowLayout, flowPath, midX } from './flow-layout.js';
import { flowScale, flowTransform } from './flow-camera.js';
import { home } from './camera.js';
import { buildScene } from './scene.js';

const model = demoLineage('model-finance')!;
const review = startReview(model);
const net = measureNetwork(model, 'measure-net-revenue', review);

it('fits distinct records inside their lanes and keeps the center on the same axis in all three layers', () => {
  for (const id of ['measure-net-revenue', 'measure-net-revenue-ytd', 'measure-returns']) {
    const full = measureNetwork(model, id, review);
    for (const layer of ['combined', 'lineage', 'ontology'] as const) {
      const layout = flowLayout(full, layer);
      const root = layout.cards.get(full.focusNodeId)!;
      expect(midX(root)).toBe(layout.width / 2);
      const both = networkView(full, { upstream: true, downstream: true, layer });
      const scene = buildScene(both, new Map(), true, layout);
      const cards = both.nodes.map((n) => layout.cards.get(n.id)!);
      for (const [i, a] of cards.entries()) {
        expect(
          a.x >= 0 && a.x + a.width <= layout.width && a.y >= 36 && a.y + a.height <= layout.height,
        ).toBe(true);
        for (const b of cards.slice(i + 1)) {
          expect(
            a.x + a.width <= b.x ||
              b.x + b.width <= a.x ||
              a.y + a.height <= b.y ||
              b.y + b.height <= a.y,
          ).toBe(true);
        }
      }
      for (const edge of scene.links) {
        const d = flowPath(cards[edge.from]!, cards[edge.to]!, edge, layout);
        expect(d).not.toMatch(/NaN|Infinity|undefined/);
      }
      const direct = networkView(full, { upstream: false, downstream: false, layer });
      const folded = buildScene(direct, new Map(), true, layout);
      expect(folded.positions).toEqual(
        folded.nodes.map((n) => scene.positions[scene.index.get(n.id)!]),
      );
    }
  }
});
it('keeps the WWI register paths inside the fitted graph', () => {
  const finance = demoLineage('wwi-finance')!;
  const full = measureNetwork(finance, 'wwi-finance-net-revenue', startReview(finance));
  const layout = flowLayout(full, 'combined');
  const view = networkView(full, { layer: 'combined', upstream: true, downstream: true });
  const scene = buildScene(view, new Map(), true, layout);
  const cards = scene.nodes.map((node) => layout.cards.get(node.id)!);
  const paths = scene.links
    .filter((edge) => edge.type === 'PROPOSED_AUTHORITY')
    .map((edge) => flowPath(cards[edge.from]!, cards[edge.to]!, edge, layout));
  expect(paths.length).toBeGreaterThan(0);
  for (const path of paths) expect(path).not.toMatch(/H-/);
});

it('keeps an odd number of dependent measures below the header and clear of a direct binding', () => {
  const first = net.nodes.find((n) => n.kind === 'ObservedMeasure' && n.layout.x > 0)!;
  const nodes = [...net.nodes, { ...first, id: 'third-consumer' }];
  const { cards } = flowLayout({ ...net, nodes }, 'combined');
  const center = cards.get(net.focusNodeId)!;
  const mid = center.y + center.height / 2;
  for (const node of nodes.filter((n) => n.kind === 'ObservedMeasure' && n.layout.x > 0)) {
    const card = cards.get(node.id)!;
    expect(card.y).toBeGreaterThanOrEqual(36);
    expect(card.y > mid || card.y + card.height < mid).toBe(true);
  }
});

it('keeps text at a readable scale on mobile until the user requests the entire graph', () => {
  const flow = flowLayout(net, 'combined');
  const size = { width: 340, height: 367 };
  const { scale, fit } = flowScale(flow, size);
  expect(scale).toBeGreaterThan(0.8);
  expect(fit).toBeLessThan(1);
  expect(scale * fit * flow.width).toBeCloseTo(size.width);
  const view = { ...home, zoom: fit };
  expect(flowTransform(flow, size, view)).not.toEqual(flowTransform(flow, size, home));
});
