// Print a one-time password reset link. Reads the session secret on stdin so
// it never appears in the process list or shell history.
// Usually run through scripts/reset-link.sh.
//
// Usage: node scripts/reset-link.mjs <email> <https://app-address>
import { readFileSync } from 'node:fs';
import { issueResetToken } from '../server/src/lib/reset-token.js';
import { normalizeEmail } from '../server/src/lib/password.js';

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const email = normalizeEmail(process.argv[2]);
if (!email) fail('give the account email, e.g. you@example.com');
if (!/^https:\/\/[^/]/.test(process.argv[3] || ''))
  fail('the app address must start with https://');
const address = new URL(process.argv[3]);

// Used exactly as stored: Cloud Run hands the server the same bytes.
const secret = readFileSync(0, 'utf8');
if (!secret) fail('could not read the session secret');

// In the fragment, so the token is never sent in a request line or logged.
address.hash = `reset=${issueResetToken(email, secret)}`;
console.log(address.href);
