import { ANALYTES } from '../../data/analytes.js';

/**
 * Parse the text of a MyChart (Epic) PDF printout into lab results.
 *
 * Two printouts are understood:
 *   - "Test Details" — one panel (CBC, CMP, …) drawn on a single date, each
 *     component in a box: name, "Normal range: …", value, range-bar ticks.
 *   - "Result Trends" — one test's recent history: a Date / Value / Normal
 *     Range table.
 *   - "Result Trends" for a whole panel over a date range: tables with a
 *     "Component" column and one column per draw date, split across pages.
 *
 * Input is pdf.js text items flattened to `{ str, x, y }` in points, with `y`
 * measured top-down and accumulated across pages (see pdf-items.js), so the
 * parser is pure and testable without a PDF. Components we don't track are
 * returned in `skipped` rather than guessed at.
 */

/** MyChart component name → canonical analyte key. First match wins. */
const NAME_PATTERNS = [
  ['uacr', /^malb\s*crt\s*ratio|albumin\s*\/\s*creat|microalb\w*\s*\/\s*creat/i],
  ['urineProtein', /^prot\w*\s*tot\w*\s*conc|^(total\s*)?protein,?\s*(random\s*)?urine/i],
  ['hemoglobin', /^(hgb|hemoglobin)\b/i],
  ['platelets', /^(platelet count|platelets?|plt)\b/i],
  ['wbc', /^(wbc|white blood cell|leukocytes?)\b(?!:)/i],
  ['anc', /^(abs(olute)?\.?\s*neut|anc\b)/i],
  ['lymphocytes', /^abs(olute)?\.?\s*(total\s*)?lymph/i],
  ['monocytes', /^abs(olute)?\.?\s*mono/i],
  ['eosinophils', /^abs(olute)?\.?\s*eos/i],
  ['basophils', /^abs(olute)?\.?\s*baso/i],
  ['blasts', /\bblasts?\b/i],
  ['rbc', /^(rbc|red blood cell( count)?|erythrocytes?)\b(?!:)/i],
  ['hematocrit', /^(hct|hematocrit)\b/i],
  ['mchc', /^mchc\b/i],
  ['mch', /^mch\b/i],
  ['mcv', /^mcv\b/i],
  ['rdw', /^rdw\b(?![-\s]*sd)/i],
  ['creatinine', /^creatinine(,?\s*(serum|plasma|blood))?$/i],
  ['egfr', /^egfr\b/i],
  ['bun', /blood urea nitrogen|^bun\b/i],
  ['ast', /aspartate aminotransferase|^(ast|sgot)\b/i],
  ['alt', /alanine aminotransferase|^(alt|sgpt)\b/i],
  ['ldh', /^ldh\b|lactate dehydrogenase/i],
  ['uricAcid', /^uric acid\b/i],
  ['sodium', /^sodium\b/i],
  ['potassium', /^potassium\b/i],
  ['chloride', /^chloride\b/i],
  ['co2', /^carbon dioxide|^(total\s*)?co2\b|^bicarbonate\b/i],
  ['anionGap', /^anion gap\b/i],
  ['glucose', /^glucose\b/i],
  ['calcium', /^calcium\b(?!.*ionized)/i],
  ['magnesium', /^magnesium\b/i],
  ['tryptase', /^tryptase\b/i],
];

/**
 * Units each analyte may arrive in that are numerically identical to its
 * canonical unit. Anything else is skipped, so a result in a different scale
 * (say hemoglobin in g/L) can never be charted as if it were g/dL.
 */
