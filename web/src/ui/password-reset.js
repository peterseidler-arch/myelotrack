import { el } from '../lib/dom.js';
import { api } from '../api/client.js';
import { toast } from './toast.js';
import { PASSWORD_MIN, errorText } from './auth-gate.js';

/**
 * Full-screen "choose a new password" form, shown when the app is opened from
 * a reset link. Resolves once the password is set (the server signs the user
 * in) or the user goes back to sign-in.
 *
 * @param {{ token: string, email: string }} link
 * @returns {Promise<void>}
 */
export function showPasswordReset({ token, email }) {
  return new Promise((resolve) => {
    const field = (attrs) => el('input', { class: 'auth-input', required: '', ...attrs });
    // Read-only, but present so password managers save the right username.
    const username = field({
      type: 'email',
      name: 'email',
      value: email,
      autocomplete: 'username',
      'aria-label': 'Email',
      readonly: '',
    });
    const password = field({
      type: 'password',
      name: 'new-password',
      placeholder: 'New password',
      'aria-label': 'New password',
      autocomplete: 'new-password',
    });
    const confirm = field({
      type: 'password',
      name: 'confirm-password',
      placeholder: 'New password again',
      'aria-label': 'New password again',
      autocomplete: 'new-password',
    });
    const err = el('div', { class: 'err', role: 'alert' });
    const submitBtn = el('button', { class: 'btn', type: 'submit' }, 'Set new password');
    const form = el('form', { class: 'auth-form', novalidate: '' }, [
      email ? username : null,
      password,
      confirm,
      el('div', { class: 'auth-hint' }, `At least ${PASSWORD_MIN} characters.`),
      submitBtn,
    ]);
    const backBtn = el(
      'button',
      { class: 'auth-switch', type: 'button' },
      'Back to sign in',
    );
    const overlay = el('div', { class: 'auth-gate' }, [
      el('div', { class: 'panel' }, [
        el('h1', {}, 'Set a new password'),
        el('p', {}, 'Your health record stays as it is.'),
        form,
        err,
        backBtn,
      ]),
    ]);
    document.body.append(overlay);

    const close = () => {
      overlay.remove();
      resolve();
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (password.value.length < PASSWORD_MIN) {
        err.textContent = `Use at least ${PASSWORD_MIN} characters for your password.`;
        password.focus();
        return;
      }
      if (password.value !== confirm.value) {
        err.textContent = 'The two passwords don’t match.';
        confirm.focus();
        return;
      }
      submitBtn.disabled = backBtn.disabled = true;
      try {
        await api.passwordReset(token, password.value);
        close();
        toast('Password changed');
      } catch (e2) {
        err.textContent = errorText(e2, 'That didn’t work. Please try again.');
        submitBtn.disabled = backBtn.disabled = false;
      }
    });
    backBtn.addEventListener('click', close);
    password.focus();
  });
}
