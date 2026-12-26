import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMyChartItems,
  parseRange,
  parseNumber,
  parseMyChartDate,
  matchAnalyte,
  mergeResults,
  unitMatches,
} from '../src/lib/mychart/parse.js';

// Synthetic fixtures that reproduce the *layout* of MyChart printouts (item
// positions as pdf.js reports them). Values and names are invented — real
// printouts are PHI and never belong in this repo.
const it = (x, y, str) => ({ x, y, str });
const banner = it(67, 14, 'Name: Test Patient | DOB: 01/01/1970 | MRN: 0000000');

/** One "Test Details" component box, as drawn in MyChart. */
function box(x, y, name, range, value, ticks, flag) {
  const items = [it(x, y, name), it(x, y + 14, `Normal range: ${range}`)];
  items.push(it(x + 140, y + 37, value));
  if (flag) items.push(it(x + 170, y + 37, flag));
  // Range-bar tick labels: drawn twice, below the value.
  for (const [tx, t] of ticks) items.push(it(tx, y + 81, t), it(tx, y + 81, t));
  return items;
}

function cbcDetails() {
  return [
    banner,
    it(28, 63, 'CBC W/ AUTO DIFFERENTIAL'),
    it(28, 77, 'Collected on Mar 3, 2026 9:05 AM'),
    // Two columns: x=34 and x=316.
    ...box(34, 137, 'WBC', '4.00 - 11.00 10*3/uL', '6.20', [
      [96, '4'],
      [224, '11'],
    ]),
    ...box(316, 137, 'RBC', '3.95 - 5.54 10*6/uL', '4.40', [
      [371, '3.95'],
      [502, '5.54'],
    ]),
    ...box(
      34,
      248,
      'HGB',
      '12.5 - 16.2 g/dL',
      '11.1',
      [
        [117, '12.5'],
        [229, '16.2'],
      ],
      'Low',
    ),
    ...box(
      316,
      248,
      'Platelet Count',
      '160 - 400 10*3/uL',
      '1,020',
      [
        [371, '160'],
        [502, '400'],
      ],
      'High',
    ),
    it(28, 690, 'Ordering provider:'),
    it(28, 771, 'MSKCC CLINICAL LABORATORY AT MONMOUTH'),
  ];
}

test('Test Details: reads each tracked component from a two-column panel', () => {
  const out = parseMyChartItems(cbcDetails());
  assert.equal(out.kind, 'details');
  assert.equal(out.title, 'CBC W/ AUTO DIFFERENTIAL');
  assert.equal(out.source, 'msk');

  const by = Object.fromEntries(out.results.map((r) => [r.analyte, r]));
  assert.deepEqual(Object.keys(by).sort(), ['hemoglobin', 'platelets', 'rbc', 'wbc']);
  assert.equal(by.wbc.value, 6.2);
  assert.equal(by.wbc.unit, 'K/µL'); // canonical unit, not the printed 10*3/uL
  assert.equal(by.hemoglobin.value, 11.1);
  assert.equal(by.hemoglobin.refLow, 12.5);
  assert.equal(by.hemoglobin.refHigh, 16.2);
  assert.equal(by.platelets.value, 1020); // thousands separator
  assert.equal(by.wbc.dateOnly, false);
  assert.deepEqual(by.wbc.collectedAt, new Date(2026, 2, 3, 9, 5));
  assert.equal(by.rbc.value, 4.4);
  assert.equal(by.rbc.unit, 'M/µL'); // printed 10*6/uL
  assert.deepEqual(out.skipped, []);
});

test('Test Details: CBC indices', () => {
  const items = [
    banner,
    it(28, 77, 'Collected on Mar 3, 2026 9:05 AM'),
    ...box(316, 235, 'HCT', '37.5 - 49.3 %', '40.1', [[371, '37.5']]),
    ...box(34, 339, 'MCV', '80 - 98 fL', '88', [[96, '80']]),
    ...box(316, 339, 'MCH', '27.0 - 33.0 pg', '30.0', [[371, '27.0']]),
    ...box(34, 443, 'MCHC', '31.0 - 36.5 g/dL', '33.3', [[96, '31.0']]),
    ...box(316, 443, 'RDW', '12.2 - 15.1 %', '16.0', [[371, '12.2']], 'High'),
    it(28, 690, 'Ordering provider:'),
  ];
  const out = parseMyChartItems(items);
  const by = Object.fromEntries(out.results.map((r) => [r.analyte, r.value]));
  assert.deepEqual(by, { hematocrit: 40.1, mcv: 88, mch: 30, mchc: 33.3, rdw: 16 });
});