const UNIT_ALIASES = {
  hemoglobin: ['g/dl'],
  platelets: ['10*3/ul', '10^3/ul', 'x10e3/ul', 'k/ul', 'k/µl', 'thou/ul', '10*9/l'],
  wbc: ['10*3/ul', '10^3/ul', 'x10e3/ul', 'k/ul', 'k/µl', 'thou/ul', '10*9/l'],
  anc: ['10*3/ul', '10^3/ul', 'x10e3/ul', 'k/ul', 'k/µl', 'thou/ul', '10*9/l'],
  lymphocytes: ['10*3/ul', '10^3/ul', 'x10e3/ul', 'k/ul', 'k/µl', 'thou/ul', '10*9/l'],
  monocytes: ['10*3/ul', '10^3/ul', 'x10e3/ul', 'k/ul', 'k/µl', 'thou/ul', '10*9/l'],
  eosinophils: ['10*3/ul', '10^3/ul', 'x10e3/ul', 'k/ul', 'k/µl', 'thou/ul', '10*9/l'],
  basophils: ['10*3/ul', '10^3/ul', 'x10e3/ul', 'k/ul', 'k/µl', 'thou/ul', '10*9/l'],
  blasts: ['%'],
  rbc: ['10*6/ul', '10^6/ul', 'x10e6/ul', 'm/ul', 'm/µl', 'mil/ul', '10*12/l'],
  hematocrit: ['%'],
  mcv: ['fl'],
  mch: ['pg'],
  mchc: ['g/dl'],
  rdw: ['%'],
  urineProtein: ['mg/dl'],
  magnesium: ['mg/dl'],
  tryptase: ['ug/l', 'µg/l', 'mcg/l', 'ng/ml'],
  creatinine: ['mg/dl'],
  bun: ['mg/dl'],
  uricAcid: ['mg/dl'],
  sodium: ['meq/l', 'mmol/l'],
  potassium: ['meq/l', 'mmol/l'],
  chloride: ['meq/l', 'mmol/l'],
  co2: ['meq/l', 'mmol/l'],
  anionGap: ['meq/l', 'mmol/l'],
  glucose: ['mg/dl'],
  calcium: ['mg/dl'],
  egfr: ['ml/min/1.73m2', 'ml/min/1.73m²', 'ml/min/1.73'],
  uacr: ['mg/gcreat', 'mg/g', 'mg/gcr', 'mg/gcrt', 'ug/mgcreat', 'µg/mgcreat'],
  ast: ['u/l', 'iu/l'],
  alt: ['u/l', 'iu/l'],
  ldh: ['u/l', 'iu/l'],
};

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
const DATE_RE = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d{2}) ?([AP]M))?$/;
const NUM_RE = /^([<>]=?)?\s*(-?[\d,]*\.?\d+)$/;

/** Map a MyChart component name to an analyte key, or null. */
export function matchAnalyte(name) {
  const clean = String(name).trim();
  for (const [key, re] of NAME_PATTERNS) if (re.test(clean)) return key;
  return null;
}

/** "Nov 20, 2026 2:47 PM" → { date, dateOnly } (local time), or null. */
export function parseMyChartDate(text) {
  const m = DATE_RE.exec(String(text).trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].toLowerCase());
  if (month < 0) return null;
  const dateOnly = m[4] == null;
  let hours = 12; // date-only draws sit at local noon so the day never shifts
  let minutes = 0;
  if (!dateOnly) {
    hours = (Number(m[4]) % 12) + (m[6] === 'PM' ? 12 : 0);
    minutes = Number(m[5]);
  }
  return { date: new Date(Number(m[3]), month, Number(m[2]), hours, minutes), dateOnly };
}

