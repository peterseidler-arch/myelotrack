import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readResetLink } from '../src/lib/reset-link.js';

const token = (payload) =>
  `${Buffer.from(JSON.stringify(payload)).toString('base64url')}.c2ln`;

test('reads the token and its email from the address fragment', () => {
  const t = token({ email: 'pat@example.com', iat: 1 });
  assert.deepEqual(readResetLink(`#reset=${t}`), { token: t, email: 'pat@example.com' });
});

test('a damaged token still opens the reset screen, without an email', () => {
  assert.deepEqual(readResetLink('#reset=garbage'), { token: 'garbage', email: '' });
});

test('any other fragment is not a reset link', () => {
  assert.equal(readResetLink(''), null);
  assert.equal(readResetLink('#labs'), null);
  assert.equal(readResetLink('#reset='), null);
});
