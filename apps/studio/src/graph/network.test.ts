import type { GraphViewModel } from '@metricgraph/contracts';
import { graphEdges, graphNodes } from '@metricgraph/test-fixtures';
import { buildScene } from './scene.js';
import { centerOn, dragNode, fitView, home, maxZoom, minZoom, project, zoomAt } from './camera.js';
import { estate, sampleView } from './sample.js';
import { legendFor } from './marks.js';

const records = graphNodes.slice(0, 150);
const ids = new Set(records.map((n) => n.id));
const sample: GraphViewModel = {
  focusNodeId: estate,
  nodes: records,
  edges: graphEdges.filter((e) => ids.has(e.sourceNodeId) && ids.has(e.targetNodeId)),
  coverage: {
    state: 'PARTIAL',
    freshness: '2026-08-04T05:00:00Z',
    limitations: ['Synthetic sample'],
    capped: true,
    nodeCount: records.length,
    edgeCount: 0,
  },
  explanationPaths: [],
};
const size = { width: 840, height: 570 };

describe('3D network', () => {
  it('lists only symbols used by the displayed records, including observed dimensions', () => {
    const key = legendFor([
      { id: 'region', label: 'Region', kind: 'ObservedDimension' },
      { id: 'date', label: 'Date', kind: 'ObservedDimension' },
      { id: 'kpi', label: 'Revenue', kind: 'KPIConcept' },
    ]);
    expect(key).toEqual([
      { mark: 'facet', tone: 'cyan', label: 'KPI' },
      { mark: 'square', tone: 'slate', label: 'Dimension' },
    ]);
  });
  it('keeps stable, finite positions without editing the graph records', () => {
    const before = structuredClone(sample);
    const a = buildScene(sample);
    const b = buildScene(sample);
    expect(a.nodes.length).toBeGreaterThanOrEqual(150);
    expect(a.positions).toEqual(b.positions);
    expect(a.positions.every((p) => Number.isFinite(p.x + p.y + p.z))).toBe(true);
    expect(sample).toEqual(before);
    expect(
      a.links.every((e) => a.neighbors[e.from]!.has(e.to) && a.neighbors[e.to]!.has(e.from)),
    ).toBe(true);
  });
  it('never invents a shared workspace or known lineage when report metadata is absent', () => {
    const reports = graphNodes
      .filter((n) => n.kind === 'Report')
      .slice(0, 2)
      .map((n) => ({ ...n, properties: {} }));
    const scene = buildScene({ ...sample, nodes: reports, edges: [], focusNodeId: reports[0]!.id });
    const groups = scene.nodes.flatMap((n) => (n.workspace ? [n.workspace] : []));
    expect(groups).toHaveLength(2);
    for (const group of groups)
      expect(group).toMatchObject({
        reportCount: 1,
        orphanedReports: 1,
        unknownEndorsements: 1,
        unendorsedReports: 0,
      });
  });
  it('orbits around the focused node and fits every point while retaining orientation', () => {
    const points = buildScene(sample).positions;
    for (const yaw of [0, 0.56, Math.PI / 2, Math.PI, 4.2]) {
      const view = centerOn({ ...home, yaw, pitch: yaw * 0.63 }, points[1]!, true);
      expect(project(points[1]!, view, size)).toMatchObject({
        x: size.width / 2,
        y: size.height / 2,
      });
      for (const viewport of [size, { width: 294, height: 280 }]) {
        const fit = fitView(points, view, viewport);
        expect(fit).toMatchObject({ yaw, pitch: view.pitch });
        for (const point of points) {
          const { x, y } = project(point, fit, viewport);
          expect(x >= 39 && x <= viewport.width - 39 && y >= 39 && y <= viewport.height - 39).toBe(
            true,
          );
        }
      }
    }
  });
  it('zooms under the pointer and moves a node in screen space at any angle', () => {
    const point = { x: 0.3, y: 0.2, z: 0.4 };
    for (const yaw of [-2, 0, 1.2, 4.1]) {
      const view = { ...home, yaw, pitch: 0.45, dx: 0.12, dy: -0.06 };
      const anchor = project(point, view, size);
      const zoomed = zoomAt(view, 2, anchor, size);
      const pos = project(point, zoomed, size);
      expect(pos.x).toBeCloseTo(anchor.x);
      expect(pos.y).toBeCloseTo(anchor.y);
      const moved = project(dragNode(point, zoomed, size, 22, -16), zoomed, size);
      expect(moved.x).toBeCloseTo(pos.x + 22);
      expect(moved.y).toBeCloseTo(pos.y - 16);
      expect(moved.z).toBeCloseTo(pos.z);
      expect(zoomAt(view, 0, anchor, size).zoom).toBe(minZoom);
      expect(zoomAt(view, 1000, anchor, size).zoom).toBe(maxZoom);
    }
  });
  it('resolves a static source ID, retains coverage constraints and respects lens and direction', () => {
    const result = sampleView(sample, 'measure-net-revenue', 'USAGE_IMPACT', 3, 'UPSTREAM');
    expect(result.focusNodeId).toBe('graph-measure-finance');
    expect(result.nodes.map((n) => n.id)).toContain('graph-report-executive');
    expect(result.coverage).toMatchObject({
      state: 'PARTIAL',
      capped: true,
      limitations: expect.arrayContaining(['Synthetic sample']),
    });
    const downstream = sampleView(sample, 'measure-net-revenue', 'DEPENDENCIES', 3, 'DOWNSTREAM');
    expect(downstream.nodes.map((n) => n.id)).not.toContain('graph-report-executive');
    expect(downstream.edges.some((e) => e.type === 'DEPENDS_ON')).toBe(true);
    expect(sampleView(result, estate, 'BUSINESS', 1, 'BOTH')).toBe(result);
    expect(sampleView(sample, 'missing', 'BUSINESS', 2, 'BOTH').coverage.limitations[0]).toMatch(
      /outside the demo sample/,
    );
  });
});
