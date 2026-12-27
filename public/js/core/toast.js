import { on } from './events.js';
import { icon } from './icons.js';
import { escapeHtml, iconUrl } from './utils.js';

const KIND_ICON = {
  success: 'checkCircle',
  error: 'alertTriangle',
  warning: 'alertTriangle',
  info: 'info',
};

const MAX_VISIBLE = 4;
let region = null;
let initialized = false;

function closeToast(el) {
  if (!el.isConnected || el.classList.contains('is-leaving')) return;
  el.classList.add('is-leaving');
  setTimeout(() => el.remove(), 220);
}

/**
 * Muestra una notificación tipo macOS.
 * @param {string} message
 * @param {{title?: string, kind?: 'info'|'success'|'warning'|'error', app?: object, duration?: number|null, action?: {label: string, onClick: Function}}} options
 */
export function showToast(message, options = {}) {
  if (!region) region = document.getElementById('toast-region');
  if (!region) return null;

  const {
    title = '',
    kind = 'info',
    app = null,
    duration = kind === 'error' ? 6500 : 4200,
    action = null,
    icon: customIcon = null,
  } = options;

  while (region.children.length >= MAX_VISIBLE) {
    region.firstElementChild?.remove();
  }

  const el = document.createElement('div');
  el.className = `toast toast--${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');

  const visual = app
    ? `<img class="toast-app-icon" src="${escapeHtml(iconUrl(app))}" alt="" draggable="false">`
    : `<span class="toast-kind-icon">${icon(customIcon || KIND_ICON[kind] || 'info', 19)}</span>`;

  el.innerHTML = `
    <div class="toast-visual">${visual}</div>
    <div class="toast-copy">
      ${title ? `<div class="toast-title">${escapeHtml(title)}</div>` : ''}
      <div class="toast-message">${escapeHtml(message)}</div>
    </div>
    ${action ? `<button type="button" class="toast-action">${escapeHtml(action.label)}</button>` : ''}
    <button type="button" class="toast-close" aria-label="Descartar notificación">${icon('x', 13)}</button>
    ${duration ? `<span class="toast-progress" style="--toast-duration:${Number(duration)}ms"></span>` : ''}
  `;

  region.appendChild(el);

  el.querySelector('.toast-close')?.addEventListener('click', () => closeToast(el));
  el.querySelector('.toast-action')?.addEventListener('click', () => {
    try {
      action.onClick?.();
    } finally {
      closeToast(el);
    }
  });

  if (duration) {
    let remaining = duration;
    let startedAt = Date.now();
    let timer = null;

    const start = () => {
      startedAt = Date.now();
      el.classList.remove('is-paused');
      timer = setTimeout(() => closeToast(el), remaining);
    };
    const pause = () => {
      if (!timer) return;
      clearTimeout(timer);
      remaining = Math.max(600, remaining - (Date.now() - startedAt));
      el.classList.add('is-paused');
    };

    start();
    el.addEventListener('mouseenter', pause);
    el.addEventListener('mouseleave', start);
    el.addEventListener('focusin', pause);
    el.addEventListener('focusout', start);
  }

  return el;
}

export function initToasts() {
  if (initialized) return;
  initialized = true;
  region = document.getElementById('toast-region');
  on('toast:show', (detail) => {
    showToast(detail.message || '', detail);
  });
}
