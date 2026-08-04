export const metricGraphTokens = {
  color: {
    background: '#071018',
    surface: '#0d1721',
    border: '#243846',
    text: '#f2f7f8',
    muted: '#94a9b5',
    governed: '#29d4c3',
    observed: '#5cb8ff',
    warning: '#ffbd66',
    sandbox: '#a987ff',
    conflict: '#ff7183',
  },
  radius: { control: 6, panel: 12 },
  graph: { ordinaryNodeLimit: 150, defaultDepth: 1, dragThresholdPx: 5 },
} as const;

export const trustDimensions = [
  'Business lifecycle',
  'Implementation conformance',
  'Fabric endorsement',
  'Technical validation',
  'Environment',
  'Evidence coverage',
] as const;
