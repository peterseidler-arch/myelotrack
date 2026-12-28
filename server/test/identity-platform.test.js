// Email + password sign-in through Identity Platform, with a stand-in for
// Google's service (no network). Own process: config is read at import.
process.env.AUTH_REQUIRED = 'true';
process.env.SESSION_SECRET = 'test-session-secret-please-change';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createAttemptLimiter } from '../src/lib/rate-limit.js';
import {
  createIdentityPlatform,
  IdentityError,
  idpMarker,
  idpUid,
  isIdpManaged,
} from '../src/lib/identity-platform.js';

const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'another long passphrase';

/** In-memory stand-in for Identity Platform, same interface as the real one. */
function fakeIdentity() {
  const accounts = new Map(); // email -> { uid, password }
  let next = 1;
  const byUid = (uid) => [...accounts.entries()].find(([, a]) => a.uid === uid);
  const tokenFor = (email) => `tok:${email}`;
  return {
    accounts,
    resetEmails: [],
    verifyEmails: [],
    deleted: [],
    async signUp(email, password) {
      if (accounts.has(email)) throw new IdentityError('EMAIL_EXISTS', 400);
      const uid = `uid${next++}`;
      accounts.set(email, { uid, password });
      return { uid, idToken: tokenFor(email) };
    },
    async signIn(email, password) {
      const a = accounts.get(email);
      return a && a.password === password
        ? { uid: a.uid, idToken: tokenFor(email) }
        : null;
    },
    async sendPasswordReset(email) {
      if (accounts.has(email)) this.resetEmails.push(email);
    },
    async sendVerifyEmail(idToken) {
      this.verifyEmails.push(idToken);
    },
    async lookupUid(email) {
      return accounts.get(email)?.uid ?? null;
    },
    async adminUpdate(uid, { email, password }) {
      const [oldEmail, a] = byUid(uid);
      if (password) a.password = password;
      if (email && email !== oldEmail) {
        accounts.delete(oldEmail);
        accounts.set(email, a);
      }
    },
    async deleteAccount(uid) {
      const hit = byUid(uid);
      if (hit) accounts.delete(hit[0]);
      this.deleted.push(uid);
    },
  };
}

// --- HTTP: one repo shared by an app without Identity Platform (before the
// switch) and one with it (after), to test moving existing logins over. ---
let repo;
let idp;
const servers = [];
let legacyBase;
let base;

async function listen(app) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

before(async () => {
  const { createApp } = await import('../src/app.js');
  const { createMemoryRepository } = await import('../src/repositories/memory/store.js');
  repo = createMemoryRepository();
  idp = fakeIdentity();
  legacyBase = await listen(createApp(repo, { identity: null }));
  base = await listen(
    createApp(repo, { identity: idp, loginLimiter: createAttemptLimiter({ limit: 5 }) }),
  );
});
after(() => servers.forEach((s) => s.close()));

const send = (method, url, body, cookie) =>
  fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
const post = (path, body, cookie, at = base) =>
  send('POST', `${at}/api/v1${path}`, body, cookie);
const sessionCookie = (res) =>
  /mt_session=[^;]+/.exec(res.headers.get('set-cookie'))?.[0];

test('sign-up keeps the password in Identity Platform, not our database', async () => {
  const res = await post('/auth/password/signup', {
    email: 'ann@example.com',
    password: PASSWORD,
  });
  assert.equal(res.status, 201);
  assert.ok(sessionCookie(res));
  const login = await repo.getPasswordLogin('ann@example.com');
  assert.ok(isIdpManaged(login.passwordHash));
  assert.equal(idpUid(login.passwordHash), idp.accounts.get('ann@example.com').uid);
  assert.equal(idp.verifyEmails.length, 1);

  const again = await post('/auth/password/signup', {
    email: 'ann@example.com',
    password: PASSWORD,
  });
  assert.equal(again.status, 409);
});

test('sign-in checks the password with Identity Platform', async () => {
  const ok = await post('/auth/password/login', {
    email: 'ann@example.com',
    password: PASSWORD,
  });
  assert.equal(ok.status, 200);
  assert.ok(sessionCookie(ok));
  const bad = await post('/auth/password/login', {
    email: 'ann@example.com',
    password: 'wrong password here',
  });
  assert.equal(bad.status, 401);
  const nobody = await post('/auth/password/login', {
    email: 'nobody@example.com',
    password: PASSWORD,
  });
  assert.equal(nobody.status, 401);
});

test('an account from before the switch moves over at its next sign-in', async () => {
  const made = await post(
    '/auth/password/signup',
    { email: 'old@example.com', password: PASSWORD },
    null,
    legacyBase,
  );
  assert.equal(made.status, 201);
  assert.match(
    (await repo.getPasswordLogin('old@example.com')).passwordHash,
    /^scrypt\$/,
  );

  const wrong = await post('/auth/password/login', {
    email: 'old@example.com',
    password: 'wrong password here',
  });
  assert.equal(wrong.status, 401);
  assert.equal(idp.accounts.has('old@example.com'), false);

  const res = await post('/auth/password/login', {
    email: 'old@example.com',
    password: PASSWORD,
  });
  assert.equal(res.status, 200);
  assert.ok(isIdpManaged((await repo.getPasswordLogin('old@example.com')).passwordHash));
  assert.equal(idp.accounts.get('old@example.com').password, PASSWORD);
});