test('Test Details: a "Normal value: See Comment" box with no range', () => {
  const items = [
    banner,
    it(28, 63, 'PROTEIN ,RANDOM URINE'),
    it(28, 77, 'Collected on Mar 3, 2026 9:20 AM'),
    it(28, 110, 'Results'),
    it(34, 132, 'Prot Tot Conc'),
    it(34, 146, 'Normal value: See Comment mg/dL'),
    it(50, 170, 'Value'),
    it(50, 184, '42.0'),
    it(34, 213, 'Reference range not established'),
    it(28, 238, 'Ordering provider:'),
  ];
  const out = parseMyChartItems(items);
  assert.equal(out.kind, 'details');
  assert.equal(out.results.length, 1);
  const [r] = out.results;
  assert.equal(r.analyte, 'urineProtein');
  assert.equal(r.value, 42);
  assert.equal(r.unit, 'mg/dL');
  assert.equal(r.refLow, null);
  assert.equal(r.refHigh, null);
});

test('Test Details: one-sided ranges, footnotes, and page breaks', () => {
  const page = 792;
  const items = [
    banner,
    it(28, 63, 'COMPREHENSIVE METABOLIC PANEL PLASMA'),
    it(28, 77, 'Collected on Jan 9, 2026 1:30 PM'),
    ...box(34, 540, 'Aspartate Aminotransferase (AST)', '37 U/L or below', '20', [
      [226, '37'],
    ]),
    // ALT with a footnote at the column margin after its value.
    ...box(34, 640, 'Alanine Aminotransferase (ALT)', '55 U/L or below', '18', [
      [267, '55'],
    ]),
    it(34, 640 + 55, 'Recommended healthy ALT level'),
    // eGFR on the next page.
    ...box(34, page + 417, 'eGFR (Creatinine) 2021', '60 mL/min/1.73m2 or above', '95', [
      [244, '60'],
    ]),
    it(34, page + 506, 'The CKD-EPI (2021) is used to calculate the estimated GFR'),
  ];
  const out = parseMyChartItems(items);
  const by = Object.fromEntries(out.results.map((r) => [r.analyte, r]));
  assert.equal(by.ast.value, 20);
  assert.equal(by.ast.refLow, null);
  assert.equal(by.ast.refHigh, 37);
  assert.equal(by.alt.value, 18);
  assert.equal(by.egfr.value, 95);
  assert.equal(by.egfr.refLow, 60);
  assert.equal(by.egfr.refHigh, null);
});

test('Test Details: a "Value" box and a box with no value', () => {
  const items = [
    banner,
    it(28, 77, 'Collected on Jan 9, 2026 1:30 PM'),
    it(34, 471, 'Blasts Man'),
    it(34, 485, 'Normal range: 0.0 - 0.0 %'),
    it(50, 509, 'Value'),
    it(50, 523, '2.0'),
    it(61, 545, 'High'),
    it(34, 583, 'LDH'),
    it(34, 597, 'Normal range: 130 - 250 U/L'),
    it(50, 621, 'Value'),
    it(50, 635, 'No value'),
    it(34, 700, 'Uric Acid, Plasma'),
    it(34, 714, 'Normal range: 3.8 - 8.5 mg/dL'),
    it(200, 737, '5.0'),
  ];
  const out = parseMyChartItems(items);
  const by = Object.fromEntries(out.results.map((r) => [r.analyte, r]));
  assert.equal(by.blasts.value, 2);
  assert.equal(by.ldh, undefined, 'never borrows the next box’s number');
  assert.equal(by.uricAcid.value, 5);
  assert.ok(out.skipped.some((s) => /^LDH: no numeric value/.test(s)));
});

test('Test Details: a unit in a different scale is skipped, not mis-charted', () => {
  const items = [
    banner,
    it(28, 77, 'Collected on Jan 9, 2026 1:30 PM'),
    ...box(34, 137, 'Hemoglobin', '125 - 162 g/L', '111', [
      [117, '125'],
      [229, '162'],
    ]),
  ];
  const out = parseMyChartItems(items);
  assert.equal(out.results.length, 0);
  assert.match(out.skipped[0], /unexpected unit "g\/L"/);
});

function trendRows(rows) {
  const items = [
    banner,
    it(28, 63, 'Result Trends'),
    it(149, 114, 'Showing up to 10 most recent results'),
    it(34, 155, 'Malb Crt Ratio'),
    it(34, 168, 'Normal range: 30.0 mg/G Creat or below'),
    // Chart axis labels look like dates but lack the year on the same item.
    it(51, 343, 'May 4'),
    it(53, 352, '2026'),
    it(39, 386, 'Date'),
    it(163, 386, 'Value'),
    it(305, 386, 'Normal Range'),
  ];
  rows.forEach(([date, value, flag], i) => {
    const y = 420 + i * 39;
    items.push(it(39, y, date), it(163, y - 7, value), it(163, y + 6, 'mg/G Creat'));
    if (flag) items.push(it(197, y, flag));
    items.push(it(305, y, '30 mg/G Creat or below'));
  });
  items.push(it(211, 603, '1 - 4 (of 4)'));
  return items;
}

