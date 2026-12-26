import { AddRegular, SubtractRegular } from '@fluentui/react-icons';
import type { CSSProperties } from 'react';
import type { DiagramNode } from './scene.js';
import { kindLabel } from './marks.js';
import type { Card } from './flow-layout.js';

export interface Drill {
  expanded: ReadonlySet<string>;
  children: ReadonlyMap<string, ReadonlySet<string>>;
  toggle: (id: string) => void;
}

// The flat diagram places controls on the outer edge. On the orbit view the
// renderer positions the same native buttons beside its projected captions.
function position(node: DiagramNode, card: Card): CSSProperties {
  const { x, y, width, height, center, kind } = card;
  if (center || kind === 'ReportVisual') return { left: x + width - 4, top: y + 4 };
  const left = node.record!.layout.x < 0 ? x + 18 : x + width;
  return { left, top: y + height / 2 };
}

export function NodeToggle({
  node,
  index,
  drill,
  card,
}: {
  node: DiagramNode;
  index: number;
  drill: Drill;
  card?: Card;
}) {
  const count = drill.children.get(node.id)?.size;
  if (!count) return null;
  const open = drill.expanded.has(node.id);
  const action = open ? 'Collapse' : 'Expand';
  const label = action + ' ' + node.label + ' · ' + kindLabel(node.kind);
  const detail = count + (count === 1 ? ' connection' : ' connections');
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      aria-description={detail}
      title={label + ' · ' + detail}
      data-drill={index}
      className={'node-toggle' + (card ? '' : ' orbit-toggle')}
      style={card ? position(node, card) : undefined}
      onClick={() => drill.toggle(node.id)}
    >
      {open ? <SubtractRegular aria-hidden /> : <AddRegular aria-hidden />}
    </button>
  );
}
