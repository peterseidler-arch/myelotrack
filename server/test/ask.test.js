import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createMemoryRepository } from '../src/repositories/memory/store.js';
import { createAskLimiter } from '../src/controllers/ask.js';
import { buildAskContext, resolveCitations } from '../src/lib/ask/context.js';
import { createVertexAsker } from '../src/lib/ask/vertex.js';

// Sample data only; the model is never called in tests.
const servers = [];
after(() => servers.forEach((s) => s.close()));

async function start(deps) {
  const app = createApp(createMemoryRepository(), deps);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

const post = (base, body) =>
  fetch(`${base}/api/v1/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

function fakeAsker(reply) {
  const calls = [];
  return {
    calls,
    ask: async (input) => {
      calls.push(input);
      return typeof reply === 'function' ? reply(input) : reply;
    },
  };
}

test('answers from the patient records and resolves only real citations', async () => {
  const asker = fakeAsker(({ contextText }) => {
    const firstLab = contextText.match(/^(L\d+) \|/m)[1];
    return {
      answer: 'Your hemoglobin went up.',
      citations: [firstLab, 'L99999', firstLab, 'M1'],
    };
  });
  const base = await start({ asker });
  const res = await post(base, { question: 'How has my hemoglobin changed?' });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.answer, 'Your hemoglobin went up.');
  // Unknown and duplicate ids are dropped.
  assert.deepEqual(
    data.citations.map((c) => c.id),
    [data.citations[0].id, 'M1'],
  );
  assert.equal(data.citations[0].kind, 'lab');
  assert.ok(data.citations[0].labId && data.citations[0].day && data.citations[0].unit);
  assert.equal(data.citations[1].kind, 'medication');

  const sent = asker.calls[0];
  assert.equal(sent.question, 'How has my hemoglobin changed?');
  assert.match(sent.contextText, /<lab_results>/);
  assert.match(sent.contextText, /<active_medications>/);
});

test('sends no symptom notes, names or database ids to the model', () => {
  const { text } = buildAskContext({
    labs: [
      {
        _id: 'lab_secret_id',
        analyte: 'hemoglobin',
        value: 11.2,
        unit: 'g/dL',
        refLow: 13.5,
        refHigh: 17.5,
        flag: 'low',
        collectedAt: '2025-03-04T15:00:00Z',
        source: 'msk',
        provenance: { externalId: 'mychart:msk:hemoglobin:2025-03-04' },
      },
    ],
    medications: [
      { _id: 'med_secret', name: 'Ruxolitinib', brand: 'Jakafi', dose: '10 mg' },
    ],
  });
  assert.match(
    text,
    /L1 \| 2025-03-04 \| hemoglobin \| 11.2 g\/dL \| ref 13.5-17.5 \| low \| msk/,
  );
  assert.match(text, /M1 \| Ruxolitinib \(Jakafi\) \| 10 mg/);
  assert.doesNotMatch(text, /lab_secret_id|med_secret|mychart:/);
});

test('resolveCitations ignores ids the model made up', () => {
  const { index } = buildAskContext({ labs: [], medications: [] });
  assert.deepEqual(resolveCitations(['L1', 'M3'], index), []);
});

test('rejects empty and overlong questions', async () => {
  const base = await start({ asker: fakeAsker({ answer: 'x', citations: [] }) });
  assert.equal((await post(base, {})).status, 400);
  assert.equal((await post(base, { question: '   ' })).status, 400);
  assert.equal((await post(base, { question: 'a'.repeat(501) })).status, 400);
});

test('reports 503 when Ask is not switched on', async () => {
  const base = await start({ asker: null });
  const res = await post(base, { question: 'Anything?' });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'ask_not_configured');
  const status = await (await fetch(`${base}/api/v1/ask/status`)).json();
  assert.equal(status.data.enabled, false);
});

test('limits questions per user per hour', async () => {
  const base = await start({
    asker: fakeAsker({ answer: 'ok', citations: [] }),
    askLimiter: createAskLimiter({ limit: 2 }),
  });
  assert.equal((await post(base, { question: 'one' })).status, 200);
  assert.equal((await post(base, { question: 'two' })).status, 200);
  const third = await post(base, { question: 'three' });
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers.get('retry-after')) > 0);
});

// --- Vertex asker, with a stand-in client (no network) ---

const fakeClient = (responses) => {
  const sent = [];
  return {
    sent,
    messages: {
      parse: async (params) => {
        sent.push(params);
        const next = responses.shift();
        if (next instanceof Error) throw next;
        return next;
      },
    },
  };
};

const opts = (client) => ({
  projectId: 'p',
  region: 'global',
  model: 'claude-opus-5-6',
  client,
});

test('vertex asker sends adaptive thinking, structured output and the question', async () => {
  const client = fakeClient([
    { stop_reason: 'end_turn', parsed_output: { answer: ' Fine. ', citations: ['L1'] } },
  ]);
  const out = await createVertexAsker(opts(client)).ask({
    question: 'Q?',
    contextText: 'CTX',
  });
  assert.deepEqual(out, { answer: 'Fine.', citations: ['L1'] });
  const p = client.sent[0];
  assert.equal(p.model, 'claude-opus-5-6');
  assert.deepEqual(p.thinking, { type: 'adaptive' });
  assert.equal(p.output_config.effort, 'medium');
  assert.ok(p.output_config.format);
  assert.match(p.messages[0].content, /CTX[\s\S]*<question>\nQ\?\n<\/question>/);
  assert.doesNotMatch(p.system, /CTX/); // records stay out of the cached system prompt
});

test('vertex asker retries once on a schema miss, and handles refusals', async () => {
  const client = fakeClient([
    { stop_reason: 'schema_enforcement_failed', parsed_output: null },
    { stop_reason: 'end_turn', parsed_output: { answer: 'ok', citations: [] } },
  ]);
  assert.equal(
    (await createVertexAsker(opts(client)).ask({ question: 'q', contextText: '' }))
      .answer,
    'ok',
  );
  assert.equal(client.sent.length, 2);

  const refused = fakeClient([{ stop_reason: 'refusal', parsed_output: null }]);
  const r = await createVertexAsker(opts(refused)).ask({
    question: 'q',
    contextText: '',
  });
  assert.deepEqual(r.citations, []);
  assert.match(r.answer, /can't help/);
});

test('vertex asker turns a cut-off answer into a 502', async () => {
  const client = fakeClient([{ stop_reason: 'max_tokens', parsed_output: null }]);
  await assert.rejects(
    createVertexAsker(opts(client)).ask({ question: 'q', contextText: '' }),
    (err) => err.status === 502 && err.code === 'ask_failed',
  );
});
