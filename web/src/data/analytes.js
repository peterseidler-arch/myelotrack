/**
 * Canonical lab analytes MyeloTrack tracks. The key matches `labResults.analyte`
 * in the backend schema; the server keeps a mirror of this catalog in
 * server/src/data/analytes.js (a server test asserts the two stay in sync).
 *
 * `refLow`/`refHigh` are display defaults only. Real results carry the
 * resulting lab's own range, which always wins. A null bound means the range is
 * one-sided ("37 U/L or below" → refLow null, refHigh 37).
 */
export const ANALYTES = {
  // --- Blood counts ---
  hemoglobin: {
    label: 'Hemoglobin',
    unit: 'g/dL',
    refLow: 13.5,
    refHigh: 17.5,
    loinc: '718-7',
  },
  platelets: {
    label: 'Platelets',
    unit: 'K/µL',
    refLow: 150,
    refHigh: 400,
    loinc: '777-3',
  },
  wbc: { label: 'WBC', unit: 'K/µL', refLow: 4.0, refHigh: 11.0, loinc: '6690-2' },
  anc: { label: 'ANC', unit: 'K/µL', refLow: 1.8, refHigh: 7.7, loinc: '751-8' },
  lymphocytes: {
    label: 'Lymphocytes (abs)',
    unit: 'K/µL',
    refLow: 1.0,
    refHigh: 4.8,
    loinc: '731-0',
  },
  monocytes: {
    label: 'Monocytes (abs)',
    unit: 'K/µL',
    refLow: 0.2,
    refHigh: 1.0,
    loinc: '742-7',
  },
  eosinophils: {
    label: 'Eosinophils (abs)',
    unit: 'K/µL',
    refLow: null,
    refHigh: 0.5,
    loinc: '711-2',
  },
  basophils: {
    label: 'Basophils (abs)',
    unit: 'K/µL',
    refLow: null,
    refHigh: 0.2,
    loinc: '704-7',
  },
  blasts: {
    label: 'Peripheral blasts',
    unit: '%',
    refLow: 0,
    refHigh: 0,
    loinc: '709-7',
  },
  rbc: { label: 'RBC', unit: 'M/µL', refLow: 4.5, refHigh: 5.9, loinc: '789-8' },
  hematocrit: {
    label: 'Hematocrit',
    unit: '%',
    refLow: 41,
    refHigh: 53,
    loinc: '4544-3',
  },
  mcv: { label: 'MCV', unit: 'fL', refLow: 80, refHigh: 100, loinc: '787-2' },
  mch: { label: 'MCH', unit: 'pg', refLow: 27, refHigh: 33, loinc: '785-6' },
  mchc: { label: 'MCHC', unit: 'g/dL', refLow: 32, refHigh: 36, loinc: '786-4' },
  rdw: { label: 'RDW', unit: '%', refLow: 11.5, refHigh: 14.5, loinc: '788-0' },

  // --- Kidney ---
  creatinine: {
    label: 'Creatinine',
    unit: 'mg/dL',
    refLow: 0.6,
    refHigh: 1.3,
    loinc: '2160-0',
  },
  egfr: {
    label: 'eGFR',
    unit: 'mL/min/1.73m²',
    refLow: 60,
    refHigh: null,
    loinc: '98979-8',
  },
  bun: { label: 'BUN', unit: 'mg/dL', refLow: 6, refHigh: 20, loinc: '3094-0' },
  uacr: {
    label: 'Urine albumin/creatinine',
    unit: 'mg/g',
    refLow: null,
    refHigh: 30,
    loinc: '9318-7',
  },
  urineProtein: {
    label: 'Urine protein',
    unit: 'mg/dL',
    refLow: null,
    refHigh: null,
    loinc: '2888-6',
  },
  magnesium: {
    label: 'Magnesium',
    unit: 'mg/dL',
    refLow: 1.6,
    refHigh: 2.6,
    loinc: '19123-9',
  },

  // --- Electrolytes & chemistry ---
  sodium: { label: 'Sodium', unit: 'mEq/L', refLow: 135, refHigh: 145, loinc: '2951-2' },
  potassium: {
    label: 'Potassium',
    unit: 'mEq/L',
    refLow: 3.5,
    refHigh: 5.1,
    loinc: '2823-3',
  },
  chloride: {
    label: 'Chloride',
    unit: 'mEq/L',
    refLow: 98,
    refHigh: 107,
    loinc: '2075-0',
  },
  co2: {
    label: 'CO2 (bicarbonate)',
    unit: 'mEq/L',
    refLow: 22,
    refHigh: 29,
    loinc: '2028-9',
  },
  anionGap: {
    label: 'Anion gap',
    unit: 'mEq/L',
    refLow: 8,
    refHigh: 16,
    loinc: '33037-3',
  },
  glucose: { label: 'Glucose', unit: 'mg/dL', refLow: 70, refHigh: 140, loinc: '2345-7' },
  calcium: {
    label: 'Calcium',
    unit: 'mg/dL',
    refLow: 8.5,
    refHigh: 10.5,
    loinc: '17861-6',
  },

  // --- Liver ---
  ast: { label: 'AST', unit: 'U/L', refLow: null, refHigh: 37, loinc: '1920-8' },
  alt: { label: 'ALT', unit: 'U/L', refLow: null, refHigh: 55, loinc: '1742-6' },

  // --- Cell turnover ---
  ldh: { label: 'LDH', unit: 'U/L', refLow: 130, refHigh: 250, loinc: '2532-0' },
  uricAcid: {
    label: 'Uric acid',
    unit: 'mg/dL',
    refLow: 3.8,
    refHigh: 8.5,
    loinc: '3084-1',
  },

  // --- Mast cells ---
  tryptase: {
    label: 'Tryptase',
    unit: 'µg/L',
    refLow: null,
    refHigh: 10.9,
    loinc: '21582-2',
  },
};

