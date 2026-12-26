import { matchManifest, parseManifest, sampleOutput } from './manifest.js';
import type { ResolvedWorkspace } from '@metricgraph/contracts';
const rows = parseManifest(sampleOutput('fabric'), 'fabric');
it('imports only the specific projected workspace columns from each client', () => {
  expect(parseManifest(sampleOutput('powerbi'), 'powerbi')).toEqual(rows);
  expect(
    parseManifest(
      JSON.stringify({ Id: rows[0]!.id.toUpperCase(), Name: '  Finance  ' }),
      'powerbi',
    ),
  ).toEqual([{ id: rows[0]!.id, name: 'Finance' }]);
  expect(() => parseManifest(sampleOutput('powerbi'), 'fabric')).toThrow('displayName');
});
it('rejects login output, extra fields, malformed or oversized input, duplicates and control characters', () => {
  const row = { id: rows[0]!.id, displayName: 'Finance' };
  for (const value of [
    'Bearer example',
    '{"access_token":"example"}',
    'x'.repeat(512001),
    'not json',
    '[]',
    ...[
      null,
      { ...row, role: 'Admin' },
      { ...row, id: 'bad' },
      [row, row],
      { ...row, displayName: 'Sales\u202e' },
    ].map((x) => JSON.stringify(x)),
  ]) {
    expect(() => parseManifest(value, 'fabric')).toThrow();
  }
});
it('never substitutes a different workspace with the same name or a renamed ID', () => {
  const requested = rows.map((r) => ({ ...r, name: 'Sales' }));
  const resolution: ResolvedWorkspace = {
    inputName: 'Sales',
    workspaceId: null,
    displayName: 'Sales',
    message: null,
    status: 'AMBIGUOUS',
    candidates: requested.map((r) => ({
      workspaceId: r.id,
      displayName: r.name,
      capacityId: null,
      domainId: null,
    })),
  };
  expect(matchManifest(requested, [resolution]).map((r) => r.workspaceId)).toEqual(
    rows.map((r) => r.id),
  );
  resolution.candidates[0]!.displayName = 'Changed';
  expect(matchManifest(requested, [resolution])[0]).toMatchObject({
    status: 'INACCESSIBLE',
    workspaceId: null,
    candidates: [],
  });
  expect(matchManifest(requested, []).every((r) => r.status === 'INACCESSIBLE')).toBe(true);
});
