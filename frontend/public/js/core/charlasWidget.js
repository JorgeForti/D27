/**
 * Widget de escritorio «Charlas de hoy».
 *
 * Muestra en el lado derecho del escritorio los mensajes del día del usuario
 * (enviados y recibidos), del más reciente al más antiguo. Se alimenta del
 * monitor global de Charlas (`core/charlas.js`) para no duplicar sondeos y
 * abre la conversación correspondiente al pulsar un mensaje.
 */
import { emit, on } from './events.js';
import { wm } from './windowManager.js';
import { icon } from './icons.js';
import { escapeHtml } from './utils.js';
import { getCharlasToday, refreshCharlasToday } from './charlas.js';

let initialized = false;
let root = null;
let refs = {};
let signature = '';

function todayLabel() {
  const text = new Date().toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function avatarStyle(id) {
  const hue = (Number(id || 0) * 53) % 360;
  return `--avatar-hue:${hue}`;
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function widgetTemplate() {
  return `
    <div class="tw-card cw-card">
      <header class="tw-head">
        <div class="tw-head-copy">
          <span class="tw-icon tw-icon--charlas" aria-hidden="true">${icon('messageCircle', 17)}</span>
          <div class="tw-title-group">
            <h2>Charlas de hoy</h2>
            <p class="tw-date" data-cw-date></p>
          </div>
        </div>
        <span class="tw-count" data-cw-count hidden></span>
      </header>
      <div class="tw-body" data-cw-body aria-live="polite"></div>
      <footer class="tw-foot">
        <button type="button" class="tw-btn tw-btn--ghost" data-cw-refresh aria-label="Actualizar mensajes de hoy" title="Actualizar mensajes">
          ${icon('refresh', 13)}<span>Actualizar</span>
        </button>
        <button type="button" class="tw-btn tw-btn--open" data-cw-open aria-label="Abrir Charlas" title="Abrir la aplicación Charlas">
          ${icon('chevronRight', 13)}<span>Abrir</span>
        </button>
      </footer>
    </div>`;
}

function messageRowHtml(message) {
  const partnerName =
    message.counterpartName ||
    (message.mine ? message.recipientName : message.senderName) ||
    'Usuario';
  const senderLine = message.mine ? `Tú → ${partnerName}` : message.senderName || partnerName;
  const time = formatTime(message.createdAt);
  const userId = Number(message.counterpartId || 0);
  return `
    <li class="cw-item${message.mine ? ' is-mine' : ''}" data-cw-item-id="${message.id}">
      <button
        type="button"
        class="cw-item-btn"
        data-cw-message="${message.id}"
        data-cw-user="${userId > 0 ? userId : ''}"
        aria-label="Abrir conversación con ${escapeHtml(partnerName)}"
        title="Abrir en Charlas"
      >
        <span class="cw-avatar" style="${avatarStyle(userId)}" aria-hidden="true">${escapeHtml(initials(partnerName))}</span>
        <span class="cw-copy">
          <span class="cw-meta">
            <span class="cw-sender">${escapeHtml(senderLine)}</span>
            <span class="cw-time">${escapeHtml(time)}</span>
          </span>
          ${
            message.body
              ? `<span class="cw-body">${escapeHtml(message.body)}</span>`
              : ''
          }
          ${
            message.hasImage
              ? `<span class="cw-media">${icon('image', 11)}<span>Imagen</span></span>`
              : ''
          }
        </span>
      </button>
    </li>`;
}

function renderWidget() {
  if (!root || !refs.body) return;
  const state = getCharlasToday();
  const items = Array.isArray(state.items) ? state.items : [];
  const dateLabel = todayLabel();
  const showError = state.loaded && Boolean(state.error) && items.length === 0;
  // Igual que Tareas: el widget se cierra mientras no haya mensajes del día
  // (o un error que reintentar), y aparece en cuanto llega o se envía uno.
  const visible = items.length > 0 || showError;
  const nextSignature = JSON.stringify({
    dateLabel,
    visible,
    showError,
    total: state.total,
    items: items.map((item) => [
      item.id,
      item.senderName,
      item.recipientName,
      item.counterpartName,
      item.mine,
      item.body,
      item.hasImage,
      item.createdAt,
    ]),
  });
  if (nextSignature === signature) return;
  signature = nextSignature;

  root.hidden = !visible;
  if (!visible) {
    refs.body.innerHTML = '';
    if (refs.count) refs.count.hidden = true;
    return;
  }

  if (refs.date) refs.date.textContent = dateLabel;
  if (refs.count) {
    refs.count.hidden = items.length === 0;
    refs.count.textContent = state.total > 99 ? '99+' : String(state.total || items.length);
    refs.count.title =
      state.total === 1 ? '1 mensaje hoy' : `${state.total || items.length} mensajes hoy`;
  }

  if (showError) {
    refs.body.innerHTML = `
      <div class="tw-state tw-state--error" role="alert">
        <span class="tw-state-icon">${icon('alertTriangle', 18)}</span>
        <strong>No se pudieron cargar los mensajes</strong>
        <span>${escapeHtml(state.error)}</span>
        <button type="button" class="btn btn--secondary btn--sm" data-cw-retry>Reintentar</button>
      </div>`;
    return;
  }

  refs.body.innerHTML = `<ul class="cw-list">${items.map(messageRowHtml).join('')}</ul>`;
}

function openConversation(userId) {
  if (userId > 0) {
    emit('charlas:open', { userId });
    return;
  }
  wm.openApp('charlas');
}

async function handleRefresh(button) {
  if (button instanceof HTMLButtonElement) {
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add('is-busy');
  }
  try {
    await refreshCharlasToday();
  } finally {
    if (button instanceof HTMLButtonElement) {
      button.disabled = false;
      button.classList.remove('is-busy');
    }
  }
}

function handleClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const messageBtn = target.closest('[data-cw-message]');
  if (messageBtn) {
    openConversation(Number(messageBtn.dataset.cwUser || 0));
    return;
  }
  const refreshBtn = target.closest('[data-cw-refresh]');
  if (refreshBtn) {
    handleRefresh(refreshBtn);
    return;
  }
  if (target.closest('[data-cw-retry]')) {
    refreshCharlasToday();
    return;
  }
  if (target.closest('[data-cw-open]')) {
    wm.openApp('charlas');
  }
}

export function initCharlasWidget() {
  if (initialized) return;
  initialized = true;
  root = document.getElementById('charlas-widget');
  if (!root) return;

  root.innerHTML = widgetTemplate();
  refs = {
    date: root.querySelector('[data-cw-date]'),
    count: root.querySelector('[data-cw-count]'),
    body: root.querySelector('[data-cw-body]'),
  };
  root.addEventListener('click', handleClick);
  on('charlas:today', renderWidget);
  renderWidget();
}