/** "1,410" → { value: 1410 }; "<0.2" → { value: 0.2, qualifier: '<' }; else null. */
export function parseNumber(text) {
  const m = NUM_RE.exec(String(text).trim());
  if (!m) return null;
  const value = Number(m[2].replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  return m[1] ? { value, qualifier: m[1] } : { value };
}

/**
 * Parse a reference-range string (with or without the "Normal range:" prefix).
 *   "4.00 - 11.00 10*3/uL"     → { refLow: 4, refHigh: 11, unit: '10*3/uL' }
 *   "37 U/L or below"           → { refLow: null, refHigh: 37, unit: 'U/L' }
 *   "60 mL/min/1.73m2 or above" → { refLow: 60, refHigh: null, unit: … }
 */
export function parseRange(text) {
  const s = String(text)
    .replace(/^normal (range|value):\s*/i, '')
    .replace(/^greater than\s*(?=>|≥)/i, '')
    .replace(/^less than\s*(?=<|≤)/i, '')
    .trim();
  let m = /^(<=?|≤)\s*([\d.,]+)\s*(.*)$/.exec(s);
  if (m) return { refLow: null, refHigh: num(m[2]), unit: m[3].trim() };
  m = /^(>=?|≥)\s*([\d.,]+)\s*(.*)$/.exec(s);
  if (m) return { refLow: num(m[2]), refHigh: null, unit: m[3].trim() };
  // "See Comment mg/dL": no bounds, but the unit is still worth checking.
  m = /^see (comment|note)s?\s*(.*)$/i.exec(s);
  if (m && m[2].trim()) return { refLow: null, refHigh: null, unit: m[2].trim() };
  m = /^([\d.,]+)\s*-\s*([\d.,]+)\s*(.*)$/.exec(s);
  if (m) return { refLow: num(m[1]), refHigh: num(m[2]), unit: m[3].trim() };
  m = /^([\d.,]+)\s*(.*?)\s*or below$/i.exec(s);
  if (m) return { refLow: null, refHigh: num(m[1]), unit: m[2].trim() };
  m = /^([\d.,]+)\s*(.*?)\s*or above$/i.exec(s);
  if (m) return { refLow: num(m[1]), refHigh: null, unit: m[2].trim() };
  return null;
}

/** "Normal range: …" or, on some printouts, "Normal value: …". */
const RANGE_LABEL = /^normal (range|value):/i;

/** A printed value with its unit in one item: "9 mEq/L", "<0.2 mg/dL". */
const VALUE_UNIT_RE = /^([<>]=?)?\s*(-?[\d,]*\.?\d+)\s*(\S.*)?$/;

const num = (s) => Number(String(s).replace(/,/g, ''));
const unitKey = (u) => String(u).toLowerCase().replace(/\s+/g, '');

/** True when `unit` (as printed) is compatible with the analyte's canonical unit. */
export function unitMatches(analyte, unit) {
  if (!unit) return true; // no unit printed — the range was matched by name
  return (UNIT_ALIASES[analyte] || []).includes(unitKey(unit));
}

/** Detect the care team from lab names printed on the page. */
export function detectSource(items) {
  const text = items.map((i) => i.str).join(' ');
  if (/MSKCC|Memorial Sloan/i.test(text)) return 'msk';
  if (/Capital Health/i.test(text)) return 'capital-health';
  return null;
}

const byPosition = (a, b) => a.y - b.y || a.x - b.x;

/** The item directly above `below` in the same left-aligned column. */
function labelAbove(items, below) {
  return items
    .filter((i) => i !== below && Math.abs(i.x - below.x) < 3)
    .filter((i) => below.y - i.y > 4 && below.y - i.y < 24)
    .sort((a, b) => b.y - a.y)[0];
}

/**
 * Build one result, or a skip reason. `range` is the lab's printed range.
 * @returns {{ result?: object, skip?: string }}
 */
function buildResult({ name, valueText, range, unit, when }) {
  const analyte = matchAnalyte(name);
  if (!analyte) return { skip: `${name}: not a tracked test` };
  const parsed = parseNumber(valueText);
  if (!parsed) return { skip: `${name}: no numeric value` };
  const printedUnit = unit || range?.unit || '';
  if (!unitMatches(analyte, printedUnit)) {
    return { skip: `${name}: unexpected unit "${printedUnit}"` };
  }
  if (!when) return { skip: `${name}: no collection date` };
  return {
    result: {
      analyte,
      name: name.trim(),
      value: parsed.value,
      ...(parsed.qualifier ? { qualifier: parsed.qualifier } : {}),
      unit: ANALYTES[analyte].unit,
      refLow: range?.refLow ?? null,
      refHigh: range?.refHigh ?? null,
      collectedAt: when.date,
      dateOnly: when.dateOnly,
    },
  };
}

/** Parse a "Test Details" printout (one panel, one collection time). */
function parseDetails(items) {
  const results = [];
  const skipped = [];

  // Panel collection time: "Collected on Nov 20, 2026 2:47 PM", or the
  // "Collection date:" footer field.
  let when = null;
  for (const i of items) {
    const m = /^Collected on (.+)$/i.exec(i.str.trim());
    if (m) when = parseMyChartDate(m[1]);
    if (when) break;
  }
  if (!when) {
    const label = items.find((i) => /^Collection date:/i.test(i.str.trim()));
    const value =
      label &&
      items.find((i) => i !== label && Math.abs(i.y - label.y) < 3 && i.x > label.x);
    when = value ? parseMyChartDate(value.str) : null;
  }

  const rangeItems = items.filter((i) => RANGE_LABEL.test(i.str.trim()));
  const columnXs = [...new Set(rangeItems.map((r) => Math.round(r.x)))].sort(
    (a, b) => a - b,
  );

  for (const r of rangeItems) {
    const nameItem = labelAbove(items, r);
    if (!nameItem) continue;
    const name = nameItem.str;
    if (!matchAnalyte(name)) {
      skipped.push(`${name.trim()}: not a tracked test`);
      continue;
    }

    // The box spans from its range line down to the next thing printed at the
    // column's left margin (next component, a footnote), and across to the
    // next column. The value is the first number in it; the range-bar tick
    // labels are drawn below the value, so they never come first.
    const colRight = columnXs.find((x) => x > r.x + 50) ?? Infinity;
    const end = Math.min(
      Infinity,
      ...items.filter((i) => Math.abs(i.x - r.x) < 3 && i.y > r.y + 2).map((i) => i.y),
    );
    const valueItem = items
      .filter((i) => i.y > r.y + 2 && i.y < end)
      .filter((i) => i.x >= r.x - 5 && i.x < colRight - 5)
      .filter((i) => parseNumber(i.str))
      .sort(byPosition)[0];

    const { result, skip } = buildResult({
      name,
      valueText: valueItem?.str ?? '',
      range: parseRange(r.str),
      when,
    });
    if (result) results.push(result);
    else skipped.push(skip);
  }
  return { results, skipped };
}

/** Lines that continue a component's range or unit rather than name a new one. */
const CONTINUATION_RE = /^(than\b|[\d.,<>=≤≥\s-]+$|\S*\/|.*\s\S*\/\S*$|m2$|%$)/i;

/**
 * Parse a panel "Result Trends" printout: one or more tables, each with a
 * "Component" header row followed by draw dates, then one row per component
 * (name, "Normal Range: …" possibly wrapped, and a value cell per date such
 * as "9 mEq/L"). Empty cells are simply absent.
 */
function parseTable(items) {
  const results = [];
  const skipped = new Set();
  const headers = items.filter((i) => i.str.trim() === 'Component').sort(byPosition);

  headers.forEach((header, h) => {
    const top = header.y;
    const bottom = headers[h + 1]?.y ?? Infinity;
    const inTable = items.filter((i) => i.y > top + 2 && i.y < bottom - 2);
    const columns = items
      .filter((i) => Math.abs(i.y - top) < 3 && i.x > header.x + 20)
      .map((i) => ({ x: i.x, when: parseMyChartDate(i.str) }))
      .filter((c) => c.when);
    if (!columns.length) return;
    const firstColX = Math.min(...columns.map((c) => c.x));

    // Left column: group lines into rows. A row is its name line(s), then an
    // optional range that may wrap onto unit-only lines.
    const left = inTable.filter((i) => Math.abs(i.x - header.x) < 6).sort(byPosition);
    const rows = [];
    let row = null;
    for (const line of left) {
      const text = line.str.trim();
      if (RANGE_LABEL.test(text)) {
        if (row) row.range.push(text);
      } else if (row && row.range.length && CONTINUATION_RE.test(text)) {
        row.range.push(text);
      } else if (row && !row.range.length && /^\(|^total$/i.test(text)) {
        row.name.push(text); // "Blood Urea Nitrogen" / "(BUN)"
      } else {
        row = { y: line.y, name: [text], range: [] };
        rows.push(row);
      }
    }

    rows.forEach((r, k) => {
      const name = r.name.join(' ');
      const analyte = matchAnalyte(name);
      const rowTop = r.y - 6;
      const rowEnd = (rows[k + 1]?.y ?? bottom) - 6;
      const cells = inTable
        .filter((i) => i.y >= rowTop && i.y < rowEnd && i.x > firstColX - 30)
        .map((i) => ({ item: i, m: VALUE_UNIT_RE.exec(i.str.trim()) }))
        .filter((c) => c.m);
      if (!cells.length) return;
      if (!analyte) {
        skipped.add(`${name}: not a tracked test`);
        return;
      }
      const range = parseRange(r.range.join(' '));
      for (const { item, m } of cells) {
        const col = columns.reduce((best, c) =>
          Math.abs(c.x - item.x) < Math.abs(best.x - item.x) ? c : best,
        );
        const { result, skip } = buildResult({
          name,
          valueText: `${m[1] || ''}${m[2]}`,
          range,
          unit: m[3]?.trim() || range?.unit,
          when: col.when,
        });
        if (result) results.push(result);
        else skipped.add(skip);
      }
    });
  });
  return { results, skipped: [...skipped] };
}

/** Parse a "Result Trends" printout (one test, a table of recent draws). */
function parseTrends(items) {
  const results = [];
  const skipped = [];

  const topRange = items.find((i) => RANGE_LABEL.test(i.str.trim()));
  const nameItem = topRange && labelAbove(items, topRange);
  const name = nameItem?.str?.trim() || '';
  const header = {
    date: items.find((i) => i.str.trim() === 'Date'),
    value: items.find((i) => i.str.trim() === 'Value'),
    range: items.find((i) => i.str.trim() === 'Normal Range'),
  };
  if (!name || !header.date || !header.value) return { results, skipped };
  if (!matchAnalyte(name)) return { results, skipped: [`${name}: not a tracked test`] };

  const rangeX = header.range?.x ?? Infinity;
  const rows = items
    .filter((i) => Math.abs(i.x - header.date.x) < 6 && i.y > header.date.y)
    .filter((i) => parseMyChartDate(i.str))
    .sort(byPosition);

  for (const row of rows) {
    const inRow = items.filter(
      (i) => Math.abs(i.y - row.y) <= 10 && i.x > header.value.x - 6 && i.x < rangeX - 6,
    );
    const valueItem = inRow.filter((i) => parseNumber(i.str)).sort(byPosition)[0];
    // Units print just under the value ("382" / "U/L").
    const unitItem = valueItem
      ? items.find(
          (i) =>
            Math.abs(i.x - valueItem.x) < 4 &&
            i.y > valueItem.y &&
            i.y - valueItem.y < 20 &&
            !parseNumber(i.str),
        )
      : null;
    const rangeItem = header.range
      ? items.find(
          (i) => Math.abs(i.x - header.range.x) < 6 && Math.abs(i.y - row.y) <= 4,
        )
      : null;

    const { result, skip } = buildResult({
      name,
      valueText: valueItem?.str ?? '',
      range: parseRange(rangeItem?.str ?? topRange.str),
      unit: unitItem?.str,
      when: parseMyChartDate(row.str),
    });
    if (result) results.push(result);
    else skipped.push(`${skip} (${row.str.trim()})`);
  }
  return { results, skipped };
}

/**
 * Parse positioned text from a MyChart printout.
 *
 * @param {{ str: string, x: number, y: number }[]} items
 * @returns {{
 *   kind: 'details'|'trends'|'table'|'unknown',
 *   title: string,
 *   source: string|null,
 *   results: object[],
 *   skipped: string[],
 * }}
 */
export function parseMyChartItems(items) {
  const clean = items.filter((i) => i.str && i.str.trim());
  const isTable = clean.some((i) => i.str.trim() === 'Component');
  const isTrends = !isTable && clean.some((i) => i.str.trim() === 'Result Trends');
  const isDetails =
    !isTable &&
    !isTrends &&
    clean.some(
      (i) => RANGE_LABEL.test(i.str.trim()) || /^Collected on /i.test(i.str.trim()),
    );
  const kind = isTable
    ? 'table'
    : isTrends
      ? 'trends'
      : isDetails
        ? 'details'
        : 'unknown';

  // Title: the test name for a trend; else the first heading under the banner.
  const sorted = [...clean].sort(byPosition);
  const trendRange = isTrends && sorted.find((i) => RANGE_LABEL.test(i.str.trim()));
  const title =
    (trendRange
      ? labelAbove(clean, trendRange)?.str
      : sorted.find((i) => !/^Name:/.test(i.str))?.str
    )?.trim() || '';

  const parsed =
    kind === 'table'
      ? parseTable(clean)
      : kind === 'details'
        ? parseDetails(clean)
        : kind === 'trends'
          ? parseTrends(clean)
          : { results: [], skipped: [] };

  return { kind, title, source: detectSource(clean), ...parsed };
}

/** Local calendar day of a Date, "YYYY-MM-DD". */
export function dayKey(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Merge results from several printouts, one per analyte per day. The same
 * draw often appears in both a Test Details and a Result Trends printout; the
 * one with an exact collection time wins over a date-only row.
 */
export function mergeResults(lists) {
  const byKey = new Map();
  for (const r of lists.flat()) {
    const key = `${r.analyte}@${dayKey(r.collectedAt)}`;
    const existing = byKey.get(key);
    if (!existing || (existing.dateOnly && !r.dateOnly)) byKey.set(key, r);
  }
  return [...byKey.values()].sort(
    (a, b) => b.collectedAt - a.collectedAt || a.analyte.localeCompare(b.analyte),
  );
}