test('Result Trends: reads every row with its own range', () => {
  const out = parseMyChartItems(
    trendRows([
      ['Feb 2, 2026', '512.5', 'High'],
      ['Jan 5, 2026', '1,200', 'High'],
      ['Dec 1, 2025', '25'],
    ]),
  );
  assert.equal(out.kind, 'trends');
  assert.equal(out.title, 'Malb Crt Ratio');
  assert.equal(out.source, null);
  assert.equal(out.results.length, 3);
  const [a, b, c] = out.results;
  assert.equal(a.analyte, 'uacr');
  assert.equal(a.value, 512.5);
  assert.equal(a.unit, 'mg/g');
  assert.equal(a.refHigh, 30);
  assert.equal(a.refLow, null);
  assert.equal(a.dateOnly, true);
  assert.deepEqual(a.collectedAt, new Date(2026, 1, 2, 12, 0));
  assert.equal(b.value, 1200);
  assert.equal(c.value, 25);
});

test('Result Trends: "Normal value: <=" ranges (tryptase)', () => {
  const items = [
    banner,
    it(28, 63, 'Result Trends'),
    it(34, 155, 'Tryptase Level'),
    it(34, 168, 'Normal value: <=10.9 ug/L'),
    it(39, 386, 'Date'),
    it(161, 386, 'Value'),
    it(307, 386, 'Normal Range'),
  ];
  [
    ['Feb 2, 2026', '12.0', 'High'],
    ['Jan 5, 2026', '9.5'],
  ].forEach(([date, value, flag], i) => {
    const y = 420 + i * 39;
    items.push(it(39, y, date), it(161, y - 7, value), it(161, y + 6, 'ug/L'));
    if (flag) items.push(it(198, y, flag));
    items.push(it(307, y, '<=10.9 ug/L'));
  });
  const out = parseMyChartItems(items);
  assert.equal(out.kind, 'trends');
  assert.equal(out.title, 'Tryptase Level');
  assert.deepEqual(
    out.results.map((r) => [r.analyte, r.value, r.unit, r.refLow, r.refHigh]),
    [
      ['tryptase', 12, 'µg/L', null, 10.9],
      ['tryptase', 9.5, 'µg/L', null, 10.9],
    ],
  );
});

test('Panel Result Trends: a Component × date table split across pages', () => {
  const header = (y, dates) => [
    it(56, y, 'Component'),
    ...dates.map((d, k) => it(187 + k * 80, y, d)),
  ];
  const items = [
    it(36, 76, 'Result Trends'),
    it(48, 144, 'Jan 5, 2025 - Feb 9, 2025 (Table 1 of 1)'),
    ...header(160, ['Jan 5, 2025', 'Feb 9, 2025']),
    // A wrapped range, and an empty row.
    it(56, 175, 'Sodium'),
    it(56, 188, 'Normal Range: 135 -'),
    it(56, 202, '145 mEq/L'),
    it(191, 188, '139 mEq/L'),
    it(56, 216, 'Anion Gap'),
    it(56, 230, 'Normal Range: 8 - 16'),
    it(56, 243, 'mEq/L'),
    // Values staggered above the name line, units wrapped onto a second line.
    it(256, 293, '58 mL/min/1.73'),
    it(283, 306, 'm2'),
    it(271, 309, 'Low'),
    it(56, 299, 'eGFR (Creatinine) 2021'),
    it(174, 306, '90 mL/min/1.73'),
    it(202, 319, 'm2'),
    it(56, 312, 'Normal Range: >=60'),
    it(56, 326, 'mL/min/1.73 m2'),
    // A two-line name.
    it(56, 341, 'Blood Urea Nitrogen'),
    it(56, 354, '(BUN)'),
    it(56, 367, 'Normal Range: 6 - 20'),
    it(56, 380, 'mg/dL'),
    it(270, 367, '18 mg/dL'),
    // An untracked component with a value.
    it(56, 395, 'Corrected Calcium'),
    it(191, 395, '9.1 mg/dL'),
    // Page break: the header repeats.
    ...header(858, ['Jan 5, 2025', 'Feb 9, 2025']),
    it(56, 872, 'Calcium'),
    it(56, 886, 'Normal Range: 8.5 - 10.5'),
    it(56, 899, 'mg/dL'),
    it(189, 886, '9.4 mg/dL'),
    it(268, 886, '10.8 mg/dL'),
    it(281, 899, 'High'),
  ];
  const out = parseMyChartItems(items);
  assert.equal(out.kind, 'table');
  const rows = out.results
    .map((r) => [r.analyte, r.value, r.refLow, r.refHigh, r.collectedAt.getMonth()])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[4] - b[4]);
  assert.deepEqual(rows, [
    ['bun', 18, 6, 20, 1],
    ['calcium', 9.4, 8.5, 10.5, 0],
    ['calcium', 10.8, 8.5, 10.5, 1],
    ['egfr', 90, 60, null, 0],
    ['egfr', 58, 60, null, 1],
    ['sodium', 139, 135, 145, 0],
  ]);
  assert.ok(out.results.every((r) => r.dateOnly));
  assert.deepEqual(out.skipped, ['Corrected Calcium: not a tracked test']);
});

