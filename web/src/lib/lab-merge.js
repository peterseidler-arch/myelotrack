import { ANALYTES } from '../data/analytes.js';
import { dayKey, mergeResults } from './mychart/parse.js';

/**
 * Split parsed files into one merged list per care team. Results from a
 * lab-history file name their own source; MyChart printouts take the one the
 * user picked. Merging happens per team, so two labs drawing the same test on
 * the same day both survive.
 *
 * @returns {[source: string, results: object[]][]}
 */
export function resultsBySource(parsed, pickedSource) {
  const lists = new Map();
  for (const r of parsed.flatMap((p) => p.results)) {
    const source = r.source || pickedSource;
    if (!lists.has(source)) lists.set(source, []);
    lists.get(source).push(r);
  }
  return [...lists].map(([source, list]) => [source, mergeResults([list])]);
}

/**
 * Merge results into the client's labs map in place (offline mode): one draw
 * per test per care team per day. Real results for a test push out that
 * test's sample draws, so made-up values never sit in a real trend.
 */
export function mergeIntoLabs(labs, results, source) {
  for (const r of results) {
    const meta = ANALYTES[r.analyte];
    const group = (labs[r.analyte] ||= {
      label: meta.label,
      unit: meta.unit,
      refLow: meta.refLow,
      refHigh: meta.refHigh,
      loinc: meta.loinc,
      series: [],
    });
    const day = dayKey(r.collectedAt);
    group.series = group.series.filter(
      (p) => !p.sample && !(p.source === source && dayKey(p.collectedAt) === day),
    );
    group.series.push({
      collectedAt: r.collectedAt,
      value: r.value,
      source,
      refLow: r.refLow,
      refHigh: r.refHigh,
    });
  }
  for (const analyte of new Set(results.map((r) => r.analyte))) {
    const group = labs[analyte];
    group.series.sort((a, b) => a.collectedAt - b.collectedAt);
    const last = group.series[group.series.length - 1];
    if (last.refLow != null || last.refHigh != null) {
      group.refLow = last.refLow;
      group.refHigh = last.refHigh;
    }
  }
}
