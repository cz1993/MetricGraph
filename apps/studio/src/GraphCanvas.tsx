import type { ForceGraph3DInstance, LinkObject, NodeObject } from '3d-force-graph';
import type { GraphEdge, GraphNode, GraphViewModel } from '@metricgraph/contracts';
import { useEffect, useMemo, useRef } from 'react';

const nodeColors: Record<string, string> = {
  DataProduct: '#50e5d6',
  KPIConcept: '#45df76',
  KPIContractVersion: '#50e5d6',
  KPIProjection: '#5db8ff',
  KPIVariant: '#aa83ff',
  ObservedMeasure: '#75a9bd',
  SemanticModel: '#7a8ca4',
  Report: '#3f9cff',
  SandboxMetric: '#e0a4ff',
  ContextSlice: '#8bc6ff',
  Workspace: '#8dc8ff',
};

function textProperty(value: unknown, fallback: string) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  return fallback;
}

function colorForNode(node: GraphNode) {
  if (node.kind === 'ObservedMeasure') {
    const status = textProperty(node.properties.status ?? node.properties.conformance, '');
    if (/CONFLICT/i.test(status)) return '#ff5f72';
    if (/DUPLICATE|REPLICATED|Unmapped duplicate/i.test(status)) return '#ffb454';
    if (/GOVERNED_KPI|KPI_CANDIDATE/i.test(status)) return '#45df76';
    if (/PLACEHOLDER/i.test(status)) return '#9aa7b2';
  }
  return nodeColors[node.kind] ?? '#a9b5c4';
}

export interface WorkspaceContainerSelection {
  key: string;
  name: string;
  workspaceId: string;
  reportCount: number;
  certifiedReports: number;
  promotedReports: number;
  unendorsedReports: number;
  orphanedReports: number;
  completeCoverageReports: number;
  semanticModels: string[];
  purposes: string[];
  governanceStatus: string;
  auditSignals: string[];
}

interface ForceNode extends NodeObject {
  id: string;
  label: string;
  kind: string;
  color: string;
  sourceNode?: GraphNode;
  workspace?: WorkspaceContainerSelection;
}

interface ForceLink extends LinkObject<ForceNode> {
  id: string;
  source: string | ForceNode;
  target: string | ForceNode;
  type: string;
  sourceEdge?: GraphEdge;
}

interface GraphProps {
  model: GraphViewModel;
  selectedId: string;
  onSelect: (id: string) => void;
  selectedWorkspaceKey?: string | null;
  onSelectWorkspace?: (workspace: WorkspaceContainerSelection) => void;
}

function renderedModelNodes(model: GraphViewModel) {
  if (model.nodes.length <= 700) return model.nodes;
  const selected = model.nodes.filter(({ id }) => id === model.focusNodeId);
  const anchors = model.nodes.filter(
    (node) => node.kind !== 'ObservedMeasure' && node.id !== model.focusNodeId,
  );
  const highlightedMeasures = model.nodes.filter((node) => {
    if (node.kind !== 'ObservedMeasure') return false;
    const status = textProperty(node.properties.status ?? node.properties.conformance, '');
    return /GOVERNED_KPI|CONFLICT|DUPLICATE|REPLICATED/i.test(status);
  });
  const supportMeasures = model.nodes.filter((node) => node.kind === 'ObservedMeasure');
  const deduped = new Map<string, GraphNode>();
  [
    ...selected,
    ...anchors,
    ...highlightedMeasures.slice(0, 340),
    ...supportMeasures.slice(0, 120),
  ].forEach((node) => deduped.set(node.id, node));
  return [...deduped.values()];
}