/**
 * How the Labs screen groups analytes. Keys not in the catalog are ignored,
 * and catalog keys missing here fall into "Other".
 */
export const ANALYTE_GROUPS = [
  [
    'Blood counts',
    [
      'hemoglobin',
      'platelets',
      'wbc',
      'anc',
      'lymphocytes',
      'monocytes',
      'eosinophils',
      'basophils',
      'blasts',
      'rbc',
      'hematocrit',
      'mcv',
      'mch',
      'mchc',
      'rdw',
    ],
  ],
  ['Kidney', ['creatinine', 'egfr', 'bun', 'uacr', 'urineProtein']],
  [
    'Chemistry',
    [
      'sodium',
      'potassium',
      'chloride',
      'co2',
      'anionGap',
      'glucose',
      'calcium',
      'magnesium',
      'uricAcid',
      'ldh',
    ],
  ],
  ['Liver', ['ast', 'alt']],
  ['Other', ['tryptase']],
];

/** The group name for an analyte key. */
export function analyteGroup(key) {
  return ANALYTE_GROUPS.find(([, keys]) => keys.includes(key))?.[0] ?? 'Other';
}

/** Display label for an analyte key (unknown keys fall back to the key). */
export const analyteLabel = (key) => ANALYTES[key]?.label || key;

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

/**
 * Flag a value against a (possibly one-sided) reference range.
 * @returns {'low'|'high'|'normal'}
 */
export function rangeFlag(value, refLow, refHigh) {
  if (isNum(refLow) && value < refLow) return 'low';
  if (isNum(refHigh) && value > refHigh) return 'high';
  return 'normal';
}

/** "ref 130–250", "ref ≤ 37", "ref ≥ 60", or '' when there's no range. */
export function refText(refLow, refHigh) {
  const lo = isNum(refLow);
  const hi = isNum(refHigh);
  if (lo && hi) return `ref ${refLow}–${refHigh}`;
  if (hi) return `ref ≤ ${refHigh}`;
  if (lo) return `ref ≥ ${refLow}`;
  return '';
}
