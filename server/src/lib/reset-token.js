import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Password reset links: `base64url(payload).base64url(hmacSHA256)`, where the
 * payload is the account email and the issue time. The app can't send email,
 * so the server's operator issues these from Cloud Shell
 * (scripts/reset-link.sh); holding SESSION_SECRET is what authorizes one.
 *
 * Nothing is stored. A link is single use because the reset only applies if
 * the login hasn't changed since the link was issued (see
 * repository.resetPassword).
 */
export const RESET_TTL_MS = 30 * 60 * 1000;
// Links are issued on another machine; tolerate a little clock difference.
const MAX_CLOCK_SKEW_MS = 60 * 1000;

function sign(payloadB64, secret) {
  // A key derived for this one purpose, so a session token can never pass as
  // a reset token or the reverse.
  const key = createHmac('sha256', secret)
    .update('myelotrack:password-reset:v1')
    .digest();
  return createHmac('sha256', key).update(payloadB64).digest();
}

/** Issue a reset token for a normalized email. */
export function issueResetToken(email, secret, now = Date.now()) {
  if (!secret) throw new Error('session secret is not configured');
  const payload = Buffer.from(JSON.stringify({ email, iat: now })).toString('base64url');
  return `${payload}.${sign(payload, secret).toString('base64url')}`;
}

/** Verify a token; returns { email, issuedAt } or null if invalid or expired. */
export function verifyResetToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || !secret) return null;
  const [payloadB64, sigB64] = token.split('.');
  if (!payloadB64 || !sigB64) return null;

  const actual = Buffer.from(sigB64, 'base64url');
  const expected = sign(payloadB64, secret);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }

  // Signed by us, so the payload is well formed.
  const { email, iat } = JSON.parse(Buffer.from(payloadB64, 'base64url').toString());
  if (now - iat > RESET_TTL_MS || iat - now > MAX_CLOCK_SKEW_MS) return null;
  return { email, issuedAt: new Date(iat) };
}