test('mergeResults: one per analyte per day, timed draw beats date-only', () => {
  const timed = {
    analyte: 'ldh',
    value: 300,
    collectedAt: new Date(2026, 0, 9, 13, 30),
    dateOnly: false,
  };
  const dateOnly = {
    analyte: 'ldh',
    value: 300,
    collectedAt: new Date(2026, 0, 9, 12),
    dateOnly: true,
  };
  const older = {
    analyte: 'ldh',
    value: 280,
    collectedAt: new Date(2025, 11, 1, 12),
    dateOnly: true,
  };
  const merged = mergeResults([[dateOnly, older], [timed]]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0], timed);
  assert.equal(merged[1], older);
});

test('helpers', () => {
  assert.deepEqual(parseRange('Normal range: 4.00 - 11.00 10*3/uL'), {
    refLow: 4,
    refHigh: 11,
    unit: '10*3/uL',
  });
  assert.deepEqual(parseRange('12.3 % or below'), {
    refLow: null,
    refHigh: 12.3,
    unit: '%',
  });
  assert.equal(parseRange('See Comment'), null);
  assert.deepEqual(parseRange('Normal value: <=10.9 ug/L'), {
    refLow: null,
    refHigh: 10.9,
    unit: 'ug/L',
  });
  assert.deepEqual(parseRange('>= 60 mL/min'), {
    refLow: 60,
    refHigh: null,
    unit: 'mL/min',
  });
  assert.deepEqual(parseRange('See Comment mg/dL'), {
    refLow: null,
    refHigh: null,
    unit: 'mg/dL',
  });

  assert.deepEqual(parseNumber('1,250'), { value: 1250 });
  assert.deepEqual(parseNumber('>90'), { value: 90, qualifier: '>' });
  assert.equal(parseNumber('No value'), null);
  assert.equal(parseNumber('Nov 20, 2026'), null);

  assert.deepEqual(parseMyChartDate('Dec 31, 2025 12:05 AM'), {
    date: new Date(2025, 11, 31, 0, 5),
    dateOnly: false,
  });
  assert.equal(parseMyChartDate('May 4'), null);

  assert.equal(matchAnalyte('Blood Urea Nitrogen (BUN)'), 'bun');
  assert.equal(matchAnalyte('Creatinine'), 'creatinine');
  assert.equal(matchAnalyte('Abs Neutro Man'), 'anc');
  assert.equal(matchAnalyte('Neutrophil Man'), null); // a %, not the absolute count
  assert.equal(matchAnalyte('Abs Total Lymphocytes'), 'lymphocytes');
  assert.equal(matchAnalyte('Abs Baso Man'), 'basophils');
  assert.equal(matchAnalyte('Basophil Man'), null);
  assert.equal(matchAnalyte('Lactate Dehydrogenase'), 'ldh');
  assert.equal(matchAnalyte('Microalbumin/Creatinine Ratio'), 'uacr');
  assert.equal(matchAnalyte('Magnesium, Plasma'), 'magnesium');
  assert.equal(matchAnalyte('MCHC'), 'mchc');
  assert.equal(matchAnalyte('MCH'), 'mch');
  assert.equal(matchAnalyte('RDW-SD'), null); // fL, not the % we track
  assert.equal(matchAnalyte('Protein, Total'), null); // serum, not urine
  assert.equal(matchAnalyte('Ferritin'), null);
  assert.equal(matchAnalyte('Carbon Dioxide (CO2) Total'), 'co2');
  assert.equal(matchAnalyte('Potassium, Plasma'), 'potassium');
  assert.equal(matchAnalyte('Corrected Calcium'), null);
  assert.equal(matchAnalyte('Calcium, Ionized'), null);

  assert.ok(unitMatches('uacr', 'mg/G Creat'));
  assert.ok(unitMatches('egfr', 'mL/min/1.73m2'));
  assert.ok(!unitMatches('creatinine', 'umol/L'));
});
