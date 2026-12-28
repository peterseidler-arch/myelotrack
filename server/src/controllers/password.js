import { randomBytes } from 'node:crypto';
import { asyncHandler, badRequest, httpError } from '../lib/async-handler.js';
import { config } from '../config/index.js';
import { issueSession, verifySession } from '../lib/session.js';
import {
  hashPassword,
  verifyPassword,
  dummyVerify,
  normalizeEmail,
  passwordProblem,
} from '../lib/password.js';
import { verifyResetToken } from '../lib/reset-token.js';
import { setSessionCookie, readSessionToken } from '../middleware/auth.js';
import {
  IdentityError,
  idpMarker,
  idpUid,
  isIdpManaged,
} from '../lib/identity-platform.js';

/**
 * Email + password sign-in, alongside passkeys. Passwords are hashed with
 * scrypt; failed sign-ins are rate-limited per IP and per email; error
 * messages never reveal whether an email has an account.
 */

const repo = (req) => req.app.locals.repo;
const limiter = (req) => req.app.locals.loginLimiter;

// Google Cloud Identity Platform, when configured (see lib/identity-platform.js).
// Null keeps passwords as scrypt hashes in our own database.
const identity = (req) => req.app.locals.identity;

const SIGNIN_FAILED = 'Email or password is incorrect';

/** Turn an Identity Platform failure into an HTTP error for the client. */
function identityHttpError(err) {
  if (!(err instanceof IdentityError)) return err;
  if (err.code === 'EMAIL_EXISTS') {
    return httpError(409, 'email_taken', 'an account with that email already exists');
  }
  if (err.code === 'WEAK_PASSWORD') return badRequest('choose a stronger password');
  if (err.code === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
    return httpError(429, 'too_many_attempts', 'Too many attempts. Try again later.');
  }
  console.error('[identity] request failed:', err.code);
  return httpError(502, 'identity_unavailable', 'Sign-in is unavailable right now.');
}

/**
 * Store a new password for `email` and return the value to keep in the login
 * row: an scrypt hash, or with Identity Platform the `idp:<uid>` marker.
 * `existingHash` is the login's current value, if any. `adopt` lets an
 * Identity Platform account that already has this email (left over from an
 * interrupted sign-up) be taken over; new sign-ups never adopt.
 */
async function storePassword(
  req,
  email,
  password,
  { existingHash = null, adopt = true } = {},
) {
  const idp = identity(req);
  if (!idp) return hashPassword(password);
  try {
    const uid = idpUid(existingHash);
    if (uid) {
      await idp.adminUpdate(uid, { email, password });
      return existingHash;
    }
    try {
      const created = await idp.signUp(email, password);
      idp.sendVerifyEmail(created.idToken).catch(() => {});
      return idpMarker(created.uid);
    } catch (err) {
      if (!(adopt && err instanceof IdentityError && err.code === 'EMAIL_EXISTS'))
        throw err;
      const found = await idp.lookupUid(email);
      if (!found) throw err;
      await idp.adminUpdate(found, { password });
      return idpMarker(found);
    }
  } catch (err) {
    throw identityHttpError(err);
  }
}

/**
 * Check an email + password against a login (which may be null). With
 * Identity Platform, a login still holding an scrypt hash from before the
 * switch is checked locally and, when it matches, moved over on the spot.
 */
async function checkPassword(req, login, email, password) {
  const idp = identity(req);
  if (!idp || (login && !isIdpManaged(login.passwordHash))) {
    const ok = login
      ? await verifyPassword(password, login.passwordHash)
      : await dummyVerify(password);
    if (ok && idp) {
      const passwordHash = await storePassword(req, email, password);
      await repo(req).setPasswordLogin(login.userId, { email, passwordHash });
    }
    return ok;
  }
  let match;
  try {
    match = await idp.signIn(email, password);
  } catch (err) {
    throw identityHttpError(err);
  }
  if (!match || !login) return false;
  if (idpUid(login.passwordHash) !== match.uid) {
    await repo(req).setPasswordLogin(login.userId, {
      email,
      passwordHash: idpMarker(match.uid),
    });
  }
  return true;
}

const resetLinkInvalid = () =>
  httpError(
    400,
    'reset_link_invalid',
    'this reset link has expired or was already used; get a new one',
  );

function readCredentials(body) {
  const email = normalizeEmail(body?.email);
  if (!email) throw badRequest('enter a valid email address');
  return { email, password: body?.password };
}

/**
 * POST /api/v1/auth/password/signup — create a new account with an email and
 * password, and sign in. Signed-out only; closed when ALLOW_SIGNUP=false.
 */
export const signup = asyncHandler(async (req, res) => {
  if (verifySession(readSessionToken(req), config.auth.sessionSecret)) {
    throw httpError(409, 'signed_in', 'already signed in; set a password in Settings');
  }
  if (!config.auth.allowSignup) {
    throw httpError(403, 'signup_closed', 'new accounts are not being accepted');
  }
  const { email, password } = readCredentials(req.body);
  const problem = passwordProblem(password);
  if (problem) throw badRequest(problem);

  if (await repo(req).getPasswordLogin(email)) {
    throw httpError(409, 'email_taken', 'an account with that email already exists');
  }
  const passwordHash = await storePassword(req, email, password, { adopt: false });
  const user = await repo(req).createUser();
  try {
    await repo(req).setPasswordLogin(user._id, { email, passwordHash });
  } catch (err) {
    // Lost a race for the same email: drop the empty account we just made.
    await repo(req).deleteUser(user._id);
    const uid = idpUid(passwordHash);
    if (uid)
      await identity(req)
        .deleteAccount(uid)
        .catch(() => {});
    if (err.code === 'EMAIL_TAKEN') throw httpError(409, 'email_taken', err.message);
    throw err;
  }

  setSessionCookie(res, issueSession(user._id, config.auth.sessionSecret));
  res.status(201).json({ data: { verified: true } });
});

