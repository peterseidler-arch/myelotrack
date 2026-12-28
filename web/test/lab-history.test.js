import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLabHistory } from '../src/lib/lab-history.js';
import { mergeIntoLabs, resultsBySource } from '../src/lib/lab-merge.js';
import { dayKey } from '../src/lib/mychart/parse.js';
import { buildLabs } from '../src/data/labs.js';

// Invented values — real results are PHI and never belong in this repo.
const row = (extra = {}) => ({
  day: '2026-01-05',
  source: 'msk',
  analyte: 'ldh',
  value: 300,
  unit: 'U/L',
  refLow: 130,
  refHigh: 250,
  ...extra,
});
const file = (results, extra = {}) =>
  JSON.stringify({ format: 'myelotrack-labs', version: 1, results, ...extra });

test('reads results with their own source, day, range and qualifier', () => {
  const { kind, results, skipped } = parseLabHistory(
    file([
      row(),
      row({
        source: 'quest',
        analyte: 'egfr',
        value: 60,
        unit: undefined,
        refLow: 60,
        refHigh: null,
        qualifier: '>=',
      }),
    ]),
  );
  assert.equal(kind, 'history');
  assert.deepEqual(skipped, []);
  assert.equal(results.length, 2);
  assert.equal(dayKey(results[0].collectedAt), '2026-01-05');
  assert.equal(results[0].dateOnly, true);
  assert.equal(results[0].source, 'msk');
  assert.equal(results[1].source, 'quest');
  assert.equal(results[1].qualifier, '>=');
  assert.equal(results[1].refHigh, null);
});

test('skips rows it cannot trust instead of guessing', () => {
  const bad = [
    row({ analyte: 'nope' }),
    row({ analyte: 'toString' }),
    row({ source: 'elsewhere' }),
    row({ day: '2026-02-30' }),
    row({ day: '01/05/2026' }),
    row({ value: '300' }),
    row({ unit: 'mg/dL' }),
    row({ refHigh: 'high' }),
    row({ qualifier: '~' }),
    null,
  ];
  const { results, skipped } = parseLabHistory(file([...bad, row()]));
  assert.equal(results.length, 1);
  assert.equal(skipped.length, bad.length);
});

test('other files are reported as unknown', () => {
  for (const text of [
    'not json',
    '[]',
    'null',
    file([], { format: 'x' }),
    file([], { version: 2 }),
    file('x'),
  ]) {
    assert.equal(parseLabHistory(text).kind, 'unknown');
  }
});

test('groups by source: same test, same day, two labs both survive', () => {
  const history = parseLabHistory(file([row(), row({ source: 'quest', value: 310 })]));
  const pdf = {
    results: [
      {
        ...history.results[0],
        source: undefined,
        dateOnly: false,
        collectedAt: new Date(2026, 0, 5, 9, 30),
      },
    ],
  };
  const groups = new Map(resultsBySource([history, pdf], 'msk'));
  assert.equal(groups.get('quest').length, 1);
  // The printout's exact time wins over the history file's date-only row.
  assert.equal(groups.get('msk').length, 1);
  assert.equal(groups.get('msk')[0].dateOnly, false);
});

test('offline merge replaces sample draws and does not duplicate', () => {
  const labs = buildLabs();
  const samplePlatelets = labs.platelets.series.length;
  const { results } = parseLabHistory(
    file([
      row({
        analyte: 'hemoglobin',
        value: 12,
        unit: 'g/dL',
        refLow: 12.5,
        refHigh: 16.2,
      }),
      row(),
    ]),
  );
  mergeIntoLabs(labs, results, 'msk');
  mergeIntoLabs(labs, results, 'msk');
  assert.deepEqual(
    labs.hemoglobin.series.map((p) => p.value),
    [12],
  );
  assert.equal(labs.hemoglobin.refLow, 12.5);
  assert.equal(labs.ldh.series.length, 1);
  // A test the import doesn't cover keeps its samples.
  assert.equal(labs.platelets.series.length, samplePlatelets);
});