test('forgot password emails a reset link, also for accounts from before the switch', async () => {
  await post(
    '/auth/password/signup',
    { email: 'locked@example.com', password: PASSWORD },
    null,
    legacyBase,
  );
  const res = await post('/auth/password/forgot', { email: 'Locked@Example.com' });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).data, { sent: true });
  assert.ok(idp.resetEmails.includes('locked@example.com'));
  // Moved over with a password nobody knows; the old one no longer works.
  const login = await repo.getPasswordLogin('locked@example.com');
  assert.ok(isIdpManaged(login.passwordHash));
  assert.notEqual(idp.accounts.get('locked@example.com').password, PASSWORD);

  // Unknown emails get the same answer and no email.
  const unknown = await post('/auth/password/forgot', { email: 'ghost@example.com' });
  assert.equal(unknown.status, 200);
  assert.equal(idp.resetEmails.includes('ghost@example.com'), false);
});

test('forgot password is unavailable without Identity Platform', async () => {
  const res = await post(
    '/auth/password/forgot',
    { email: 'ann@example.com' },
    null,
    legacyBase,
  );
  assert.equal(res.status, 404);
  const me = await (await fetch(`${legacyBase}/api/v1/auth/me`)).json();
  assert.equal(me.data.resetByEmail, false);
  const me2 = await (await fetch(`${base}/api/v1/auth/me`)).json();
  assert.equal(me2.data.resetByEmail, true);
});

test('changing the password updates Identity Platform', async () => {
  const signin = await post('/auth/password/login', {
    email: 'ann@example.com',
    password: PASSWORD,
  });
  const cookie = sessionCookie(signin);
  const wrong = await send(
    'PUT',
    `${base}/api/v1/auth/password`,
    { currentPassword: 'not my password!!', newPassword: NEW_PASSWORD },
    cookie,
  );
  assert.equal(wrong.status, 401);
  const res = await send(
    'PUT',
    `${base}/api/v1/auth/password`,
    { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    cookie,
  );
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(idp.accounts.get('ann@example.com').password, NEW_PASSWORD);
  const again = await post('/auth/password/login', {
    email: 'ann@example.com',
    password: NEW_PASSWORD,
  });
  assert.equal(again.status, 200);
});

test('deleting the account deletes its Identity Platform record', async () => {
  const res = await post('/auth/password/signup', {
    email: 'gone@example.com',
    password: PASSWORD,
  });
  const cookie = sessionCookie(res);
  const uid = idp.accounts.get('gone@example.com').uid;
  const del = await send('DELETE', `${base}/api/v1/account`, null, cookie);
  assert.equal(del.status, 200);
  assert.ok(idp.deleted.includes(uid));
  assert.equal(idp.accounts.has('gone@example.com'), false);
  assert.equal(await repo.getPasswordLogin('gone@example.com'), null);
});

// --- the REST client itself, against a recording fetch ---

function recordingFetch(replies) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const [status, body] = replies.shift();
    return { ok: status < 400, status, json: async () => body };
  };
  return { calls, fetchImpl };
}

test('REST client: public calls use the API key, admin calls the service account', async () => {
  const { calls, fetchImpl } = recordingFetch([
    [200, { localId: 'u1', idToken: 't1' }],
    [200, {}],
  ]);
  const client = createIdentityPlatform({
    apiKey: 'KEY',
    projectId: 'proj',
    continueUrl: 'https://app.example',
    fetchImpl,
    getAccessToken: async () => 'ACCESS',
  });
  assert.deepEqual(await client.signUp('a@b.co', PASSWORD), { uid: 'u1', idToken: 't1' });
  assert.equal(
    calls[0].url,
    'https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=KEY',
  );
  assert.equal(calls[0].init.headers.authorization, undefined);

  await client.deleteAccount('u1');
  assert.equal(
    calls[1].url,
    'https://identitytoolkit.googleapis.com/v1/projects/proj/accounts:delete',
  );
  assert.equal(calls[1].init.headers.authorization, 'Bearer ACCESS');
  assert.deepEqual(calls[1].body, { localId: 'u1' });
});

test('REST client: wrong credentials are null, other errors carry their code', async () => {
  const { fetchImpl, calls } = recordingFetch([
    [400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } }],
    [
      400,
      { error: { message: 'WEAK_PASSWORD : Password should be at least 6 characters' } },
    ],
    [400, { error: { message: 'EMAIL_NOT_FOUND' } }],
  ]);
  const client = createIdentityPlatform({
    apiKey: 'K',
    projectId: 'p',
    continueUrl: 'https://app.example',
    fetchImpl,
  });
  assert.equal(await client.signIn('a@b.co', 'x'), null);
  await assert.rejects(client.signUp('a@b.co', 'x'), (e) => e.code === 'WEAK_PASSWORD');
  await client.sendPasswordReset('ghost@b.co'); // unknown email: no throw
  assert.equal(calls[2].body.requestType, 'PASSWORD_RESET');
  assert.equal(calls[2].body.continueUrl, 'https://app.example');
});

test('markers round-trip', () => {
  assert.equal(idpUid(idpMarker('abc')), 'abc');
  assert.equal(isIdpManaged('scrypt$1$2$3$4$5'), false);
  assert.equal(idpUid(null), null);
});
