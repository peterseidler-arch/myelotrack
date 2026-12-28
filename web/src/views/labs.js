import { el, clear } from '../lib/dom.js';
import { store } from '../state/store.js';
import { fmtDate, formatVal } from '../lib/format.js';
import { lineChart } from '../lib/charts.js';
import { SOURCES } from '../data/sources.js';
import { labFlag, flagWord } from '../data/labs.js';
import { ANALYTES, ANALYTE_GROUPS, analyteGroup, refText } from '../data/analytes.js';
import { USE_API } from '../config.js';
import { openLabImportSheet } from '../ui/lab-import.js';
import { askCard } from '../ui/ask-box.js';

const importButton = () =>
  el(
    'button',
    { class: 'btn secondary', style: 'margin-bottom:14px', onclick: openLabImportSheet },
    'Import labs',
  );

// UI-only selection state; persists across re-renders.
let activeAnalyte = 'hemoglobin';
let activeRange = '1y';
let selectedAt = null; // collectedAt of the inspected draw; null = latest
let showAll = false;

const RANGES = [
  ['3m', '3M', 91],
  ['1y', '1Y', 366],
  ['5y', '5Y', 1827],
  ['all', 'All', Infinity],
];
const HISTORY_PREVIEW = 8;

/** Render the Labs tab: cross-care-team CBC trends with source provenance. */
export function renderLabs(container) {
  const { labs } = store.state;
  clear(container);

  // Catalog order (counts, kidney, liver, turnover); unknown analytes last.
  const order = Object.keys(ANALYTES);
  const rank = (k) => (order.includes(k) ? order.indexOf(k) : order.length);
  const analyteKeys = Object.keys(labs).sort((a, b) => rank(a) - rank(b));
  if (analyteKeys.length === 0) {
    container.append(
      el(
        'div',
        { class: 'empty' },
        'No lab results yet — import MyChart PDFs or a lab history file, or connect a care team.',
      ),
      importButton(),
    );
    return;
  }
  if (!labs[activeAnalyte]) activeAnalyte = analyteKeys[0];

  container.append(importButton());

  // Ask your results (hidden unless the server has Ask switched on).
  const ask = askCard({
    rerender: () => renderLabs(container),
    openLab: (key, day) => {
      if (!labs[key]) return;
      activeAnalyte = key;
      activeRange = 'all';
      showAll = false;
      const hit = labs[key].series.find(
        (p) => new Date(p.collectedAt).toISOString().slice(0, 10) === day,
      );
      selectedAt = hit ? hit.collectedAt : null;
      renderLabs(container);
      container
        .querySelector('.lab-chart')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
  });
  if (ask) container.append(ask);

  // --- Group switcher, then the analytes in that group ---
  const group = analyteGroup(activeAnalyte);
  const groups = ANALYTE_GROUPS.map(([name]) => name).filter((name) =>
    analyteKeys.some((k) => analyteGroup(k) === name),
  );
  const pick = (key) => {
    activeAnalyte = key;
    selectedAt = null;
    showAll = false;
    renderLabs(container);
  };
  if (groups.length > 1) {
    container.append(
      el(
        'div',
        { class: 'lab-groups' },
        groups.map((name) =>
          el(
            'button',
            {
              class: name === group ? 'active' : '',
              onclick: () => pick(analyteKeys.find((k) => analyteGroup(k) === name)),
            },
            name,
          ),
        ),
      ),
    );
  }
  const tabs = el('div', { class: 'lab-tabs' });
  for (const key of analyteKeys.filter((k) => analyteGroup(k) === group)) {
    tabs.append(
      el(
        'button',
        {
          class: 'chip' + (key === activeAnalyte ? ' active' : ''),
          onclick: () => pick(key),
        },
        labs[key].label,
      ),
    );
  }
  container.append(tabs);

  const analyte = labs[activeAnalyte];
  const latest = analyte.series[analyte.series.length - 1];

  // --- Time range: only offer ranges that would show something different ---
  const firstT = new Date(analyte.series[0].collectedAt).getTime();
  const lastT = new Date(latest.collectedAt).getTime();
  const spanDays = (lastT - firstT) / 864e5;
  const ranges = RANGES.filter(
    ([, , days], i) => days === Infinity || spanDays > (RANGES[i - 1]?.[2] ?? 0),
  );
  if (!ranges.some(([id]) => id === activeRange)) activeRange = 'all';
  const days = RANGES.find(([id]) => id === activeRange)[2];
  const series = analyte.series.filter(
    (p) => lastT - new Date(p.collectedAt).getTime() <= days * 864e5,
  );
  const shown = { ...analyte, series: series.length ? series : [latest] };

  let selIndex = shown.series.length - 1;
  if (selectedAt) {
    const i = shown.series.findIndex((p) => String(p.collectedAt) === String(selectedAt));
    if (i >= 0) selIndex = i;
  }
  const point = shown.series[selIndex];
  const flag = labFlag(labs, activeAnalyte, point.value, point);
  const isLatest = point === latest;

  // --- Headline value + chart ---
  const card = el('div', { class: 'card' });
  card.append(
    el('div', { class: 'chart-val' }, [
      el('span', { class: 'big' }, formatVal(point.value)),
      el('span', { class: 'unit' }, analyte.unit),
      el('span', { class: 'rng' }, [
        el('div', { class: 'flag-' + flag, style: 'font-weight:700' }, flagWord(flag)),
        el(
          'div',
          {},
          activeAnalyte === 'blasts'
            ? 'ref 0%'
            : refText(point.refLow ?? analyte.refLow, point.refHigh ?? analyte.refHigh),
        ),
      ]),
    ]),
  );
  card.append(
    el(
      'div',
      { style: 'font-size:13px;color:var(--label-2);margin-bottom:12px' },
      `${isLatest ? 'Latest · ' : ''}${fmtDate(point.collectedAt, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })} · ${SOURCES[point.source]?.name || point.source}`,
    ),
  );
  card.append(
    lineChart(shown, activeAnalyte, {
      selected: selIndex,
      onSelect: (i) => {
        selectedAt = shown.series[i].collectedAt;
        renderLabs(container);
      },
    }),
  );

  if (spanDays > 91) {
    card.append(
      el(
        'div',
        { class: 'seg small' },
        ranges.map(([id, label]) =>
          el(
            'button',
            {
              class: id === activeRange ? 'active' : '',
              onclick: () => {
                activeRange = id;
                selectedAt = null;
                renderLabs(container);
              },
            },
            label,
          ),
        ),
      ),
    );
  }

  // Source legend, only when more than one care team contributed.
  const seenSources = [...new Set(shown.series.map((p) => p.source))];
  if (seenSources.length > 1) {
    const legend = el('div', { class: 'legend' });
    for (const source of seenSources) {
      legend.append(
        el('div', { class: 'k' }, [
          el('span', { class: 'sw', style: `background:${SOURCES[source]?.color}` }),
          SOURCES[source]?.name || source,
        ]),
      );
    }
    card.append(legend);
  }
  container.append(card);

  // --- All results (newest first) ---
  const list = el('div', { class: 'card tight' });
  const history = [...analyte.series].reverse();
  const visible = showAll ? history : history.slice(0, HISTORY_PREVIEW);
  container.append(
    el('div', { class: 'section-title' }, `All results · ${history.length}`),
  );
  for (const point of visible) {
    const pointFlag = labFlag(labs, activeAnalyte, point.value, point);
    list.append(
      el('div', { class: 'row' }, [
        el('div', { class: 'grow' }, [
          el('div', { class: 'title' }, `${formatVal(point.value)} ${analyte.unit}`),
          el(
            'div',
            { class: 'sub' },
            fmtDate(point.collectedAt, {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            }),
          ),
        ]),
        el('span', { class: 'pill src-' + point.source }, [
          el('span', {
            class: 'dot',
            style: `background:${SOURCES[point.source].color}`,
          }),
          SOURCES[point.source].name.split(' ')[0],
        ]),
        el(
          'span',
          {
            class: 'flag-' + pointFlag,
            style: 'font-size:13px;font-weight:600;min-width:56px;text-align:right',
          },
          flagWord(pointFlag),
        ),
      ]),
    );
  }
  if (history.length > visible.length) {
    list.append(
      el(
        'button',
        {
          class: 'show-more',
          onclick: () => {
            showAll = true;
            renderLabs(container);
          },
        },
        `Show all ${history.length} results`,
      ),
    );
  }
  container.append(list);
  container.append(
    el(
      'p',
      { class: 'disclaimer' },
      'Tap the chart to see any draw. Results from every care team share one timeline, and each is flagged against its own lab’s range.' +
        (USE_API
          ? ''
          : ' Offline mode: values are sample data, and imports last until you refresh.'),
    ),
  );
}