function workspaceSelections(nodes: GraphNode[], edges: GraphEdge[]) {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const purposeByReportId = new Map(
    edges
      .filter((edge) => edge.type === 'PUBLISHES_REPORT')
      .flatMap((edge) => {
        const source = nodesById.get(edge.sourceNodeId);
        const target = nodesById.get(edge.targetNodeId);
        return source?.kind === 'DataProduct' && target?.kind === 'Report'
          ? ([[target.id, source.label]] as Array<[string, string]>)
          : [];
      }),
  );
  const groups = nodes
    .filter((node) => node.kind === 'Report')
    .reduce((result, node) => {
      const workspaceId = textProperty(node.properties.workspaceId, 'unknown-workspace');
      const name = textProperty(
        node.properties.workspaceName ?? node.properties.workspaceId,
        'Workspace',
      );
      const key = `${workspaceId}:${name}`;
      const current = result.get(key) ?? { key, name, workspaceId, reports: [] };
      current.reports.push(node);
      result.set(key, current);
      return result;
    }, new Map<string, { key: string; name: string; workspaceId: string; reports: GraphNode[] }>());

  return [...groups.values()].map(({ key, name, workspaceId, reports }) => {
    const endorsements = reports.map((node) =>
      textProperty(node.properties.endorsement, 'None').toLowerCase(),
    );
    const certifiedReports = endorsements.filter((value) => value === 'certified').length;
    const promotedReports = endorsements.filter((value) => value === 'promoted').length;
    const orphanedReports = reports.filter((node) =>
      textProperty(node.properties.semanticModelId, '').includes('Missing datasetId'),
    ).length;
    const completeCoverageReports = reports.filter(
      (node) => textProperty(node.properties.coverage, '') === 'COMPLETE',
    ).length;
    const unendorsedReports = reports.length - certifiedReports - promotedReports;
    const selection: WorkspaceContainerSelection = {
      key,
      name,
      workspaceId,
      reportCount: reports.length,
      certifiedReports,
      promotedReports,
      unendorsedReports,
      orphanedReports,
      completeCoverageReports,
      semanticModels: [
        ...new Set(
          reports.map((node) => textProperty(node.properties.semanticModelName, 'Unknown model')),
        ),
      ],
      purposes: [
        ...new Set(reports.flatMap((node) => purposeByReportId.get(node.id) ?? [])),
      ].sort(),
      governanceStatus:
        orphanedReports > 0
          ? 'Lineage remediation required'
          : certifiedReports === reports.length
            ? 'Certified workspace reporting'
            : certifiedReports + promotedReports > 0
              ? 'Mixed endorsement posture'
              : 'Unendorsed reporting surface',
      auditSignals: [
        `${reports.length} report(s) in workspace`,
        `${completeCoverageReports}/${reports.length} with complete metadata coverage`,
        orphanedReports
          ? `${orphanedReports} report(s) missing semantic model lineage`
          : 'All reports have semantic model lineage',
        certifiedReports || promotedReports
          ? `${certifiedReports} certified · ${promotedReports} promoted`
          : 'No Power BI report endorsement captured',
      ],
    };
    return { selection, reports };
  });
}

export function graphNodeVolume(kind: string) {
  if (kind === 'DataProduct') return 64;
  if (kind === 'KPIConcept') return 36;
  if (kind === 'Workspace') return 27;
  if (kind === 'KPIContractVersion' || kind === 'KPIVariant') return 12;
  if (kind === 'Report' || kind === 'SemanticModel') return 8;
  if (kind === 'ObservedMeasure') return 1;
  return 4;
}

function endpointId(endpoint: ForceLink['source']) {
  return typeof endpoint === 'object' ? endpoint.id : String(endpoint);
}

function linkColor(link: ForceLink) {
  if (link.type === 'CONFLICTS_WITH') return '#ff5f72';
  if (link.type === 'SIMILAR_TO') return '#ffb454';
  if (link.type === 'CONTAINS_REPORT') return '#3f9cff';
  if (link.type === 'IMPLEMENTS') return '#45d6c7';
  return '#466477';
}

function focusCamera(graph: ForceGraph3DInstance<ForceNode, ForceLink>, node: ForceNode) {
  const { x = 0, y = 0, z = 0 } = node;
  const distance = 90;
  const magnitude = Math.hypot(x, y, z);
  const ratio = magnitude ? 1 + distance / magnitude : 1;
  graph.cameraPosition(
    magnitude ? { x: x * ratio, y: y * ratio, z: z * ratio } : { x: 0, y: 0, z: distance },
    { x, y, z },
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 850,
  );
}

