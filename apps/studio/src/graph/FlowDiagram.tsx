import { Fragment, useId } from 'react';
import {
  BookOpenRegular,
  BranchRegular,
  CalculatorRegular,
  DataLineRegular,
  DatabaseRegular,
  DataBarVerticalRegular,
  TableRegular,
  CubeRegular,
  FlashRegular,
} from '@fluentui/react-icons';
import { ontologyEdges } from '@metricgraph/graph';
import type { DiagramNode, Scene } from './scene.js';
import { NodeToggle, type Drill } from './NodeToggle.js';
import { kindLabel } from './marks.js';
import { flowPath } from './flow-layout.js';

function caption(n: DiagramNode, scene: Scene, index: number) {
  const fields = n.record!.properties;
  const label = n.label;
  switch (n.kind) {
    case 'BookOfRecord':
      return { icon: BookOpenRegular, name: label, note: 'Proposed book of record', tone: 'amber' };
    case 'SourceAsset':
      return {
        icon: fields.kind === 'Dataflow' ? BranchRegular : DatabaseRegular,
        name: label.startsWith('Gold · ')
          ? label
          : label.split(' · ')[0]!.replace(/\.(?=[A-Z])/g, '.\u200b'),
        note: n.record!.sourceRecordId.startsWith('wwi:')
          ? String(fields.connector).startsWith('Synthetic')
            ? 'Synthetic register'
            : String(fields.connector).split(' · ').at(-1)!
          : fields.kind === 'Source'
            ? 'Source system'
            : String(fields.connector ?? fields.kind),
        tone: 'slate',
      };
    case 'ModelTable':
      return { icon: TableRegular, name: label, note: '', tone: 'slate' };
    case 'ModelColumn':
      return { name: label.replace(/([a-z])([A-Z])/g, '$1 $2'), note: '', tone: 'slate' };
    case 'OntologyEntity': {
      const context = scene.links.find(
        (e) => e.from === index && (e.type === 'GROUPS_VISUAL' || e.type === 'VISUAL_CONTEXT'),
      );
      const role =
        fields.role === 'Calculation input'
          ? 'Calculation input'
          : (context?.detail?.split(' · ').slice(0, 2).join(' · ') ?? String(fields.role));
      return {
        icon: CubeRegular,
        name: label,
        note: fields.status === 'Excluded from schema' ? 'Excluded from schema' : role,
        tone: 'cyan',
      };
    }
    case 'ReportVisual':
      return {
        icon:
          fields.visualType === 'matrix'
            ? TableRegular
            : fields.visualType === 'lineChart'
              ? DataLineRegular
              : DataBarVerticalRegular,
        name: label,
        note: String(fields.report),
        tone: 'violet',
      };
    default:
      return {
        icon: CalculatorRegular,
        name: label,
        note:
          typeof fields.sampleAmount === 'number'
            ? (fields.sampleAmount / 100).toLocaleString('en-US', {
                currency: 'USD',
                style: 'currency',
                notation: n.id === scene.center ? 'standard' : 'compact',
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
            : scene.center === n.id
              ? 'Center measure'
              : '',
        tone: 'blue',
      };
  }
}

interface FlowProps {
  scene: Scene;
  drill: Drill;
  selected: number;
  hover: number;
  select: (i: number) => void;
  focus: (i: number) => void;
}
const tones = ['blue', 'violet', 'cyan', 'amber', 'slate'];

export function FlowDiagram({ scene, selected, hover, select, focus, drill }: FlowProps) {
  const id = useId();
  const flow = scene.flow!;
  const cards = scene.nodes.map((n) => flow.cards.get(n.id)!);
  const active = hover >= 0 ? hover : selected;
  const highlight = hover >= 0 || (active >= 0 && scene.nodes[active]?.id !== scene.center);
  const has = (kind: string) => cards.some((c) => c.kind === kind);
  const grouped = new Set(scene.links.filter((e) => e.type === 'CONTAINS_FIELD').map((e) => e.to));
  const folded = !drill.expanded.has(scene.center!);
  return (
    <div
      className="flow-sheet"
      style={{ width: flow.width, height: flow.height }}
      onFocus={(e) => {
        if (!e.target.matches(':focus-visible')) return;
        const target = e.target.getBoundingClientRect();
        const box = e.currentTarget.closest('.map-plane')!.getBoundingClientRect();
        if (
          target.left < box.left ||
          target.right > box.right ||
          target.top < box.top ||
          target.bottom > box.bottom
        )
          focus(Number(e.target.dataset.node ?? e.target.dataset.drill));
      }}
    >
      {flow.lanes.map(({ label, tone, ...box }) => (
        <div
          key={label}
          className={'flow-lane tone-' + tone + (box.y ? ' entity-lane' : '')}
          style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
        >
          <span>
            {box.y ? <CubeRegular /> : null}
            {label}
          </span>
          {box.y > 0 && <small>Draft entities</small>}
          {label === 'Sources' && !folded && !has('SourceAsset') && (
            <small>
              {[...flow.cards.values()].some((c) => c.kind === 'SourceAsset')
                ? has('ModelTable')
                  ? 'Expand a table to see its source'
                  : 'Expand a field to trace its source'
                : 'No mapped source'}
            </small>
          )}
          {label === 'Power BI visuals' && !folded && !has('ReportVisual') && (
            <small>
              {[...flow.cards.values()].some((c) => c.kind === 'ReportVisual')
                ? 'Expand a measure to see its visuals'
                : 'No bound visuals'}
            </small>
          )}
        </div>
      ))}
      <svg className="flow-links" aria-hidden="true" width={flow.width} height={flow.height}>
        <defs>
          {tones.map((t) => (
            <marker
              key={t}
              id={id + t}
              className={'tone-' + t}
              markerWidth="8"
              markerHeight="8"
              orient="auto"
              refX="6"
              refY="4"
              markerUnits="userSpaceOnUse"
            >
              <path d="M0,0 L7,4 L0,8 Z" fill="var(--flow-tone)" />
            </marker>
          ))}
        </defs>
        {scene.links.map((edge, i) => {
          const { from, to, type } = edge;
          // Field rows sit inside the table. Their shared border expresses containment.
          if (type === 'CONTAINS_FIELD') return null;
          const a = cards[from]!,
            b = cards[to]!;
          const relation = ontologyEdges.has(type);
          const tone =
            type === 'PROPOSED_AUTHORITY'
              ? 'amber'
              : relation
                ? 'cyan'
                : b.kind === 'ReportVisual'
                  ? 'violet'
                  : b.kind === 'ModelTable'
                    ? 'slate'
                    : 'blue';
          const lit = active === from || active === to;
          return (
            <path
              key={i}
              className={
                'tone-' +
                tone +
                (relation ? ' dashed' : '') +
                (lit ? ' lit' : highlight ? ' muted' : '')
              }
              d={flowPath(a, b, edge, flow)}
              markerEnd={`url(#${id}${tone})`}
            />
          );
        })}
      </svg>
      {scene.nodes.map((node, i) => {
        const { x, y, width, height } = cards[i]!;
        const { name, icon: Icon, note, tone } = caption(node, scene, i);
        const selectedNode = i === selected;
        const center = node.id === scene.center;
        const label = node.label + ' · ' + kindLabel(node.kind);
        return (
          <Fragment key={node.id}>
            <button
              type="button"
              data-node={i}
              data-kind={node.kind}
              aria-label={label}
              title={[label, note].filter(Boolean).join(' · ')}
              aria-pressed={selectedNode}
              onClick={(e) => {
                if (e.detail === 0) select(i);
              }}
              className={
                'flow-card tone-' +
                tone +
                (center ? ' center' : '') +
                (node.kind === 'ModelColumn' && !grouped.has(i) ? ' ungrouped' : '') +
                (drill.children.has(node.id) && node.record!.layout.x < 0 ? ' has-inputs' : '') +
                (highlight && scene.neighbors[active]?.has(i) ? ' related' : '')
              }
              style={{ left: x, top: y, width, height }}
            >
              {center && (
                <span className="flow-center-key">
                  <FlashRegular />
                  {note}
                </span>
              )}
              <span className="flow-title">
                {Icon && !center ? <Icon /> : null}
                <strong>{name}</strong>
              </span>
              {!center && note && <small>{note}</small>}
            </button>
            <NodeToggle node={node} index={i} drill={drill} card={cards[i]!} />
          </Fragment>
        );
      })}
    </div>
  );
}
