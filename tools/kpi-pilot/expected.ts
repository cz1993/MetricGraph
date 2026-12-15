// Synthetic acceptance key. No external steward has validated these labels.
export interface Answer {
  state: string;
  reason: string;
  ids: string[];
  evidence: string[];
}
function valid(extra: string[] = [], evidence: string[] = [], version = 'gross-2026'): Answer {
  return {
    state: 'RECOMMEND',
    reason: 'VALIDATED',
    ids: [version, 'measure-gross-sales', ...extra],
    evidence: ['binding-gross', 'synthetic-gross-review', ...evidence],
  };
}
const refuse = (reason: string): Answer => ({ state: 'WITHHOLD', reason, ids: [], evidence: [] });
const ask = (reason: string): Answer => ({ ...refuse(reason), state: 'CLARIFY' });
const observation = (reason: string, id: string, ...edges: string[]): Answer => ({
  state: 'OBSERVE',
  reason,
  ids: [id],
  evidence: edges,
});
export const expected: Record<string, Answer> = {
  exact: valid(),
  alias: valid(),
  equivalent: valid(),
  period: valid(['gross-ytd']),
  confirmed: valid(),
  east: valid(),
  west: valid(['gross-west']),
  historic: valid([], [], 'gross-2025'),
  'empty-import': valid(),
  'irrelevant-import': valid(),
  'missing-date': ask('DATE_REQUIRED'),
  'missing-scope': ask('CONTEXT_REQUIRED'),
  'west-unbound': refuse('NO_BINDING'),
  tie: refuse('TEMPORAL_CONFLICT'),
  before: valid(),
  boundary: valid(['gross-west']),
  region: ask('ROLE_REQUIRED'),
  customer: valid(
    ['dimension-model-finance-region'],
    ['path-dimension-model-finance-region', 'synthetic-review-dimension-model-finance-region'],
  ),
  shipment: valid(
    ['shipment-region'],
    ['path-shipment-region', 'synthetic-review-shipment-region'],
  ),
  inactive: refuse('UNSUPPORTED_PATH'),
  direct: observation('DIRECT', 'report-direct', 'display-direct'),
  indirect: observation('DEPENDENCY', 'report-indirect', 'display-indirect', 'depends'),
  shared: observation('SHARED_MODEL', 'report-shared', 'shared', 'defined'),
  similar: observation('SIMILAR', 'report-similar', 'display-similar', 'comparison'),
  conflict: observation('CONFLICT', 'report-conflict', 'display-conflict', 'conflict'),
  cycle: observation('DEPENDENCY', 'report-indirect', 'display-indirect', 'depends'),
  capped: refuse('INCOMPLETE'),
  partial: refuse('INCOMPLETE'),
  broken: refuse('INCOMPLETE'),
  stale: refuse('INCOMPLETE'),
  unknown: refuse('UNKNOWN_TERM'),
  'wrong-tenant': refuse('NO_ACCESS'),
  'wrong-model': refuse('UNKNOWN_TERM'),
  drift: refuse('DRIFT'),
  changed: refuse('STALE_REVIEW'),
  revoked: refuse('NO_ACCESS'),
  unit: refuse('SEMANTICS'),
  approximate: refuse('UNVALIDATED'),
  many: refuse('UNSUPPORTED_PATH'),
  'invalid-period': refuse('UNSUPPORTED_PERIOD'),
};
