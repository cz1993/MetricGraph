import { Canvas } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import type { GraphEdge, GraphNode, GraphViewModel } from '@metricgraph/contracts';
import { useMemo, useRef } from 'react';

const nodeColors: Record<string, string> = {
  KPIConcept: '#23d7c5',
  KPIContractVersion: '#50e5d6',
  KPIProjection: '#5db8ff',
  KPIVariant: '#aa83ff',
  ObservedMeasure: '#75a9bd',
  SemanticModel: '#7a8ca4',
  Report: '#ffbf69',
  SandboxMetric: '#e0a4ff',
  ContextSlice: '#8bc6ff',
};

function colorFor(kind: string) {
  return nodeColors[kind] ?? '#a9b5c4';
}

function shapeFor(kind: string) {
  if (kind === 'KPIVariant') return '◆';
  if (kind === 'SemanticModel') return '▤';
  if (kind === 'Report') return '▰';
  if (kind === 'ContextSlice') return '■';
  if (kind === 'SandboxMetric') return '⬡';
  if (kind === 'KPIProjection') return '◌';
  return '●';
}

function Graph3DNode({
  node,
  selected,
  onSelect,
}: {
  node: GraphNode;
  selected: boolean;
  onSelect: () => void;
}) {
  const start = useRef<[number, number] | null>(null);
  const scale = node.kind === 'KPIConcept' ? 1.25 : node.kind === 'KPIContractVersion' ? 1 : 0.72;
  return (
    <group
      position={[node.layout.x / 55, node.layout.y / 55, node.layout.z / 55]}
      onPointerDown={(event) => {
        start.current = [event.clientX, event.clientY];
      }}
      onPointerUp={(event) => {
        const origin = start.current;
        start.current = null;
        if (origin && Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) < 5)
          onSelect();
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
    >
      <mesh scale={scale}>
        <sphereGeometry args={[0.31, 28, 28]} />
        <meshStandardMaterial
          color={colorFor(node.kind)}
          emissive={colorFor(node.kind)}
          emissiveIntensity={selected ? 0.65 : 0.16}
        />
      </mesh>
      {selected ? (
        <mesh scale={scale * 1.45}>
          <ringGeometry args={[0.28, 0.34, 36]} />
          <meshBasicMaterial color="#eafffc" transparent opacity={0.9} />
        </mesh>
      ) : null}
      <Html
        center
        position={[0, -0.58, 0]}
        transform={false}
        distanceFactor={9}
        zIndexRange={[20, 0]}
      >
        <button
          className={`graph-label ${selected ? 'selected' : ''}`}
          onClick={onSelect}
          aria-label={`Select ${node.label}, ${node.kind}`}
        >
          <span aria-hidden>{shapeFor(node.kind)}</span> {node.label}
        </button>
      </Html>
    </group>
  );
}

function ThreeGraph({ model, selectedId, onSelect }: GraphProps) {
  const byId = useMemo(() => new Map(model.nodes.map((node) => [node.id, node])), [model.nodes]);
  return (
    <Canvas orthographic={false} camera={{ position: [0, 2.5, 10], fov: 48 }} dpr={[1, 1.6]}>
      <color attach="background" args={['#091018']} />
      <ambientLight intensity={0.8} />
      <pointLight position={[5, 7, 8]} intensity={18} color="#91fff4" />
      {model.edges.map((edge) => {
        const source = byId.get(edge.sourceNodeId);
        const target = byId.get(edge.targetNodeId);
        if (!source || !target) return null;
        return (
          <Line
            key={edge.id}
            points={[
              [source.layout.x / 55, source.layout.y / 55, source.layout.z / 55],
              [target.layout.x / 55, target.layout.y / 55, target.layout.z / 55],
            ]}
            color={edge.type === 'CONFLICTS_WITH' ? '#ff6b7d' : '#385465'}
            lineWidth={edge.type === 'IMPLEMENTS' ? 1.8 : 1}
            dashed={['VARIANT_OF', 'SIMILAR_TO', 'DERIVED_FROM'].includes(edge.type)}
          />
        );
      })}
      {model.nodes.map((node) => (
        <Graph3DNode
          key={node.id}
          node={node}
          selected={node.id === selectedId}
          onSelect={() => onSelect(node.id)}
        />
      ))}
      <OrbitControls
        makeDefault
        enableDamping={!window.matchMedia('(prefers-reduced-motion: reduce)').matches}
        minDistance={4.5}
        maxDistance={22}
        minPolarAngle={Math.PI * 0.14}
        maxPolarAngle={Math.PI * 0.78}
        autoRotate={false}
      />
    </Canvas>
  );
}

interface GraphProps {
  model: GraphViewModel;
  selectedId: string;
  onSelect: (id: string) => void;
}

function normalize2d(nodes: GraphNode[], width: number, height: number) {
  const xs = nodes.map((node) => node.layout.x);
  const ys = nodes.map((node) => node.layout.y);
  const minX = Math.min(...xs, -1);
  const maxX = Math.max(...xs, 1);
  const minY = Math.min(...ys, -1);
  const maxY = Math.max(...ys, 1);
  return new Map(
    nodes.map((node) => [
      node.id,
      {
        x: 70 + ((node.layout.x - minX) / Math.max(1, maxX - minX)) * (width - 140),
        y: 55 + ((node.layout.y - minY) / Math.max(1, maxY - minY)) * (height - 110),
      },
    ]),
  );
}

export function TwoGraph({ model, selectedId, onSelect }: GraphProps) {
  const width = 940;
  const height = 560;
  const positions = normalize2d(model.nodes, width, height);
  return (
    <svg
      className="graph-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-labelledby="graph-title graph-description"
    >
      <title id="graph-title">Focused MetricGraph relationship map</title>
      <desc id="graph-description">
        A keyboard-accessible map with {model.nodes.length} nodes and {model.edges.length}{' '}
        relationships.
      </desc>
      <defs>
        <filter id="node-glow">
          <feGaussianBlur stdDeviation="5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 Z" fill="#547082" />
        </marker>
      </defs>
      {model.edges.map((edge: GraphEdge) => {
        const source = positions.get(edge.sourceNodeId);
        const target = positions.get(edge.targetNodeId);
        if (!source || !target) return null;
        return (
          <g key={edge.id}>
            <line
              x1={source.x}
              y1={source.y}
              x2={target.x}
              y2={target.y}
              className={`graph-edge ${edge.type.toLowerCase()}`}
              markerEnd="url(#arrow)"
            />
            <text
              x={(source.x + target.x) / 2}
              y={(source.y + target.y) / 2 - 6}
              className="edge-label"
            >
              {edge.type.replaceAll('_', ' ')}
            </text>
          </g>
        );
      })}
      {model.nodes.map((node) => {
        const position = positions.get(node.id);
        if (!position) return null;
        const selected = selectedId === node.id;
        return (
          <g
            key={node.id}
            className={`graph-node ${selected ? 'selected' : ''}`}
            transform={`translate(${position.x} ${position.y})`}
            role="button"
            tabIndex={0}
            aria-label={`Select ${node.label}, ${node.kind}`}
            onClick={() => onSelect(node.id)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') onSelect(node.id);
            }}
          >
            {node.kind === 'KPIVariant' ? (
              <rect
                x="-15"
                y="-15"
                width="30"
                height="30"
                rx="3"
                transform="rotate(45)"
                fill={colorFor(node.kind)}
              />
            ) : node.kind === 'Report' || node.kind === 'SemanticModel' ? (
              <rect x="-24" y="-16" width="48" height="32" rx="8" fill={colorFor(node.kind)} />
            ) : (
              <circle r={node.kind === 'KPIConcept' ? 22 : 15} fill={colorFor(node.kind)} />
            )}
            {selected ? <circle r="29" className="focus-ring" /> : null}
            <text
              y={node.kind === 'KPIConcept' ? 42 : 34}
              textAnchor="middle"
              className="node-label"
            >
              {node.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function GraphTable({ model, selectedId, onSelect }: GraphProps) {
  const byId = new Map(model.nodes.map((node) => [node.id, node]));
  return (
    <div className="table-wrap graph-table-wrap">
      <table>
        <thead>
          <tr>
            <th>Source</th>
            <th>Relationship</th>
            <th>Target</th>
            <th>Evidence</th>
          </tr>
        </thead>
        <tbody>
          {model.edges.map((edge) => (
            <tr
              key={edge.id}
              className={
                selectedId === edge.sourceNodeId || selectedId === edge.targetNodeId
                  ? 'selected-row'
                  : ''
              }
            >
              <td>
                <button className="table-link" onClick={() => onSelect(edge.sourceNodeId)}>
                  {byId.get(edge.sourceNodeId)?.label}
                </button>
              </td>
              <td>
                <StatusEdge edge={edge} />
              </td>
              <td>
                <button className="table-link" onClick={() => onSelect(edge.targetNodeId)}>
                  {byId.get(edge.targetNodeId)?.label}
                </button>
              </td>
              <td>
                {edge.provenance.evidenceState.toLowerCase()} ·{' '}
                {Math.round(edge.provenance.confidence * 100)}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatusEdge({ edge }: { edge: GraphEdge }) {
  return <span className="edge-pill">{edge.type.replaceAll('_', ' ')}</span>;
}

export function GraphCanvas({ mode, ...props }: GraphProps & { mode: '2d' | '3d' | 'table' }) {
  if (mode === '3d') return <ThreeGraph {...props} />;
  if (mode === 'table') return <GraphTable {...props} />;
  return <TwoGraph {...props} />;
}
