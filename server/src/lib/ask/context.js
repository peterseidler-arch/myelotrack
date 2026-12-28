import { ANALYTES } from '../../data/analytes.js';

/**
 * Turn the patient's own records into the compact, numbered list Claude reads.
 * Each line gets a short id (L1, L2, M1 …) that the answer cites; the server
 * maps cited ids back to the real records, so the model never sees database
 * ids and can't cite anything that wasn't sent.
 *
 * Only the Labs slice is sent: lab results plus the active medication list
 * (needed for questions like "since I started Jakafi"). Symptoms, notes,
 * photos, names and contact details are never included.
 */
export const MAX_LAB_LINES = 1500;

const day = (d) => new Date(d).toISOString().slice(0, 10);

const range = (l) => {
  const lo = l.refLow ?? ANALYTES[l.analyte]?.refLow;
  const hi = l.refHigh ?? ANALYTES[l.analyte]?.refHigh;
  if (lo != null && hi != null) return `ref ${lo}-${hi}`;
  if (lo != null) return `ref >=${lo}`;
  if (hi != null) return `ref <=${hi}`;
  return 'ref n/a';
};

/**
 * @param {{ labs: object[], medications: object[] }} records
 * @returns {{ text: string, index: Map<string, object> }}
 */
export function buildAskContext({ labs = [], medications = [] }) {
  const index = new Map();
  // Newest results matter most; keep the most recent MAX_LAB_LINES.
  const sorted = [...labs]
    .sort((a, b) => new Date(a.collectedAt) - new Date(b.collectedAt))
    .slice(-MAX_LAB_LINES);

  const labLines = sorted.map((l, i) => {
    const id = `L${i + 1}`;
    index.set(id, { kind: 'lab', record: l });
    const q = l.qualifier ? `${l.qualifier} ` : '';
    const unit = l.unit || ANALYTES[l.analyte]?.unit || '';
    return `${id} | ${day(l.collectedAt)} | ${l.analyte} | ${q}${l.value} ${unit} | ${range(l)} | ${l.flag || 'normal'} | ${l.source || 'unknown'}`;
  });

  const medLines = medications.map((m, i) => {
    const id = `M${i + 1}`;
    index.set(id, { kind: 'medication', record: m });
    const brand = m.brand ? ` (${m.brand})` : '';
    const times = m.schedule?.times?.length ? `${m.schedule.times.length}x daily` : '';
    const started = m.startedAt
      ? `started ${day(m.startedAt)}`
      : 'start date not recorded';
    return `${id} | ${m.name}${brand} | ${m.dose || ''} ${times} | ${started}`.trim();
  });

  const text = [
    `Today: ${day(new Date())}`,
    '',
    '<lab_results>',
    'id | date | test | value | reference range | flag | care team',
    ...(labLines.length ? labLines : ['(none)']),
    '</lab_results>',
    '',
    '<active_medications>',
    ...(medLines.length ? medLines : ['(none)']),
    '</active_medications>',
  ].join('\n');

  return { text, index };
}

/** Map cited ids back to small, display-ready records; unknown ids are dropped. */
export function resolveCitations(ids = [], index) {
  const seen = new Set();
  const out = [];
  for (const id of ids) {
    if (seen.has(id) || !index.has(id)) continue;
    seen.add(id);
    const { kind, record } = index.get(id);
    if (kind === 'lab') {
      out.push({
        id,
        kind,
        labId: record._id,
        analyte: record.analyte,
        value: record.value,
        unit: record.unit || ANALYTES[record.analyte]?.unit || '',
        day: day(record.collectedAt),
        flag: record.flag || null,
        source: record.source || null,
      });
    } else {
      out.push({
        id,
        kind,
        medicationId: record._id,
        name: record.name,
        dose: record.dose || '',
      });
    }
  }
  return out;
}
