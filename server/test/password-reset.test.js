// Password reset by one-time link (own process: config is read at import).
process.env.AUTH_REQUIRED = 'true';
process.env.SESSION_SECRET = 'test-session-secret-please-change';
process.env.ALLOW_SIGNUP = 'false';

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { issueResetToken, verifyResetToken } from '../src/lib/reset-token.js';
import { issueSession, verifySession } from '../src/lib/session.js';
import { hashPassword } from '../src/lib/password.js';
import { createAttemptLimiter } from '../src/lib/rate-limit.js';

const SECRET = process.env.SESSION_SECRET;
const EMAIL = 'owner@example.com';
const OLD = 'the forgotten passphrase';
const NEW = 'a brand new passphrase';
const MINUTE = 60 * 1000;

// --- token ---
test('a reset token carries the email and expires after 30 minutes', () => {
  const t0 = 1_800_000_000_000;
  const token = issueResetToken(EMAIL, SECRET, t0);
  assert.deepEqual(verifyResetToken(token, SECRET, t0 + 29 * MINUTE), {
    email: EMAIL,
    issuedAt: new Date(t0),
  });
  assert.equal(verifyResetToken(token, SECRET, t0 + 31 * MINUTE), null);
});

test('tampered, foreign-key, future-dated and malformed tokens are rejected', () => {
  const token = issueResetToken(EMAIL, SECRET);
  const [, sig] = token.split('.');
  const forged = Buffer.from(
    JSON.stringify({ email: 'victim@example.com', iat: Date.now() }),
  ).toString('base64url');
  assert.equal(verifyResetToken(`${forged}.${sig}`, SECRET), null);
  assert.equal(verifyResetToken(token, 'another secret'), null);
  assert.equal(
    verifyResetToken(issueResetToken(EMAIL, SECRET, Date.now() + 10 * MINUTE), SECRET),
    null,
  );
  for (const bad of [undefined, null, '', 'x', 'x.y', {}, 7]) {
    assert.equal(verifyResetToken(bad, SECRET), null);
  }
});

test('reset and session tokens are not interchangeable', () => {
  assert.equal(verifySession(issueResetToken(EMAIL, SECRET), SECRET), null);
  assert.equal(verifyResetToken(issueSession('u_1', SECRET), SECRET), null);
});

// --- HTTP ---
let server;
let base;
let repo;
let userId;
let limiter;

before(async () => {
  const { createApp } = await import('../src/app.js');
  const { createMemoryRepository } = await import('../src/repositories/memory/store.js');
  repo = createMemoryRepository({ seed: false });
  userId = repo.createUser()._id;
  limiter = createAttemptLimiter({ limit: 3 });
  const app = createApp(repo, { loginLimiter: limiter });
  await new Promise((resolve) => (server = app.listen(0, resolve)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());
beforeEach(async () => {
  repo.setPasswordLogin(userId, { email: EMAIL, passwordHash: await hashPassword(OLD) });
  await new Promise((r) => setTimeout(r, 5)); // links are issued after the last change
});

const post = (path, body) =>
  fetch(`${base}/api/v1${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const reset = (token, newPassword = NEW) =>
  post('/auth/password/reset', { token, newPassword });
const login = (password) => post('/auth/password/login', { email: EMAIL, password });

test('a valid link sets the new password and signs in to the same account', async () => {
  const res = await reset(issueResetToken(EMAIL, SECRET));
  assert.equal(res.status, 200);
  const cookie = /mt_session=[^;]+/.exec(res.headers.get('set-cookie'))[0];
  const { data } = await (
    await fetch(`${base}/api/v1/auth/me`, { headers: { cookie } })
  ).json();
  assert.equal(data.authenticated, true);
  assert.equal(data.email, EMAIL);
  assert.equal(repo.countUsers(), 1);

  assert.equal((await login(OLD)).status, 401);
  assert.equal((await login(NEW)).status, 200);
});

test('a link works once, even when two requests race', async () => {
  const token = issueResetToken(EMAIL, SECRET);
  const statuses = (await Promise.all([reset(token), reset(token)])).map((r) => r.status);
  assert.deepEqual(statuses.sort(), [200, 400]);
  const again = await reset(token, 'yet another passphrase');
  assert.equal(again.status, 400);
  assert.equal((await again.json()).error, 'reset_link_invalid');
  assert.equal((await login(NEW)).status, 200);
});

test('a weak password is refused without using up the link', async () => {
  const token = issueResetToken(EMAIL, SECRET);
  const weak = await reset(token, 'short');
  assert.equal(weak.status, 400);
  assert.match((await weak.json()).message, /at least 12/);
  assert.equal((await reset(token)).status, 200);
});

test('an invalid link changes nothing', async () => {
  const res = await reset(issueResetToken(EMAIL, 'wrong secret'));
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal((await login(OLD)).status, 200);
});

test('a link for an email with no login says so and creates nothing', async () => {
  const res = await reset(issueResetToken('nobody@example.com', SECRET));
  assert.equal(res.status, 404);
  assert.match((await res.json()).message, /nobody@example\.com/);
  assert.equal(repo.countUsers(), 1);
});

test('a reset lifts the sign-in lockout on that email', async () => {
  limiter.fail([`email:${EMAIL}`]);
  limiter.fail([`email:${EMAIL}`]);
  limiter.fail([`email:${EMAIL}`]);
  assert.equal((await login(OLD)).status, 429);
  await reset(issueResetToken(EMAIL, SECRET));
  assert.equal((await login(NEW)).status, 200);
});

// --- command line ---
const CLI = fileURLToPath(new URL('../../scripts/reset-link.mjs', import.meta.url));
const cli = (args, input = SECRET) =>
  spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8' });

test('the script prints a link the server accepts, token in the fragment', async () => {
  const out = cli([' Owner@Example.com ', 'https://app.example.com/']);
  assert.equal(out.status, 0, out.stderr);
  const url = new URL(out.stdout.trim());
  assert.equal(url.origin + url.pathname + url.search, 'https://app.example.com/');
  assert.ok(url.hash.startsWith('#reset='));
  assert.equal((await reset(url.hash.slice('#reset='.length))).status, 200);
});

test('the script refuses a bad email, a non-https address or a missing secret', () => {
  assert.notEqual(cli(['nope', 'https://app.example.com']).status, 0);
  assert.notEqual(cli([EMAIL, 'http://app.example.com']).status, 0);
  assert.notEqual(cli([EMAIL, 'https://app.example.com'], '').status, 0);
});