/** POST /api/v1/auth/password/login — sign in with email and password. */
export const login = asyncHandler(async (req, res) => {
  const { email, password } = readCredentials(req.body);
  if (typeof password !== 'string' || !password) throw badRequest('password is required');

  const keys = [`ip:${req.ip}`, `email:${email}`];
  const wait = limiter(req).retryAfter(keys);
  if (wait) {
    res.setHeader('Retry-After', String(wait));
    throw httpError(429, 'too_many_attempts', 'Too many attempts. Try again later.');
  }

  const login = await repo(req).getPasswordLogin(email);
  const ok = await checkPassword(req, login, email, password);
  if (!ok) {
    limiter(req).fail(keys);
    throw httpError(401, 'invalid_credentials', SIGNIN_FAILED);
  }

  limiter(req).clear(`email:${email}`);
  setSessionCookie(res, issueSession(login.userId, config.auth.sessionSecret));
  res.json({ data: { verified: true } });
});

/**
 * POST /api/v1/auth/password/reset — set a new password with a one-time link
 * from the server's operator (scripts/reset-link.sh), and sign in.
 */
export const reset = asyncHandler(async (req, res) => {
  const link = verifyResetToken(req.body?.token, config.auth.sessionSecret);
  if (!link) throw resetLinkInvalid();
  const { email, issuedAt } = link;
  const problem = passwordProblem(req.body?.newPassword);
  if (problem) throw badRequest(problem);

  // Only a holder of a genuine link gets this far, so naming the email is safe.
  const login = await repo(req).getPasswordLogin(email);
  if (!login) {
    throw httpError(404, 'no_account', `no account signs in with ${email}`);
  }
  const passwordHash = await storePassword(req, email, req.body.newPassword, {
    existingHash: login.passwordHash,
  });
  const userId = await repo(req).resetPassword(email, { passwordHash, issuedAt });
  if (!userId) throw resetLinkInvalid();

  limiter(req).clear(`email:${email}`);
  setSessionCookie(res, issueSession(userId, config.auth.sessionSecret));
  res.json({ data: { verified: true } });
});

/**
 * PUT /api/v1/auth/password — add a password to the signed-in account, or
 * change its email or password. Changing an existing password requires the
 * current one. Mounted behind requireAuth.
 */
export const setPassword = asyncHandler(async (req, res) => {
  const userId = req.authUserId;
  const existing = await repo(req).getPasswordLoginForUser(userId);

  const email = normalizeEmail(req.body?.email ?? existing?.email);
  if (!email) throw badRequest('enter a valid email address');
  const { newPassword, currentPassword } = req.body || {};
  const problem = passwordProblem(newPassword);
  if (problem) throw badRequest(problem);

  if (existing) {
    const keys = [`user:${userId}`];
    const wait = limiter(req).retryAfter(keys);
    if (wait) {
      res.setHeader('Retry-After', String(wait));
      throw httpError(429, 'too_many_attempts', 'Too many attempts. Try again later.');
    }
    const ok =
      typeof currentPassword === 'string' &&
      Boolean(currentPassword) &&
      (await checkPassword(req, existing, existing.email, currentPassword));
    if (!ok) {
      limiter(req).fail(keys);
      throw httpError(401, 'invalid_credentials', 'Current password is incorrect');
    }
  }

  try {
    // checkPassword may have just moved the login to Identity Platform.
    const current = existing && (await repo(req).getPasswordLoginForUser(userId));
    await repo(req).setPasswordLogin(userId, {
      email,
      passwordHash: await storePassword(req, email, newPassword, {
        existingHash: current?.passwordHash ?? null,
      }),
    });
  } catch (err) {
    if (err.code === 'EMAIL_TAKEN') throw httpError(409, 'email_taken', err.message);
    throw err;
  }
  res.json({ data: { email } });
});

/**
 * POST /api/v1/auth/password/forgot { email } — email a password-reset link
 * (Identity Platform only). Always answers the same way, so it never reveals
 * whether an email has an account. A login from before the switch to
 * Identity Platform is moved over first, so its owner can get the email.
 */
export const forgot = asyncHandler(async (req, res) => {
  const idp = identity(req);
  if (!idp) {
    throw httpError(
      404,
      'reset_email_unavailable',
      'password reset emails are not set up',
    );
  }
  const email = normalizeEmail(req.body?.email);
  if (!email) throw badRequest('enter a valid email address');

  // Count every request: this sends email, so cap it like failed sign-ins.
  const keys = [`forgot-ip:${req.ip}`, `forgot:${email}`];
  const wait = limiter(req).retryAfter(keys);
  if (wait) {
    res.setHeader('Retry-After', String(wait));
    throw httpError(429, 'too_many_attempts', 'Too many attempts. Try again later.');
  }
  limiter(req).fail(keys);

  const login = await repo(req).getPasswordLogin(email);
  try {
    if (login && !isIdpManaged(login.passwordHash)) {
      // Unknown to Identity Platform yet: give it an account with a random
      // password (nobody knows it), which the reset email then replaces.
      const passwordHash = await storePassword(
        req,
        email,
        randomBytes(24).toString('base64url'),
      );
      await repo(req).setPasswordLogin(login.userId, { email, passwordHash });
    }
    if (login) await idp.sendPasswordReset(email);
  } catch (err) {
    throw identityHttpError(err);
  }
  res.json({ data: { sent: true } });
});
