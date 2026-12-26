/**
 * Canonical lab analytes the server accepts. Mirrors web/src/data/analytes.js
 * (labels live client-side); test/analytes.test.js keeps the two in sync.
 *
 * `refLow`/`refHigh` are fallbacks only — a result's own lab-provided range
 * wins. A null bound means the range is one-sided.
 */
export const ANALYTES = {
  hemoglobin: { unit: 'g/dL', refLow: 13.5, refHigh: 17.5, loinc: '718-7' },
  platelets: { unit: 'K/µL', refLow: 150, refHigh: 400, loinc: '777-3' },
  wbc: { unit: 'K/µL', refLow: 4.0, refHigh: 11.0, loinc: '6690-2' },
  anc: { unit: 'K/µL', refLow: 1.8, refHigh: 7.7, loinc: '751-8' },
  lymphocytes: { unit: 'K/µL', refLow: 1.0, refHigh: 4.8, loinc: '731-0' },
  monocytes: { unit: 'K/µL', refLow: 0.2, refHigh: 1.0, loinc: '742-7' },
  eosinophils: { unit: 'K/µL', refLow: null, refHigh: 0.5, loinc: '711-2' },
  basophils: { unit: 'K/µL', refLow: null, refHigh: 0.2, loinc: '704-7' },
  blasts: { unit: '%', refLow: 0, refHigh: 0, loinc: '709-7' },
  rbc: { unit: 'M/µL', refLow: 4.5, refHigh: 5.9, loinc: '789-8' },
  hematocrit: { unit: '%', refLow: 41, refHigh: 53, loinc: '4544-3' },
  mcv: { unit: 'fL', refLow: 80, refHigh: 100, loinc: '787-2' },
  mch: { unit: 'pg', refLow: 27, refHigh: 33, loinc: '785-6' },
  mchc: { unit: 'g/dL', refLow: 32, refHigh: 36, loinc: '786-4' },
  rdw: { unit: '%', refLow: 11.5, refHigh: 14.5, loinc: '788-0' },
  creatinine: { unit: 'mg/dL', refLow: 0.6, refHigh: 1.3, loinc: '2160-0' },
  egfr: { unit: 'mL/min/1.73m²', refLow: 60, refHigh: null, loinc: '98979-8' },
  bun: { unit: 'mg/dL', refLow: 6, refHigh: 20, loinc: '3094-0' },
  uacr: { unit: 'mg/g', refLow: null, refHigh: 30, loinc: '9318-7' },
  urineProtein: { unit: 'mg/dL', refLow: null, refHigh: null, loinc: '2888-6' },
  magnesium: { unit: 'mg/dL', refLow: 1.6, refHigh: 2.6, loinc: '19123-9' },
  sodium: { unit: 'mEq/L', refLow: 135, refHigh: 145, loinc: '2951-2' },
  potassium: { unit: 'mEq/L', refLow: 3.5, refHigh: 5.1, loinc: '2823-3' },
  chloride: { unit: 'mEq/L', refLow: 98, refHigh: 107, loinc: '2075-0' },
  co2: { unit: 'mEq/L', refLow: 22, refHigh: 29, loinc: '2028-9' },
  anionGap: { unit: 'mEq/L', refLow: 8, refHigh: 16, loinc: '33037-3' },
  glucose: { unit: 'mg/dL', refLow: 70, refHigh: 140, loinc: '2345-7' },
  calcium: { unit: 'mg/dL', refLow: 8.5, refHigh: 10.5, loinc: '17861-6' },
  ast: { unit: 'U/L', refLow: null, refHigh: 37, loinc: '1920-8' },
  alt: { unit: 'U/L', refLow: null, refHigh: 55, loinc: '1742-6' },
  ldh: { unit: 'U/L', refLow: 130, refHigh: 250, loinc: '2532-0' },
  uricAcid: { unit: 'mg/dL', refLow: 3.8, refHigh: 8.5, loinc: '3084-1' },
  tryptase: { unit: 'µg/L', refLow: null, refHigh: 10.9, loinc: '21582-2' },
};

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

/**
 * Clinical flag for a value. Uses `range` (the result's own lab-provided
 * bounds) when given, else the catalog default; unknown analytes with no
 * range are 'normal' rather than an error.
 *
 * @param {string} analyte
 * @param {number} value
 * @param {{ refLow?: number|null, refHigh?: number|null }} [range]
 * @returns {'low'|'high'|'critical'|'normal'}
 */
export function computeFlag(analyte, value, range) {
  if (analyte === 'blasts') {
    if (value <= 0) return 'normal';
    return value >= 5 ? 'critical' : 'high';
  }
  const own = range && (isNum(range.refLow) || isNum(range.refHigh));
  const { refLow, refHigh } = own ? range : ANALYTES[analyte] || {};
  if (isNum(refLow) && value < refLow) return 'low';
  if (isNum(refHigh) && value > refHigh) return 'high';
  return 'normal';
}
