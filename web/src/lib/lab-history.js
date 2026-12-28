import { ANALYTES } from '../data/analytes.js';
import { unitMatches } from './mychart/parse.js';

/**
 * MyeloTrack lab-history files: a JSON file holding many draws from one or
 * more care teams, for bringing in years of results in one go.
 *
 *   {
 *     "format": "myelotrack-labs",
 *     "version": 1,
 *     "results": [
 *       { "day": "2026-03-03", "source": "msk", "analyte": "ldh",
 *         "value": 300, "unit": "U/L", "refLow": 130, "refHigh": 250 }
 *     ]
 *   }
 *
 * `unit` is optional but checked when present; `qualifier` ("<", ">=", …) is
 * optional. A row that can't be trusted as written is skipped, never guessed.
 */
export const HISTORY_FORMAT = 'myelotrack-labs';
export const HISTORY_SOURCES = ['msk', 'capital-health', 'quest'];

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const QUALIFIERS = ['<', '>', '<=', '>='];
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isBound = (v) => v == null || isNumber(v);

/** "2026-03-03" → local noon that day (so the day never shifts), or null. */
function parseDay(day) {
  const m = DAY_RE.exec(String(day));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d, 12);
  return date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

/**
 * Parse the text of a lab-history file into the same shape the MyChart
 * readers return, except that every result names its own `source`.
 */
export function parseLabHistory(text) {
  const unknown = { kind: 'unknown', title: '', source: null, results: [], skipped: [] };
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return unknown;
  }
  if (data?.format !== HISTORY_FORMAT || data.version !== 1) return unknown;
  if (!Array.isArray(data.results)) return unknown;

  const results = [];
  const skipped = [];
  for (const r of data.results) {
    const known = r && Object.hasOwn(ANALYTES, r.analyte);
    const collectedAt = parseDay(r?.day);
    if (
      !known ||
      !collectedAt ||
      !HISTORY_SOURCES.includes(r.source) ||
      !isNumber(r.value) ||
      !isBound(r.refLow) ||
      !isBound(r.refHigh) ||
      !unitMatches(r.analyte, r.unit) ||
      (r.qualifier != null && !QUALIFIERS.includes(r.qualifier))
    ) {
      skipped.push(String(r?.analyte ?? 'unknown'));
      continue;
    }
    results.push({
      analyte: r.analyte,
      value: r.value,
      ...(r.qualifier ? { qualifier: r.qualifier } : {}),
      unit: ANALYTES[r.analyte].unit,
      refLow: r.refLow ?? null,
      refHigh: r.refHigh ?? null,
      collectedAt,
      dateOnly: true,
      source: r.source,
    });
  }
  return { kind: 'history', title: 'Lab history file', source: null, results, skipped };
}
