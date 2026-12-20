// Draw each marker on a 40-unit square for the canvas, its key and the page illustrations.
type Layer = {
  path: string;
  fill?: 'paper' | 'ink';
  width?: number;
  light?: boolean;
  opacity?: number;
};
const disc = 'M39 20A19 19 0 1 1 1 20A19 19 0 1 1 39 20Z';
const marks = {
  globe: [
    { path: disc, fill: 'paper', width: 1.9 },
    {
      path: 'M20 1C-1 7 -1 33 20 39C41 33 41 7 20 1 M20 1C11 9 11 31 20 39C29 31 29 9 20 1 M20 1V39 M4 10Q20 20 36 10M8 5Q20 12 32 5M1 18Q20 29 39 18',
      width: 1.1,
    },
    { path: 'M1 20Q20 32 39 20A19 19 0 0 1 1 20Z', fill: 'ink' },
    { path: 'M3 26Q20 36 37 26M7 32Q20 39 33 32', width: 1, light: true, opacity: 0.8 },
  ],
  facet: [
    { path: 'M20 1L37 20 20 39 3 20Z', fill: 'paper', width: 2 },
    { path: 'M3 20L24 26 20 39Z', fill: 'ink' },
    { path: 'M20 1L37 20 24 26Z', fill: 'ink', opacity: 0.68 },
    { path: 'M37 20L20 39 24 26Z', fill: 'ink', opacity: 0.35 },
    {
      path: 'M20 1L24 26 3 20M37 20L24 26 20 39 M16 6L21 9M13 10L22 14M10 14L23 19M7 17L23 23',
      width: 1.2,
    },
  ],
  cube: [
    { path: 'M20 1L37 10V30L20 39 3 30V10Z', fill: 'paper', width: 2.2 },
    { path: 'M3 10L20 19V39L3 30Z', fill: 'ink' },
    { path: 'M37 10L20 19V39L37 30Z', fill: 'ink', opacity: 0.55 },
    {
      path: 'M4 16L19 24M4 21L19 29M4 26L19 34M25 17V35M30 15V33M34 13V30',
      width: 0.9,
      light: true,
      opacity: 0.58,
    },
    { path: 'M3 10L20 19 37 10 M20 19V39 M7 8L24 17 M11 6L28 15 M15 4L32 13', width: 1.3 },
  ],
  dot: [
    { path: disc, fill: 'paper', width: 3 },
    { path: 'M33 20A13 13 0 1 1 7 20A13 13 0 1 1 33 20Z', fill: 'ink' },
  ],
  square: [
    { path: 'M4 4H36V36H4Z', fill: 'paper', width: 3 },
    { path: 'M11 11H29V29H11Z', fill: 'ink' },
  ],
} satisfies Record<string, Layer[]>;
export type Mark = keyof typeof marks;
export type Tone = 'ink' | 'blue' | 'cyan' | 'violet' | 'amber' | 'red' | 'slate';
export type SymbolStyle = { mark: Mark; tone: Tone };
export function layers(mark: Mark): Layer[] {
  return marks[mark];
}

export function DiagramSymbol({
  mark,
  tone,
  size = 20,
  x,
  y,
}: SymbolStyle & {
  size?: number;
  x?: number;
  y?: number;
}) {
  return (
    <svg
      viewBox="0 0 40 40"
      width={size}
      height={size}
      x={x}
      y={y}
      aria-hidden="true"
      style={{ color: 'var(--map-' + tone + ')' }}
    >
      <g transform={mark === 'globe' ? 'rotate(-24 20 20)' : undefined}>
        {layers(mark).map((layer, i) => (
          <path
            key={i}
            d={layer.path}
            opacity={layer.opacity}
            fill={
              layer.fill === 'paper' ? 'var(--map-paper)' : layer.fill ? 'currentColor' : 'none'
            }
            stroke={layer.light ? 'var(--map-paper)' : 'currentColor'}
            strokeWidth={layer.width ?? 1}
            strokeLinejoin="round"
          />
        ))}
      </g>
    </svg>
  );
}
