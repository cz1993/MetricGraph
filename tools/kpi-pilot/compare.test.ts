import { compare } from './compare.js';
import { cases } from './cases.js';
import { expected } from './expected.js';

it('checks every question and its evidence against the separate synthetic key', () => {
  expect(cases).toHaveLength(40);
  expect(cases.map((row) => row.id).sort()).toEqual(Object.keys(expected).sort());
  const result = compare();
  expect(result.summary[1]?.groups.clear).toBe(10);
  expect(result.summary[2]?.groups.impact).toBe(10);
  expect(result.summary[3]).toMatchObject({
    correct: 40,
    wrongTrustedSelections: 0,
    needlessRefusals: 0,
    disclosures: 0,
  });
  expect(result.answers.filter((row) => !row.results[3]?.correct)).toEqual([]);
});
