import { el } from '../lib/dom.js';
import { store } from '../state/store.js';
import { api } from '../api/client.js';
import { labsToStore } from '../api/adapters.js';
import { USE_API } from '../config.js';
import { openSheet, closeSheet } from './sheet.js';
import { toast } from './toast.js';
import { fmtDate } from '../lib/format.js';
import { ANALYTES, analyteLabel, rangeFlag } from '../data/analytes.js';
import { SOURCES } from '../data/sources.js';
import { flagWord } from '../data/labs.js';
import { dayKey } from '../lib/mychart/parse.js';
import { parseLabHistory } from '../lib/lab-history.js';
import { mergeIntoLabs, resultsBySource } from '../lib/lab-merge.js';

const SOURCE_CHOICES = ['msk', 'capital-health'];
const BATCH = 500; // the API's limit per import call
const PREVIEW = 100; // rows shown before "Show all"

const isHistoryFile = (file) =>
  file.type === 'application/json' || /\.json$/i.test(file.name);

/** Read one chosen file, on this device: a lab-history file or a MyChart PDF. */
async function readFile(file) {
  if (isHistoryFile(file)) {
    return { file: file.name, ...parseLabHistory(await file.text()) };
  }
  const { readMyChartFile } = await import('../lib/mychart/read-file.js');
  return readMyChartFile(file);
}

/**
 * Open the "Import labs" sheet: pick MyChart PDF printouts or a MyeloTrack
 * lab-history file, review what was read, choose the care team, then save.
 * Files are parsed on this device; only the numbers are sent to the server.
 */
export function openLabImportSheet() {
  openSheet((sheet) => {
    sheet.append(
      el('h2', {}, 'Import labs'),
      el(
        'p',
        { class: 'lede' },
        'Choose “Test Details” or “Result Trends” PDFs saved from MyChart, or a MyeloTrack lab history file. They’re read on this device — only the numbers are saved.',
      ),
    );

    const input = el('input', {
      type: 'file',
      accept: 'application/pdf,.pdf,application/json,.json',
      multiple: '',
      style: 'display:none',
    });
    const pick = el(
      'button',
      { class: 'btn', onclick: () => input.click() },
      'Choose files',
    );
    const review = el('div');
    sheet.append(input, pick, review);

    input.addEventListener('change', async () => {
      const files = [...input.files];
      if (!files.length) return;
      pick.disabled = true;
      pick.textContent = `Reading ${files.length} file${files.length > 1 ? 's' : ''}…`;
      try {
        const parsed = [];
        for (const f of files) {
          try {
            parsed.push(await readFile(f));
          } catch {
            parsed.push({ file: f.name, kind: 'error', results: [], skipped: [] });
          }
        }
        renderReview(review, parsed);
      } finally {
        pick.disabled = false;
        pick.className = 'btn secondary';
        pick.textContent = 'Choose different files';
        input.value = '';
      }
    });
  });
}

/** Show what was read, the care-team choice, and the save button. */
function renderReview(container, parsed) {
  container.replaceChildren();
  const hasResults = parsed.some((p) => p.results.length);
  const detected = parsed.map((p) => p.source).find(Boolean);
  let source = SOURCE_CHOICES.includes(detected) ? detected : 'msk';

  // Per-file summary.
  const files = el('div', { class: 'card tight', style: 'margin-top:16px' });
  for (const p of parsed) {
    const status =
      p.kind === 'error'
        ? 'Couldn’t read this file'
        : p.kind === 'unknown'
          ? 'Not a MyChart printout or lab history file'
          : `${p.results.length} tracked result${p.results.length === 1 ? '' : 's'}`;
    files.append(
      el('div', { class: 'row' }, [
        el('div', { class: 'grow' }, [
          el('div', { class: 'title' }, p.title || p.file),
          el('div', { class: 'sub' }, status),
        ]),
      ]),
    );
  }
  container.append(files);

  if (!hasResults) {
    container.append(
      el(
        'p',
        { class: 'disclaimer' },
        `Nothing to import. MyeloTrack tracks: ${Object.keys(ANALYTES).map(analyteLabel).join(', ')}.`,
      ),
    );
    return;
  }

  // Care team the printouts came from (Trends printouts don't name the lab).
  // A lab-history file already names one for every result.
  const body = el('div');
  if (parsed.some((p) => p.results.some((r) => !r.source))) {
    container.append(el('div', { class: 'section-title' }, 'Care team'));
    const seg = el('div', { class: 'seg' });
    for (const key of SOURCE_CHOICES) {
      seg.append(
        el(
          'button',
          {
            class: 'seg-btn' + (key === source ? ' active' : ''),
            onclick: (e) => {
              source = key;
              seg
                .querySelectorAll('.seg-btn')
                .forEach((b) => b.classList.remove('active'));
              e.currentTarget.classList.add('active');
              renderResults(body, parsed, source);
            },
          },
          SOURCES[key].name,
        ),
      );
    }
    container.append(seg);
  }
  container.append(body);
  renderResults(body, parsed, source);
}

