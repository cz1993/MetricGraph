import { DiagramSymbol } from './DiagramSymbol.js';

export type Drawing =
  'catalog' | 'review' | 'trace' | 'compose' | 'experiment' | 'controls' | 'search';

// These are illustrations only. The inspector and the graph use the same
// symbols for actual metadata, with the evidence and counts alongside.
function DrawingContent({ kind }: { kind: Drawing }) {
  switch (kind) {
    case 'catalog':
      return (
        <>
          {[0, 1, 2].map((i) => (
            <g key={i} transform={`translate(0 ${i * -11})`}>
              <path fill="var(--bg)" d="M43 58 101 36 159 58 101 80Z" />
              <path fill="currentColor" fillOpacity=".10" d="m43 58 58 22 58-22v4l-58 22-58-22Z" />
              <path d="M101 80v4" />
            </g>
          ))}
          <path d="M43 36 23 36M159 36h20M101 8v58" className="construction" />
          <DiagramSymbol x={58} y={20} size={21} mark="facet" tone="slate" />
          <DiagramSymbol x={84} y={3} size={34} mark="facet" tone="blue" />
          <DiagramSymbol x={123} y={20} size={21} mark="facet" tone="slate" />
        </>
      );
    case 'review':
      return (
        <>
          <path d="M26 46H60L90 21H143L178 46 143 71H90L60 46" />
          <path d="M90 21v50M143 21v50M60 46h118" className="construction" />
          <DiagramSymbol mark="globe" tone="ink" x={14} y={30} size={32} />
          <DiagramSymbol mark="dot" tone="slate" x={82} y={13} size={16} />
          <DiagramSymbol mark="dot" tone="slate" x={82} y={63} size={16} />
          <DiagramSymbol mark="facet" tone="blue" x={128} y={6} size={30} />
          <DiagramSymbol mark="facet" tone="blue" x={128} y={56} size={30} />
          <circle cx={178} cy={46} r={5} fill="var(--bg)" />
        </>
      );
    case 'trace':
      return (
        <>
          <path d="M24 20H50Q58 20 58 28V64Q58 72 50 72H24M24 46H177M139 46V25Q139 19 145 19H174M139 46V67Q139 73 145 73H174" />
          <circle className="construction" cx="99" cy="46" r="34" />
          {[20, 46, 72].map((y) => (
            <DiagramSymbol key={y} mark="dot" tone="slate" size={14} x={18} y={y - 7} />
          ))}
          <DiagramSymbol mark="cube" tone="blue" size={46} x={76} y={23} />
          {[19, 46, 73].map((y) => (
            <DiagramSymbol key={y} mark="facet" tone="ink" size={22} x={162} y={y - 11} />
          ))}
        </>
      );
    case 'compose':
      return (
        <>
          <path d="M30 27H64V65H30M64 46H102" />
          <DiagramSymbol mark="facet" tone="blue" size={29} x={20} y={12} />
          <DiagramSymbol mark="cube" tone="slate" size={28} x={20} y={51} />
          <path d="M90 18h85v53H90zM90 28h85M121 28v43M114 78h37M132 71v7" />
          <path stroke="var(--accent)" strokeWidth="2" d="m130 53 11-8 8 4 17-13M130 61h36" />
          <path stroke="var(--map-ink)" d="M97 37h15M97 45h11M97 53h14" />
        </>
      );
    case 'experiment':
      return (
        <>
          <ellipse cx={100} cy={46} rx={79} ry={26} transform="rotate(-14 100 46)" />
          <ellipse
            className="construction"
            cx={100}
            cy={46}
            rx={79}
            ry={26}
            transform="rotate(14 100 46)"
          />
          <DiagramSymbol mark="globe" tone="ink" size={44} x={78} y={24} />
          <DiagramSymbol mark="cube" tone="blue" size={26} x={154} y={12} />
          <DiagramSymbol mark="facet" tone="violet" size={32} x={28} y={55} />
        </>
      );
    case 'controls':
      return (
        <>
          {[0, 1, 2].map((i) => (
            <g key={i} transform={`translate(0 ${i * 24})`}>
              <path d="M25 22H175M25 18v8M175 18v8" />
              <path
                className="construction"
                d="M40 17v10m10-10v10m10-10v10m10-10v10m10-10v10m10-10v10m10-10v10m10-10v10m10-10v10m10-10v10m10-10v10m10-10v10m10-10v10"
              />
              <DiagramSymbol
                mark="cube"
                tone={i === 1 ? 'ink' : 'blue'}
                x={[53, 124, 87][i]!}
                y={10}
                size={24}
              />
            </g>
          ))}
        </>
      );
    case 'search':
      return (
        <>
          <path
            d="M25 70 61 24 98 42 159 12M25 70l73-28 65 28M61 24l-37-1"
            className="construction"
          />
          <circle cx="98" cy="42" r="30" />
          <path d="m121 62 24 21" strokeWidth="4" stroke="var(--accent)" />
          <DiagramSymbol mark="facet" tone="blue" size={39} x={79} y={22} />
          <DiagramSymbol mark="dot" tone="slate" size={13} x={18} y={63} />
          <DiagramSymbol mark="cube" tone="slate" size={23} x={48} y={12} />
        </>
      );
  }
}

export function StudioDrawing({ kind }: { kind: Drawing }) {
  return (
    <svg
      className="studio-drawing"
      viewBox="0 0 200 92"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M1 6h10M6 1v10M189 6h10M194 1v10M1 86h10M6 81v10M189 86h10M194 81v10" opacity=".7" />
      <DrawingContent kind={kind} />
    </svg>
  );
}
