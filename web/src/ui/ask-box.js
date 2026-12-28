import { el, clear } from '../lib/dom.js';
import { formatVal } from '../lib/format.js';
import { api } from '../api/client.js';
import { USE_API } from '../config.js';
import { ANALYTES } from '../data/analytes.js';
import { SOURCES } from '../data/sources.js';

/**
 * "Ask your data" card for the Labs screen. Questions go to the server, which
 * answers from this account's own labs and medications (Claude on Vertex AI)
 * and returns the records it used. Each cited result is a chip; tapping a lab
 * chip opens that test's chart at that draw.
 *
 * The card element is built once and reused across Labs re-renders, so a
 * half-typed question or an answer survives switching tests.
 */
const SUGGESTIONS = [
  'How has my hemoglobin changed this year?',
  'When were my platelets last above the normal range?',
  'Which results were flagged at my most recent draw?',
];
const MAX_CHARS = 500;

let enabled = null; // null = not checked yet
let card = null;
let onOpenLab = () => {};

const label = (key) => ANALYTES[key]?.label || key;
const shortDay = (day) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

const errorText = (err) => {
  if (err?.code === 'ask_limit')
    return 'You have asked a lot this hour. Try again later.';
  if (err?.code === 'ask_busy') return 'Ask is busy right now. Try again in a minute.';
  if (err?.code === 'ask_not_configured')
    return 'Ask is not switched on for this app yet.';
  return "Couldn't get an answer just now. Try again.";
};

function citationChip(c) {
  if (c.kind === 'medication') {
    return el(
      'span',
      { class: 'ask-cite med' },
      `${c.name}${c.dose ? ` ${c.dose}` : ''}`,
    );
  }
  const color = SOURCES[c.source]?.color;
  return el(
    'button',
    {
      class: 'ask-cite' + (c.flag && c.flag !== 'normal' ? ` flag-${c.flag}` : ''),
      title: `Open ${label(c.analyte)} on ${shortDay(c.day)}`,
      onclick: () => onOpenLab(c.analyte, c.day),
    },
    [
      color ? el('span', { class: 'sw', style: `background:${color}` }) : null,
      `${label(c.analyte)} ${formatVal(c.value)} ${c.unit} · ${shortDay(c.day)}`,
    ],
  );
}

function build() {
  const input = el('textarea', {
    class: 'ask-input',
    rows: '2',
    maxlength: String(MAX_CHARS),
    placeholder: 'Ask about your results, e.g. "When was my eGFR last under 60?"',
    'aria-label': 'Ask a question about your lab results',
  });
  const button = el('button', { class: 'btn', type: 'submit' }, 'Ask');
  const output = el('div', { class: 'ask-output', 'aria-live': 'polite' });
  const suggestions = el(
    'div',
    { class: 'ask-suggest' },
    SUGGESTIONS.map((q) =>
      el(
        'button',
        {
          type: 'button',
          class: 'chip',
          onclick: () => {
            input.value = q;
            submit();
          },
        },
        q,
      ),
    ),
  );

  async function submit(e) {
    e?.preventDefault();
    const question = input.value.trim();
    if (!question || button.disabled) return;
    button.disabled = true;
    button.textContent = 'Asking…';
    suggestions.hidden = true;
    clear(output).append(el('div', { class: 'ask-thinking' }, 'Reading your results…'));
    try {
      const { answer, citations } = await api.ask(question);
      clear(output).append(
        el('div', { class: 'ask-q' }, question),
        el('div', { class: 'ask-answer' }, answer),
        citations.length
          ? el('div', { class: 'ask-cites' }, [
              el('div', { class: 'ask-cites-title' }, 'Based on'),
              ...citations.map(citationChip),
            ])
          : null,
      );
    } catch (err) {
      clear(output).append(el('div', { class: 'ask-error' }, errorText(err)));
      suggestions.hidden = false;
    } finally {
      button.disabled = false;
      button.textContent = 'Ask';
    }
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) submit(e);
  });

  return el('form', { class: 'card ask-card', onsubmit: submit }, [
    el('div', { class: 'section-title' }, 'Ask your results'),
    el('div', { class: 'ask-row' }, [input, button]),
    suggestions,
    output,
    el(
      'div',
      { class: 'ask-note' },
      'Answers come only from your own records and show what they used. They are not medical advice; ask your care team what a result means for you.',
    ),
  ]);
}

/**
 * Returns the Ask card, or null when Ask is unavailable. The first call checks
 * the server; `rerender` runs once that check finishes.
 */
export function askCard({ openLab, rerender }) {
  onOpenLab = openLab;
  if (!USE_API || enabled === false) return null;
  if (enabled === null) {
    enabled = false; // until the check answers
    api
      .getAskStatus()
      .then((s) => {
        enabled = Boolean(s?.enabled);
        if (enabled) rerender();
      })
      .catch(() => {});
    return null;
  }
  card ??= build();
  return card;
}
