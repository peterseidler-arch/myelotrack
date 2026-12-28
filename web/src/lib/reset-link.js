/**
 * Password reset links look like `https://<app>/#reset=<token>`. The token's
 * payload is readable (the server checks its signature), so the email can be
 * shown on the form and saved with the new password by password managers.
 */
export function readResetLink(hash) {
  const token = /^#reset=(.+)$/.exec(hash)?.[1];
  if (!token) return null;
  let email = '';
  try {
    const b64 = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    email = String(JSON.parse(atob(b64)).email || '');
  } catch {
    // Damaged link: the server will refuse it with a clear message.
  }
  return { token, email };
}

/** Read a reset link from the address bar and remove it from the address and history. */
export function takeResetLink() {
  const link = readResetLink(window.location.hash);
  if (link) {
    const { pathname, search } = window.location;
    window.history.replaceState({}, '', pathname + search);
  }
  return link;
}
