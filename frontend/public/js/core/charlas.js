/**
 * Estado global de Charlas: mantiene actualizado el número de mensajes sin leer
 * para el indicador del Dock y muestra una notificación cuando llegan mensajes
 * nuevos. La app Charlas comparte este resumen con el resto del escritorio.
 */
import { api } from './api.js';
import { emit } from './events.js';
import { store } from './store.js';
import { showToast } from './toast.js';

const POLL_INTERVAL_MS = 8000;

let state = { totalUnread: 0, items: [], loaded: false };
let timer = null;
let busy = false;
let generation = 0;
let globalEventsWired = false;

export function getCharlasUnread() {
  return { ...state, items: state.items.map((item) => ({ ...item })) };
}

function charlasForeground() {
  if (document.hidden) return false;
  return Boolean(document.querySelector('.window.is-active .window-body .charlas-app'));
}

function announceNotifications(previousItems, nextItems) {
  const app = store.getApp('charlas');
  if (!app || !app.enabled || !app.notifications) return;
  if (charlasForeground()) return;

  const previous = new Map(previousItems.map((item) => [item.userId, item.unreadCount]));
  const fresh = nextItems.filter((item) => item.unreadCount > (previous.get(item.userId) || 0));
  if (fresh.length === 0) return;

  const open = (userId) => emit('charlas:open', { userId });
  if (fresh.length === 1) {
    const item = fresh[0];
    const preview = item.latestMessage?.body
      ? item.latestMessage.body.length > 80
        ? `${item.latestMessage.body.slice(0, 80)}…`
        : item.latestMessage.body
      : item.latestMessage?.hasImage
        ? 'Te envió una imagen.'
        : 'Tienes un mensaje nuevo.';
    showToast(preview, {
      title: `${item.senderName} · Charlas`,
      kind: 'info',
      app,
      duration: 5200,
      action: { label: 'Abrir', onClick: () => open(item.userId) },
    });
    return;
  }

  const names = fresh.slice(0, 2).map((item) => item.senderName).join(', ');
  showToast(
    fresh.length === 2
      ? `Tienes mensajes nuevos de ${names}.`
      : `Tienes mensajes nuevos de ${names} y ${fresh.length - 2} personas más.`,
    {
      title: 'Charlas',
      kind: 'info',
      app,
      duration: 5200,
      action: { label: 'Abrir', onClick: () => open(fresh[0].userId) },
    },
  );
}

function applySummary(summary, { notify = true } = {}) {
  const wasLoaded = state.loaded;
  const previousItems = state.items;
  const items = Array.isArray(summary?.items)
    ? summary.items.map((item) => ({
        userId: Number(item.userId),
        senderName: item.senderName || 'Usuario',
        unreadCount: Number(item.unreadCount || 0),
        latestMessage: item.latestMessage
          ? {
              id: Number(item.latestMessage.id),
              body: item.latestMessage.body || '',
              hasImage: Boolean(item.latestMessage.hasImage),
              createdAt: item.latestMessage.createdAt || null,
            }
          : null,
      }))
    : [];
  const totalUnread = Number.isFinite(Number(summary?.totalUnread))
    ? Number(summary.totalUnread)
    : items.reduce((sum, item) => sum + item.unreadCount, 0);
  state = { totalUnread, items, loaded: true };
  emit('charlas:unread', getCharlasUnread());
  if (notify && wasLoaded) announceNotifications(previousItems, items);
}

/** Limpia el estado local sin peticiones (cambio de sesión). */
export function resetCharlasUnread() {
  generation += 1;
  state = { totalUnread: 0, items: [], loaded: false };
  emit('charlas:unread', getCharlasUnread());
}

/** Consulta el resumen de no leídos al servidor y actualiza Dock/notificaciones. */
export async function refreshCharlasUnread({ notify = true } = {}) {
  if (!store.user || store.offline) return getCharlasUnread();
  if (busy) return getCharlasUnread();
  busy = true;
  const token = generation;
  try {
    const summary = await api.charlasUnread();
    if (token !== generation) return getCharlasUnread();
    applySummary(summary, { notify });
  } catch {
    /* sin conexión o sesión caducada: el monitor de salud y la API ya avisan */
  } finally {
    busy = false;
  }
  return getCharlasUnread();
}

function wireGlobalEvents() {
  if (globalEventsWired) return;
  globalEventsWired = true;
  window.addEventListener('online', () => refreshCharlasUnread());
  window.addEventListener('focus', () => refreshCharlasUnread());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshCharlasUnread();
  });
}

/** Arranca el sondeo periódico de no leídos (se llama al entrar al escritorio). */
export function startCharlasMonitor() {
  wireGlobalEvents();
  stopCharlasMonitor({ reset: true });
  refreshCharlasUnread({ notify: false });
  timer = setInterval(() => {
    if (!document.hidden) refreshCharlasUnread();
  }, POLL_INTERVAL_MS);
}

/** Detiene el sondeo (al cerrar sesión o salir del escritorio). */
export function stopCharlasMonitor({ reset = true } = {}) {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (reset) resetCharlasUnread();
}