export function GraphCanvas({
  model,
  selectedId,
  selectedWorkspaceKey = null,
  onSelect,
  onSelectWorkspace,
}: GraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<ForceGraph3DInstance<ForceNode, ForceLink> | null>(null);
  const selectedIdRef = useRef(selectedId);
  const selectedWorkspaceKeyRef = useRef(selectedWorkspaceKey);
  const hoverNodeIdRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  const onSelectWorkspaceRef = useRef(onSelectWorkspace);

  selectedIdRef.current = selectedId;
  selectedWorkspaceKeyRef.current = selectedWorkspaceKey;
  onSelectRef.current = onSelect;
  onSelectWorkspaceRef.current = onSelectWorkspace;

  const graphData = useMemo(() => {
    const visibleNodes = renderedModelNodes(model);
    const visibleNodeIds = new Set(visibleNodes.map(({ id }) => id));
    const visibleEdges = model.edges.filter(
      ({ sourceNodeId, targetNodeId }) =>
        visibleNodeIds.has(sourceNodeId) && visibleNodeIds.has(targetNodeId),
    );
    const workspaces = workspaceSelections(visibleNodes, visibleEdges);
    const nodes: ForceNode[] = visibleNodes.map((node) => ({
      id: node.id,
      label: node.label,
      kind: node.kind,
      color: colorForNode(node),
      sourceNode: node,
      x: node.layout.x,
      y: node.layout.y,
      z: node.layout.z,
    }));
    const links: ForceLink[] = visibleEdges.map((edge) => ({
      id: edge.id,
      source: edge.sourceNodeId,
      target: edge.targetNodeId,
      type: edge.type,
      sourceEdge: edge,
    }));
    for (const { selection, reports } of workspaces) {
      const workspaceNodeId = `workspace::${selection.key}`;
      nodes.push({
        id: workspaceNodeId,
        label: selection.name,
        kind: 'Workspace',
        color: nodeColors.Workspace!,
        workspace: selection,
        x: reports.reduce((sum, report) => sum + report.layout.x, 0) / reports.length,
        y: reports.reduce((sum, report) => sum + report.layout.y, 0) / reports.length,
        z: reports.reduce((sum, report) => sum + report.layout.z, 0) / reports.length,
      });
      for (const report of reports) {
        links.push({
          id: `${workspaceNodeId}::${report.id}`,
          source: workspaceNodeId,
          target: report.id,
          type: 'CONTAINS_REPORT',
        });
      }
    }
    return { nodes, links };
  }, [model]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSelectedNode = (node: ForceNode) =>
      node.id === selectedIdRef.current || node.workspace?.key === selectedWorkspaceKeyRef.current;
    const isActiveLink = (link: ForceLink) => {
      const source = endpointId(link.source);
      const target = endpointId(link.target);
      return (
        source === hoverNodeIdRef.current ||
        target === hoverNodeIdRef.current ||
        source === selectedIdRef.current ||
        target === selectedIdRef.current ||
        source === `workspace::${selectedWorkspaceKeyRef.current}` ||
        target === `workspace::${selectedWorkspaceKeyRef.current}`
      );
    };
    const labelFor = (node: ForceNode) => {
      const label = document.createElement('div');
      label.className = 'graph-tooltip';
      const kind = document.createElement('span');
      kind.textContent = node.kind;
      const name = document.createElement('strong');
      name.textContent = node.label;
      label.append(kind, name);
      return label;
    };

    let disposed = false;
    let observer: ResizeObserver | undefined;
    let graphForCleanup: ForceGraph3DInstance<ForceNode, ForceLink> | undefined;
    let initialFitTimer: number | undefined;

    void import('3d-force-graph').then(({ default: ForceGraph3D }) => {
      if (disposed) return;
      const graph = new ForceGraph3D(element, {
        controlType: 'orbit',
      }) as unknown as ForceGraph3DInstance<ForceNode, ForceLink>;
      graphForCleanup = graph;
      graphRef.current = graph;
      graph
        .backgroundColor('#071018')
        .showNavInfo(false)
        .nodeId('id')
        .nodeLabel(labelFor)
        .nodeColor((node) => (isSelectedNode(node) ? '#f2fffd' : node.color))
        .nodeVal((node) => graphNodeVolume(node.kind) * (isSelectedNode(node) ? 1.8 : 1))
        .nodeOpacity(0.92)
        .nodeResolution(16)
        .linkColor(linkColor)
        .linkOpacity(0.46)
        .linkWidth((link) =>
          isActiveLink(link) ? 2.8 : link.type === 'CONTAINS_REPORT' ? 0.7 : 1.2,
        )
        .linkDirectionalArrowLength((link) => (link.type === 'CONTAINS_REPORT' ? 2 : 4))
        .linkDirectionalArrowRelPos(0.9)
        .linkDirectionalParticles((link) => (!reducedMotion && isActiveLink(link) ? 3 : 0))
        .linkDirectionalParticleWidth(2.2)
        .linkDirectionalParticleSpeed(0.005)
        .warmupTicks(80)
        .cooldownTicks(180)
        .d3VelocityDecay(0.34)
        .onNodeHover((node) => {
          hoverNodeIdRef.current = node?.id ?? null;
          element.style.cursor = node ? 'pointer' : 'grab';
          graph
            .nodeColor(graph.nodeColor())
            .linkWidth(graph.linkWidth())
            .linkDirectionalParticles(graph.linkDirectionalParticles());
        })
        .onNodeClick((node) => {
          if (node.workspace) onSelectWorkspaceRef.current?.(node.workspace);
          else if (node.sourceNode) onSelectRef.current(node.sourceNode.id);
          focusCamera(graph, node);
        })
        .onNodeDragEnd((node) => {
          node.fx = node.x ?? 0;
          node.fy = node.y ?? 0;
          node.fz = node.z ?? 0;
        })
        .onEngineStop(() => graph.zoomToFit(reducedMotion ? 0 : 650, 72));

      const linkForce = graph.d3Force('link') as
        { distance?: (value: number) => unknown } | undefined;
      linkForce?.distance?.(54);
      graph.graphData(graphData);

      const resize = () => {
        graph.width(element.clientWidth).height(element.clientHeight);
      };
      observer = new ResizeObserver(resize);
      observer.observe(element);
      resize();
      initialFitTimer = window.setTimeout(() => graph.zoomToFit(reducedMotion ? 0 : 500, 72), 350);
    });

    return () => {
      disposed = true;
      if (initialFitTimer !== undefined) window.clearTimeout(initialFitTimer);
      observer?.disconnect();
      graphRef.current = null;
      graphForCleanup?._destructor();
    };
  }, [graphData]);

  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;
    graph
      .nodeColor(graph.nodeColor())
      .nodeVal(graph.nodeVal())
      .linkWidth(graph.linkWidth())
      .linkDirectionalParticles(graph.linkDirectionalParticles());
  }, [selectedId, selectedWorkspaceKey]);

  return (
    <div className="force-graph-shell">
      <div
        ref={containerRef}
        className="force-graph-canvas"
        role="img"
        aria-label={`Interactive 3D MetricGraph with ${model.nodes.length} nodes and ${model.edges.length} relationships`}
      />
      <label className="graph-node-finder">
        <span>Find node</span>
        <select
          value={selectedWorkspaceKey ? `workspace::${selectedWorkspaceKey}` : selectedId}
          onChange={(event) => {
            const node = graphData.nodes.find(({ id }) => id === event.target.value);
            if (!node) return;
            if (node.workspace) onSelectWorkspace?.(node.workspace);
            else if (node.sourceNode) onSelect(node.sourceNode.id);
            const graph = graphRef.current;
            if (graph) focusCamera(graph, node);
          }}
        >
          <option value="">Choose a node…</option>
          {graphData.nodes
            .slice()
            .sort((left, right) => left.label.localeCompare(right.label))
            .map((node) => (
              <option key={node.id} value={node.id}>
                {node.label} · {node.kind}
              </option>
            ))}
        </select>
      </label>
    </div>
  );
}
