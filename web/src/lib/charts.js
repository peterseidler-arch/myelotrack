import { SOURCES } from '../data/sources.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Round, readable tick values covering [min, max]. */
function niceTicks(min, max, count = 4) {
  const span = max - min || Math.abs(max) || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) {
    ticks.push(Number(v.toFixed(10)));
  }
  return ticks;
}

/** Date ticks for a time span: months for short spans, years for long ones. */
function timeTicks(t0, t1) {
  const days = (t1 - t0) / 864e5;
  const ticks = [];
  const d = new Date(t0);
  if (days > 730) {
    for (let y = d.getFullYear() + 1; new Date(y, 0, 1) <= t1; y++) {
      ticks.push({ t: new Date(y, 0, 1).getTime(), label: String(y) });
    }
  } else {
    const every = days > 300 ? 3 : days > 120 ? 2 : 1;
    const m = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    for (; m <= t1; m.setMonth(m.getMonth() + every)) {
      const label = m.getMonth() === 0 ? String(m.getFullYear()) : MONTHS[m.getMonth()];
      ticks.push({ t: m.getTime(), label });
    }
  }
  return ticks;
}

/**
 * Render an SVG line chart of a lab analyte's time series: x is real time (so
 * gaps between draws show as gaps), with date and value axes, a shaded
 * reference band, and points colored by their source institution.
 *
 * @param {object} analyte - a labs[key] entry: { unit, refLow, refHigh, series }
 * @param {string} analyteKey - e.g. 'hemoglobin' (drives special-casing)
 * @param {{ selected?: number, onSelect?: (index: number) => void }} [opts]
 *   `selected` is an index into `analyte.series` to highlight (default: last).
 * @returns {SVGSVGElement}
 */
export function lineChart(analyte, analyteKey, opts = {}) {
  const W = 360;
  const H = 170;
  const left = 34; // room for value labels
  const right = 10;
  const top = 10;
  const bottom = 22; // room for date labels
  const points = analyte.series;
  const values = points.map((p) => p.value);
  const times = points.map((p) => new Date(p.collectedAt).getTime());
  const isBlasts = analyteKey === 'blasts';

  // Reference bounds may be one-sided ("≤ 37") — a missing bound is null.
  const hasLow = Number.isFinite(analyte.refLow);
  const hasHigh = Number.isFinite(analyte.refHigh);
  const bounds = [hasLow && analyte.refLow, hasHigh && analyte.refHigh].filter(
    (b) => b !== false,
  );
  let min = Math.min(...values, ...bounds);
  let max = Math.max(...values, ...bounds);
  if (isBlasts) {
    min = 0;
    max = Math.max(6, max + 1);
  }
  const pad = (max - min || Math.abs(max) || 1) * 0.08;
  min = Math.max(isBlasts || min >= 0 ? 0 : -Infinity, min - pad);
  max += pad;
  const yTicks = niceTicks(min, max);
  min = Math.min(min, yTicks[0]);
  max = Math.max(max, yTicks[yTicks.length - 1]);
  const range = max - min || 1;

  let t0 = Math.min(...times);
  let t1 = Math.max(...times);
  if (t1 - t0 < 864e5 * 14) {
    // A lone draw or a tight cluster: give it two weeks either side.
    t0 -= 864e5 * 14;
    t1 += 864e5 * 14;
  }
  const x = (t) => left + ((t - t0) / (t1 - t0)) * (W - left - right);
  const y = (v) => top + (1 - (v - min) / range) * (H - top - bottom);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'spark lab-chart');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');

  const add = (tag, attrs, text) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const key in attrs) node.setAttribute(key, attrs[key]);
    if (text != null) node.textContent = text;
    svg.append(node);
    return node;
  };

  // Value gridlines and labels.
  for (const v of yTicks) {
    add('line', { x1: left, x2: W - right, y1: y(v), y2: y(v), class: 'grid' });
    add(
      'text',
      { x: left - 6, y: y(v) + 4, class: 'axis', 'text-anchor': 'end' },
      String(v),
    );
  }
  // Date labels.
  const tTicks = timeTicks(t0, t1);
  const minGap = 34;
  let lastX = -Infinity;
  for (const tick of tTicks) {
    const tx = x(tick.t);
    if (tx - lastX < minGap || tx > W - right - 8) continue;
    lastX = tx;
    add('line', { x1: tx, x2: tx, y1: H - bottom, y2: H - bottom + 4, class: 'grid' });
    add('text', { x: tx, y: H - 6, class: 'axis', 'text-anchor': 'middle' }, tick.label);
  }

  // Reference band (or a single "0" line for blasts, where any is abnormal).
  const plotTop = top;
  const plotBottom = H - bottom;
  if (isBlasts) {
    add('line', { x1: left, x2: W - right, y1: y(0), y2: y(0), class: 'ref' });
  } else if (hasLow || hasHigh) {
    const bandTop = hasHigh ? y(analyte.refHigh) : plotTop;
    const bandBottom = hasLow ? y(analyte.refLow) : plotBottom;
    add('rect', {
      x: left,
      y: bandTop,
      width: W - left - right,
      height: Math.max(0, bandBottom - bandTop),
      class: 'band',
    });
    for (const rv of bounds) {
      add('line', { x1: left, x2: W - right, y1: y(rv), y2: y(rv), class: 'ref' });
    }
  }

  // Trend line.
  const linePath = points
    .map((p, i) => `${i ? 'L' : 'M'}${x(times[i]).toFixed(1)} ${y(p.value).toFixed(1)}`)
    .join(' ');
  add('path', { d: linePath, class: 'line' });

  // Points, colored by source. Dense series get small dots.
  const dense = points.length > 40;
  const r = dense ? 1.8 : 4;
  const selected = opts.selected ?? points.length - 1;
  points.forEach((p, i) => {
    add('circle', {
      cx: x(times[i]),
      cy: y(p.value),
      r,
      fill: SOURCES[p.source]?.color || 'var(--blue)',
      class: dense ? 'pt dense' : 'pt',
    });
  });
  const sel = points[selected];
  if (sel) {
    add('line', {
      x1: x(times[selected]),
      x2: x(times[selected]),
      y1: plotTop,
      y2: plotBottom,
      class: 'cursor',
    });
    add('circle', {
      cx: x(times[selected]),
      cy: y(sel.value),
      r: 6.5,
      fill: 'var(--bg-elev)',
      stroke: SOURCES[sel.source]?.color || 'var(--blue)',
      'stroke-width': 3,
    });
  }

  // Tap or drag anywhere to inspect the nearest draw.
  if (opts.onSelect) {
    const pick = (ev) => {
      const box = svg.getBoundingClientRect();
      const px = ((ev.clientX - box.left) / box.width) * W;
      let best = 0;
      times.forEach((t, i) => {
        if (Math.abs(x(t) - px) < Math.abs(x(times[best]) - px)) best = i;
      });
      if (best !== selected) opts.onSelect(best);
    };
    svg.style.touchAction = 'pan-y';
    svg.addEventListener('pointerdown', pick);
  }

  return svg;
}

