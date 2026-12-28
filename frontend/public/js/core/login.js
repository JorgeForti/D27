/**
 * Pantalla de acceso de Dinamic OS.
 *
 * Se muestra antes de cargar el escritorio cuando no hay sesión iniciada y
 * cuando el servidor invalida la sesión (caducidad, cierre remoto o cuenta
 * desactivada). Gestiona el formulario, el aviso de clave visible y los
 * estados de carga/error; la autenticación real la hace `main.js`.
 */
import { icon } from './icons.js';
import { APP_VERSION } from './constants.js';

let els = null;
let busy = false;
let submitHandler = null;
let lastUsername = '';

function cacheElements() {
  const screen = document.getElementById('login-screen');
  if (!screen) return null;
  return {
    screen,
    card: screen.querySelector('.login-card'),
    form: screen.querySelector('[data-login-form]'),
    username: screen.querySelector('#login-username'),
    password: screen.querySelector('#login-password'),
    reveal: screen.querySelector('[data-login-reveal]'),
    error: screen.querySelector('[data-login-error]'),
    notice: screen.querySelector('[data-login-notice]'),
    submit: screen.querySelector('[data-login-submit]'),
    submitLabel: screen.querySelector('[data-login-submit-label]'),
    version: screen.querySelector('[data-login-version]'),
    userIcon: screen.querySelector('[data-login-user-icon]'),
    lockIcon: screen.querySelector('[data-login-lock-icon]'),
  };
}

function setReveal(show) {
  if (!els) return;
  els.password.type = show ? 'text' : 'password';
  els.reveal.innerHTML = icon(show ? 'eyeOff' : 'eye', 17);
  els.reveal.setAttribute('aria-pressed', String(show));
  els.reveal.setAttribute('aria-label', show ? 'Ocultar clave' : 'Mostrar clave');
  els.reveal.title = show ? 'Ocultar clave' : 'Mostrar clave';
}

function clearError() {
  if (!els?.error) return;
  els.error.hidden = true;
  els.error.textContent = '';
  els.username.removeAttribute('aria-invalid');
  els.password.removeAttribute('aria-invalid');
}

function clearNotice() {
  if (!els?.notice) return;
  els.notice.hidden = true;
  els.notice.textContent = '';
  els.notice.dataset.tone = '';
}

function showError(message, field = null) {
  if (!els?.error) return;
  els.error.textContent = message;
  els.error.hidden = false;
  if (field === 'username') {
    els.username.setAttribute('aria-invalid', 'true');
    els.username.focus({ preventScroll: true });
    els.username.select?.();
  } else if (field === 'password') {
    els.password.setAttribute('aria-invalid', 'true');
    els.password.focus({ preventScroll: true });
    els.password.select?.();
  }
}

function setBusy(next) {
  busy = Boolean(next);
  if (!els) return;
  els.form.classList.toggle('is-busy', busy);
  els.form.setAttribute('aria-busy', String(busy));
  els.username.disabled = busy;
  els.password.disabled = busy;
  els.reveal.disabled = busy;
  els.submit.disabled = busy;
  els.submit.classList.toggle('is-busy', busy);
  els.submitLabel.textContent = busy ? 'Comprobando…' : 'Iniciar sesión';
}

function friendlyError(error) {
  if (error?.name === 'ApiError') {
    if (error.isNetworkError) {
      return 'No se pudo conectar con el servidor de Dinamic OS. Comprueba tu conexión e inténtalo de nuevo.';
    }
    return error.message || 'No se pudo iniciar sesión.';
  }
  return error?.message || 'No se pudo iniciar sesión. Inténtalo de nuevo.';
}

async function handleSubmit(event) {
  event.preventDefault();
  if (busy || !els || !submitHandler) return;

  const username = els.username.value.trim();
  const password = els.password.value;

  if (!username) {
    clearError();
    showError('Escribe tu nombre de usuario.', 'username');
    return;
  }
  if (!password) {
    clearError();
    showError('Escribe tu clave de acceso.', 'password');
    return;
  }

  lastUsername = username;
  clearError();
  clearNotice();
  setBusy(true);
  try {
    await submitHandler({ username, password });
    lastUsername = '';
  } catch (error) {
    setBusy(false);
    const message = friendlyError(error);
    const isAuthError = error?.name === 'ApiError' && (error.status === 401 || error.status === 403);
    showError(message, isAuthError ? 'password' : null);
  } finally {
    if (busy) setBusy(false);
  }
}

function onInput() {
  if (els?.error && !els.error.hidden) clearError();
}

/** Inicializa la pantalla de acceso. `onLogin({ username, password })` debe resolver o lanzar. */
export function initLogin({ onLogin } = {}) {
  if (els) return;
  els = cacheElements();
  if (!els) {
    console.warn('[login] No se encontró la pantalla de acceso en el documento.');
    return;
  }
  submitHandler = onLogin;

  els.userIcon.innerHTML = icon('user', 16);
  els.lockIcon.innerHTML = icon('lock', 16);
  setReveal(false);
  if (els.version) els.version.textContent = APP_VERSION;

  els.form.addEventListener('submit', handleSubmit);
  els.username.addEventListener('input', onInput);
  els.password.addEventListener('input', onInput);
  els.reveal.addEventListener('click', () => {
    if (busy) return;
    setReveal(els.password.type === 'password');
    els.password.focus({ preventScroll: true });
  });

  // Mantiene el foco dentro de la tarjeta: es la única superficie interactiva.
  els.screen.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusables = [...els.card.querySelectorAll('input:not([disabled]), button:not([disabled])')].filter(
      (el) => !el.hidden && el.offsetParent !== null,
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !els.card.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !els.card.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  });
}

/**
 * Muestra la pantalla de acceso.
 * @param {{notice?: string, tone?: 'info'|'success'|'warning'|'error', username?: string}} options
 */
export function showLogin({ notice = '', tone = 'info', username = lastUsername } = {}) {
  if (!els) return;
  setBusy(false);
  clearError();
  setReveal(false);
  els.password.value = '';
  if (typeof username === 'string' && username) els.username.value = username;
  if (notice && els.notice) {
    els.notice.textContent = notice;
    els.notice.dataset.tone = tone;
    els.notice.hidden = false;
  } else {
    clearNotice();
  }
  els.screen.hidden = false;
  els.screen.dataset.state = 'ready';
  document.body.classList.add('is-login');
  requestAnimationFrame(() => {
    els?.screen.classList.add('is-visible');
    const target = els.username.value ? els.password : els.username;
    target.focus({ preventScroll: true });
    if (target === els.password) els.password.select?.();
  });
}

export function hideLogin() {
  if (!els) return;
  els.screen.classList.remove('is-visible');
  els.screen.hidden = true;
  els.password.value = '';
  clearError();
  clearNotice();
  setBusy(false);
  document.body.classList.remove('is-login');
}

export function isLoginVisible() {
  return Boolean(els && !els.screen.hidden);
}
