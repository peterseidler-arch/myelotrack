import { GoogleAuth } from 'google-auth-library';

/**
 * Google Cloud Identity Platform for email + password sign-in.
 *
 * Identity Platform holds the passwords and sends password-reset and
 * email-verification emails; it is a Google Cloud service covered by the
 * Google Cloud BAA. MyeloTrack keeps its own session cookie and its own
 * email → account link (the password_logins row), whose stored hash becomes
 * the marker `idp:<Identity Platform uid>`.
 *
 * Public calls use the project's Identity Platform API key. Admin calls
 * (delete an account, set a password without the old one) use the Cloud Run
 * service account through Application Default Credentials.
 *
 * Nothing here logs emails, passwords or tokens.
 */

const BASE = 'https://identitytoolkit.googleapis.com/v1';
const IDP_PREFIX = 'idp:';

/** Stored-hash marker for a login whose password lives in Identity Platform. */
export const idpMarker = (uid) => `${IDP_PREFIX}${uid}`;
export const isIdpManaged = (hash) =>
  typeof hash === 'string' && hash.startsWith(IDP_PREFIX);
export const idpUid = (hash) =>
  isIdpManaged(hash) ? hash.slice(IDP_PREFIX.length) : null;

/** An Identity Platform error, with its code (e.g. EMAIL_EXISTS). */
export class IdentityError extends Error {
  constructor(code, status) {
    super(`identity platform: ${code}`);
    this.code = code;
    this.status = status;
  }
}

// Codes that mean "wrong email or password", whichever the project's email
// enumeration protection setting returns.
const BAD_CREDENTIALS = new Set([
  'INVALID_LOGIN_CREDENTIALS',
  'EMAIL_NOT_FOUND',
  'INVALID_PASSWORD',
  'INVALID_EMAIL',
]);

/**
 * @param {{ apiKey: string, projectId: string, continueUrl?: string,
 *   fetchImpl?: typeof fetch, getAccessToken?: () => Promise<string> }} opts
 */
export function createIdentityPlatform({
  apiKey,
  projectId,
  continueUrl = '',
  fetchImpl = fetch,
  getAccessToken,
}) {
  let auth;
  const accessToken =
    getAccessToken ??
    (async () => {
      auth ??= new GoogleAuth({
        scopes: 'https://www.googleapis.com/auth/cloud-platform',
      });
      return auth.getAccessToken();
    });

  async function call(path, body, { admin = false } = {}) {
    const url = admin
      ? `${BASE}/projects/${encodeURIComponent(projectId)}/${path}`
      : `${BASE}/${path}?key=${encodeURIComponent(apiKey)}`;
    const headers = { 'content-type': 'application/json' };
    if (admin) headers.authorization = `Bearer ${await accessToken()}`;
    let res;
    try {
      res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch {
      throw new IdentityError('NETWORK_ERROR', 502);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // e.g. "WEAK_PASSWORD : Password should be at least 6 characters"
      const code = String(data?.error?.message || 'UNKNOWN').split(/[\s:]/)[0];
      throw new IdentityError(code, res.status);
    }
    return data;
  }

  return {
    kind: 'identity-platform',

    /** Create an account. Throws IdentityError EMAIL_EXISTS / WEAK_PASSWORD. */
    async signUp(email, password) {
      const r = await call('accounts:signUp', {
        email,
        password,
        returnSecureToken: true,
      });
      return { uid: r.localId, idToken: r.idToken };
    },

    /** Check an email + password. Null when they don't match an account. */
    async signIn(email, password) {
      try {
        const r = await call('accounts:signInWithPassword', {
          email,
          password,
          returnSecureToken: true,
        });
        return { uid: r.localId, idToken: r.idToken };
      } catch (err) {
        if (err instanceof IdentityError && BAD_CREDENTIALS.has(err.code)) return null;
        throw err;
      }
    },

    /** Change the email and/or password of the account behind an ID token. */
    async update(idToken, { email, password }) {
      const body = { idToken, returnSecureToken: false };
      if (email) body.email = email;
      if (password) body.password = password;
      await call('accounts:update', body);
    },

    /** Email a password-reset link. Quietly does nothing for unknown emails. */
    async sendPasswordReset(email) {
      const body = { requestType: 'PASSWORD_RESET', email };
      if (continueUrl) body.continueUrl = continueUrl;
      try {
        await call('accounts:sendOobCode', body);
      } catch (err) {
        if (err instanceof IdentityError && BAD_CREDENTIALS.has(err.code)) return;
        throw err;
      }
    },

    /** Email a verify-your-address link to the account behind an ID token. */
    async sendVerifyEmail(idToken) {
      const body = { requestType: 'VERIFY_EMAIL', idToken };
      if (continueUrl) body.continueUrl = continueUrl;
      await call('accounts:sendOobCode', body);
    },

    /** Admin: find an account's uid by email (null if none). */
    async lookupUid(email) {
      const r = await call('accounts:lookup', { email: [email] }, { admin: true });
      return r.users?.[0]?.localId ?? null;
    },

    /** Admin: set an account's email and/or password without the old password. */
    async adminUpdate(uid, { email, password }) {
      const body = { localId: uid };
      if (email) body.email = email;
      if (password) body.password = password;
      await call('accounts:update', body, { admin: true });
    },

    /** Admin: delete an account (account deletion). */
    async deleteAccount(uid) {
      await call('accounts:delete', { localId: uid }, { admin: true });
    },
  };
}
