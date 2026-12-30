/**
 * Estado global de Tareas: mantiene actualizado el número de tareas pendientes
 * (y cuántas están vencidas o vencen hoy) para el indicador rojo del Dock,
 * igual que el contador de mensajes sin leer de Charlas.
 */
import { api } from './api.js';
import { emit } from './events.js';
import { store } from './store.js';

const POLL_INTERVAL_MS = 15000;

const EMPTY_STATE = Object.freeze({
  total: 0,
  pending: 0,
  completed: 0,
  overdue: 0,
  dueToday: 0,
  today: Object.freeze([]),
  error: '',
  loaded: false,
});

let state = { ...EMPTY_STATE };
let timer = null;
let busy = false;
let queued = false;
let generation = 0;
let globalEventsWired = false;

export function getTareasSummary() {
  return { ...state, today: state.today.map((item) => ({ ...item })) };
}

function normalizeToday(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => ({
    id: Number(item?.id || 0),
    title: String(item?.title || ''),
    description: String(item?.description || ''),
    dueDate: String(item?.dueDate || '').slice(0, 10),
  }));
}

function applySummary(summary) {
  state = {
    total: Number(summary?.total || 0),
    pending: Number(summary?.pending || 0),
    completed: Number(summary?.completed || 0),
    overdue: Number(summary?.overdue || 0),
    dueToday: Number(summary?.dueToday || 0),
    today: normalizeToday(summary?.today),
    error: '',
    loaded: true,
  };
  emit('tareas:summary', getTareasSummary());
}

/** Limpia el estado local sin peticiones (cambio de sesión). */
export function resetTareasSummary() {
  generation += 1;
  queued = false;
  state = { ...EMPTY_STATE };
  emit('tareas:summary', getTareasSummary());
}

/** Consulta el resumen de tareas al servidor y actualiza el indicador del Dock. */
export async function refreshTareasSummary() {
  if (!store.user || store.offline) return getTareasSummary();
  if (busy) {
    queued = true;
    return getTareasSummary();
  }
  busy = true;
  const token = generation;
  try {
    const summary = await api.tareasSummary();
    if (token !== generation) return getTareasSummary();
    applySummary(summary);
  } catch {
    // Sin conexión o sesión caducada: conservamos lo último cargado y, si aún
    // no hay datos, el widget muestra un aviso discreto con opción de reintentar.
    if (token === generation && !state.loaded) {
      state = { ...state, loaded: true, error: 'No se pudieron cargar las tareas.' };
      emit('tareas:summary', getTareasSummary());
    }
  } finally {
    busy = false;
    if (queued && token === generation) {
      queued = false;
      refreshTareasSummary();
    }
  }
  return getTareasSummary();
}

function wireGlobalEvents() {
  if (globalEventsWired) return;
  globalEventsWired = true;
  window.addEventListener('online', () => refreshTareasSummary());
  window.addEventListener('focus', () => refreshTareasSummary());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshTareasSummary();
  });
}

/** Arranca el sondeo periódico de tareas pendientes (al entrar al escritorio). */
export function startTareasMonitor() {
  wireGlobalEvents();
  stopTareasMonitor({ reset: true });
  refreshTareasSummary();
  timer = setInterval(() => {
    if (!document.hidden) refreshTareasSummary();
  }, POLL_INTERVAL_MS);
}

/** Detiene el sondeo (al cerrar sesión o salir del escritorio). */
export function stopTareasMonitor({ reset = true } = {}) {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (reset) resetTareasSummary();
}