/**
 * A lightweight sparkline for a plain number series (no source or reference
 * band). Draws in `currentColor`, so set the returned SVG's `color` to tone it.
 *
 * @param {number[]} values - oldest → newest
 * @param {{ min?: number, max?: number, height?: number }} [opts]
 * @returns {SVGSVGElement}
 */
export function sparkline(values, opts = {}) {
  const W = 360;
  const H = opts.height || 88;
  const padX = 8;
  const padY = 12;
  const min = opts.min ?? Math.min(...values);
  const max = opts.max ?? Math.max(...values);
  const range = max - min || 1;
  const x = (i) => padX + (i / Math.max(1, values.length - 1)) * (W - padX * 2);
  const y = (v) => padY + (1 - (v - min) / range) * (H - padY * 2);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

  const linePath = values
    .map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`)
    .join(' ');

  const defs = document.createElementNS(SVG_NS, 'defs');
  defs.innerHTML = `<linearGradient id="spark_grad" x1="0" x2="0" y1="0" y2="1">
    <stop offset="0%" stop-color="currentColor" stop-opacity="0.26"/>
    <stop offset="100%" stop-color="currentColor" stop-opacity="0"/></linearGradient>`;
  svg.append(defs);

  const add = (tag, attrs) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const key in attrs) node.setAttribute(key, attrs[key]);
    svg.append(node);
    return node;
  };

  add('path', {
    d: `${linePath} L ${x(values.length - 1)} ${H} L ${x(0)} ${H} Z`,
    fill: 'url(#spark_grad)',
    stroke: 'none',
  });
  add('path', {
    d: linePath,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 2.5,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
  });
  add('circle', {
    cx: x(values.length - 1),
    cy: y(values[values.length - 1]),
    r: 5,
    fill: 'var(--bg-elev)',
    stroke: 'currentColor',
    'stroke-width': 3,
  });
  return svg;
}