/** The merged results, newest first and grouped by day, with the save button. */
function renderResults(container, parsed, pickedSource, showAll = false) {
  container.replaceChildren();
  const groups = resultsBySource(parsed, pickedSource);
  const rows = groups
    .flatMap(([source, results]) => results.map((r) => ({ ...r, source })))
    .sort((a, b) => b.collectedAt - a.collectedAt);
  const count = rows.length.toLocaleString();

  container.append(el('div', { class: 'section-title' }, `${count} results`));
  const list = el('div', { class: 'card tight' });
  let lastHeading = '';
  for (const r of showAll ? rows : rows.slice(0, PREVIEW)) {
    const day = fmtDate(r.collectedAt, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const heading = groups.length > 1 ? `${day} · ${SOURCES[r.source].name}` : day;
    if (heading !== lastHeading) {
      lastHeading = heading;
      list.append(
        el('div', { class: 'sub', style: 'padding:10px 0 2px;font-weight:600' }, heading),
      );
    }
    const flag = rangeFlag(r.value, r.refLow, r.refHigh);
    list.append(
      el('div', { class: 'row' }, [
        el('div', { class: 'grow' }, [
          el('div', { class: 'title' }, analyteLabel(r.analyte)),
        ]),
        el('div', {}, `${r.qualifier || ''}${r.value} ${r.unit}`),
        el(
          'span',
          {
            class: 'flag-' + flag,
            style: 'font-size:13px;font-weight:600;min-width:56px;text-align:right',
          },
          flagWord(flag),
        ),
      ]),
    );
  }
  container.append(list);
  if (!showAll && rows.length > PREVIEW) {
    container.append(
      el(
        'button',
        {
          class: 'btn small ghost',
          onclick: () => renderResults(container, parsed, pickedSource, true),
        },
        `Show all ${count}`,
      ),
    );
  }

  const skipped = parsed.flatMap((p) => p.skipped);
  if (skipped.length) {
    container.append(
      el(
        'p',
        { class: 'disclaimer' },
        `${skipped.length} other component${skipped.length === 1 ? '' : 's'} not tracked, skipped.`,
      ),
    );
  }

  const save = el(
    'button',
    {
      class: 'btn',
      onclick: async () => {
        save.disabled = true;
        try {
          await saveResults(groups);
          closeSheet();
        } catch (err) {
          toast(
            err.partial
              ? 'Import stopped partway. Save again to finish; nothing is duplicated'
              : 'Import failed — nothing was saved',
          );
          save.disabled = false;
        }
      },
    },
    `Save ${count} results`,
  );
  container.append(save);
}

/**
 * Persist via the API (or, offline, into this session's store).
 * @param {[source: string, results: object[]][]} groups
 */
async function saveResults(groups) {
  if (USE_API) {
    const total = { added: 0, updated: 0, unchanged: 0 };
    let labs;
    let saved = false;
    try {
      for (const [source, results] of groups) {
        for (let i = 0; i < results.length; i += BATCH) {
          const counts = await api.importLabs({
            source,
            results: results.slice(i, i + BATCH).map(toPayload),
          });
          for (const k of Object.keys(total)) total[k] += counts[k];
          saved = true;
        }
      }
      labs = labsToStore(await api.getLabs());
    } catch (err) {
      throw Object.assign(new Error('import failed', { cause: err }), {
        partial: saved,
      });
    }
    store.commit((s) => {
      s.labs = labs;
    });
    const parts = [`${total.added} added`];
    if (total.updated) parts.push(`${total.updated} updated`);
    if (total.unchanged) parts.push(`${total.unchanged} already saved`);
    toast(parts.join(' · '));
    return;
  }

  // Offline mode: merge into the in-memory labs (gone on refresh).
  store.commit((s) => {
    for (const [source, results] of groups) mergeIntoLabs(s.labs, results, source);
  });
  const count = groups.reduce((n, [, results]) => n + results.length, 0);
  toast(`${count} results added for this session (offline mode)`);
}

const toPayload = (r) => ({
  analyte: r.analyte,
  value: r.value,
  refLow: r.refLow,
  refHigh: r.refHigh,
  collectedAt: r.collectedAt.toISOString(),
  day: dayKey(r.collectedAt),
  dateOnly: r.dateOnly,
  ...(r.qualifier ? { qualifier: r.qualifier } : {}),
});
