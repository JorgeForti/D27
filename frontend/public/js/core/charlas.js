/**
 * Estado global de Charlas: mantiene actualizado el número de mensajes sin leer
 * para el indicador del Dock, muestra una notificación cuando llegan mensajes
 * nuevos y alimenta el widget «Charlas de hoy» con los mensajes del día.
 * La app Charlas comparte este resumen con el resto del escritorio.
 */
import { api } from './api.js';
import { emit } from './events.js';
import { store } from './store.js';
import { showToast } from './toast.js';

const POLL_INTERVAL_MS = 8000;

const EMPTY_TODAY = Object.freeze({
  items: [],
  total: 0,
  error: '',
  loaded: false,
});

let state = { totalUnread: 0, items: [], loaded: false };
let todayState = { ...EMPTY_TODAY };
let timer = null;
let busy = false;
let generation = 0;
let todayBusy = false;
let todayQueued = false;
let todayGeneration = 0;
let globalEventsWired = false;

export function getCharlasUnread() {
  return { ...state, items: state.items.map((item) => ({ ...item })) };
}

export function getCharlasToday() {
  return { ...todayState, items: todayState.items.map((item) => ({ ...item })) };
}

function normalizeTodayMessages(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const mine = Boolean(item?.mine);
      const senderId = Number(item?.senderId || 0);
      const recipientId = Number(item?.recipientId || 0);
      return {
        id: Number(item?.id || 0),
        senderId,
        recipientId,
        senderName: String(item?.senderName || 'Usuario'),
        recipientName: String(item?.recipientName || 'Usuario'),
        counterpartId: Number(item?.counterpartId || (mine ? recipientId : senderId) || 0),
        counterpartName: String(item?.counterpartName || ''),
        body: String(item?.body || ''),
        mine,
        hasImage: Boolean(item?.hasImage || item?.image),
        createdAt: item?.createdAt || null,
      };
    })
    .filter((item) => item.id > 0);
}

function localTodayRange() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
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

/** Limpia el estado local de mensajes de hoy sin peticiones. */
export function resetCharlasToday() {
  todayGeneration += 1;
  todayQueued = false;
  todayState = { ...EMPTY_TODAY };
  emit('charlas:today', getCharlasToday());
}

/** Limpia el estado local sin peticiones (cambio de sesión). */
export function resetCharlasUnread() {
  generation += 1;
  state = { totalUnread: 0, items: [], loaded: false };
  emit('charlas:unread', getCharlasUnread());
  resetCharlasToday();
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

/** Consulta los mensajes del día para el widget del escritorio. */
export async function refreshCharlasToday() {
  if (!store.user || store.offline) return getCharlasToday();
  if (todayBusy) {
    todayQueued = true;
    return getCharlasToday();
  }
  todayBusy = true;
  const token = todayGeneration;
  try {
    const payload = await api.charlasToday(localTodayRange());
    if (token !== todayGeneration) return getCharlasToday();
    const items = normalizeTodayMessages(payload?.items);
    const total = Math.max(items.length, Number(payload?.total || 0));
    todayState = { items, total, error: '', loaded: true };
    emit('charlas:today', getCharlasToday());
  } catch {
    // Sin conexión o sesión caducada: conservamos lo último cargado.
    if (token === todayGeneration && !todayState.loaded) {
      todayState = {
        ...todayState,
        loaded: true,
        error: 'No se pudieron cargar los mensajes de hoy.',
      };
      emit('charlas:today', getCharlasToday());
    }
  } finally {
    todayBusy = false;
    if (todayQueued && token === todayGeneration) {
      todayQueued = false;
      refreshCharlasToday();
    }
  }
  return getCharlasToday();
}

function wireGlobalEvents() {
  if (globalEventsWired) return;
  globalEventsWired = true;
  window.addEventListener('online', () => {
    refreshCharlasUnread();
    refreshCharlasToday();
  });
  window.addEventListener('focus', () => {
    refreshCharlasUnread();
    refreshCharlasToday();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refreshCharlasUnread();
      refreshCharlasToday();
    }
  });
}

/** Arranca el sondeo periódico de no leídos (se llama al entrar al escritorio). */
export function startCharlasMonitor() {
  wireGlobalEvents();
  stopCharlasMonitor({ reset: true });
  refreshCharlasUnread({ notify: false });
  refreshCharlasToday();
  timer = setInterval(() => {
    if (!document.hidden) {
      refreshCharlasUnread();
      refreshCharlasToday();
    }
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
