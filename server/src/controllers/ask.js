import { asyncHandler, badRequest, httpError } from '../lib/async-handler.js';
import { buildAskContext, resolveCitations } from '../lib/ask/context.js';

export const MAX_QUESTION_CHARS = 500;
const HOUR_MS = 60 * 60 * 1000;

/** GET /api/v1/ask/status — whether Ask is switched on for this deployment. */
export const status = (req, res) => {
  res.json({ data: { enabled: Boolean(req.app.locals.asker) } });
};

/**
 * POST /api/v1/ask { question } — answer a question from the signed-in
 * patient's own labs and medications, with the records it relied on.
 *
 * The question and answer are not stored or logged; the audit middleware
 * records only that the route was called.
 */
export const ask = asyncHandler(async (req, res) => {
  const asker = req.app.locals.asker;
  if (!asker) throw httpError(503, 'ask_not_configured', 'Ask is not switched on yet.');

  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question) throw badRequest('question is required');
  if (question.length > MAX_QUESTION_CHARS) {
    throw badRequest(`question must be ${MAX_QUESTION_CHARS} characters or fewer`);
  }

  const wait = req.app.locals.askLimiter.take(req.authUserId || 'anon');
  if (wait > 0) {
    res.set('Retry-After', String(wait));
    throw httpError(429, 'ask_limit', 'You have asked a lot this hour. Try again later.');
  }

  const [labs, medications] = await Promise.all([
    req.repo.listLabs({}),
    req.repo.listMedications(),
  ]);
  const { text, index } = buildAskContext({ labs, medications });
  const { answer, citations } = await asker.ask({ question, contextText: text });

  res.json({ data: { answer, citations: resolveCitations(citations, index) } });
});

/** Per-user hourly question budget, in-process (see lib/rate-limit.js note). */
export function createAskLimiter({ limit = 30, windowMs = HOUR_MS } = {}) {
  const hits = new Map();
  return {
    /** Records a question; returns seconds to wait (0 when allowed). */
    take(key, now = Date.now()) {
      const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (list.length >= limit) {
        hits.set(key, list);
        return Math.ceil((list[0] + windowMs - now) / 1000);
      }
      list.push(now);
      hits.set(key, list);
      return 0;
    },
  };
}
