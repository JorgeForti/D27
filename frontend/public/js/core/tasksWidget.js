/**
 * Widget de escritorio «Tareas de hoy».
 *
 * Se muestra fijo a la derecha del escritorio y lista las tareas pendientes
 * con fecha de hoy del usuario con sesión. Se alimenta del monitor global de
 * Tareas (`core/tareas.js`) para no duplicar sondeos: comparte el indicador
 * rojo del Dock y se actualiza al instante al crear, concluir o reabrir una
 * tarea. Cada fila permite concluir la tarea directamente desde el escritorio.
 */
import { api } from './api.js';
import { emit, on } from './events.js';
import { wm } from './windowManager.js';
import { showToast } from './toast.js';
import { icon } from './icons.js';
import { escapeHtml } from './utils.js';
import { getTareasSummary, refreshTareasSummary } from './tareas.js';

let initialized = false;
let root = null;
let refs = {};
let signature = '';
const busyIds = new Set();

function todayLabel() {
  const text = new Date().toLocaleDateString('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function widgetTemplate() {
  return `
    <div class="tw-card">
      <header class="tw-head">
        <div class="tw-head-copy">
          <span class="tw-icon" aria-hidden="true">${icon('listChecks', 17)}</span>
          <div class="tw-title-group">
            <h2>Tareas de hoy</h2>
            <p class="tw-date" data-tw-date></p>
          </div>
        </div>
        <span class="tw-count" data-tw-count hidden></span>
      </header>
      <div class="tw-body" data-tw-body aria-live="polite"></div>
      <footer class="tw-foot">
        <button type="button" class="tw-btn tw-btn--ghost" data-tw-add aria-label="Nueva tarea" title="Abrir Tareas y crear una nueva">
          ${icon('plus', 13)}<span>Nueva tarea</span>
        </button>
        <button type="button" class="tw-btn tw-btn--open" data-tw-open aria-label="Abrir Tareas" title="Abrir la aplicación Tareas">
          ${icon('chevronRight', 13)}<span>Abrir</span>
        </button>
      </footer>
    </div>`;
}

function taskRowHtml(task) {
  const busy = busyIds.has(task.id);
  return `
    <li class="tw-item${busy ? ' is-busy' : ''}" data-tw-task-id="${task.id}">
      <button
        type="button"
        class="tw-check"
        role="checkbox"
        aria-checked="false"
        aria-label="Marcar «${escapeHtml(task.title)}» como concluida"
        title="Marcar como concluida"
        data-tw-complete="${task.id}"
        ${busy ? 'disabled' : ''}
      >
        <span class="tw-check-box">${icon('check', 11)}</span>
      </button>
      <button type="button" class="tw-item-copy" data-tw-open-task="${task.id}" title="Abrir en Tareas">
        <span class="tw-item-title">${escapeHtml(task.title)}</span>
        ${
          task.description
            ? `<span class="tw-item-description">${escapeHtml(task.description)}</span>`
            : ''
        }
      </button>
    </li>`;
}

function renderWidget() {
  if (!root || !refs.body) return;
  const state = getTareasSummary();
  const items = Array.isArray(state.today) ? state.today : [];
  const dateLabel = todayLabel();
  const showError = state.loaded && Boolean(state.error) && items.length === 0;
  // El widget solo se muestra cuando hay tareas pendientes para hoy (o un
  // error que conviene reintentar); sin tareas se cierra y libera el espacio.
  const visible = items.length > 0 || showError;
  const nextSignature = JSON.stringify({
    dateLabel,
    visible,
    showError,
    busy: [...busyIds].sort((a, b) => a - b),
    items: items.map((item) => [item.id, item.title, item.description]),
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
    refs.count.textContent = items.length > 99 ? '99+' : String(items.length);
    refs.count.title =
      items.length === 1 ? '1 tarea pendiente para hoy' : `${items.length} tareas pendientes para hoy`;
  }

  if (showError) {
    refs.body.innerHTML = `
      <div class="tw-state tw-state--error" role="alert">
        <span class="tw-state-icon">${icon('alertTriangle', 18)}</span>
        <strong>No se pudieron cargar las tareas</strong>
        <span>${escapeHtml(state.error)}</span>
        <button type="button" class="btn btn--secondary btn--sm" data-tw-retry>Reintentar</button>
      </div>`;
    return;
  }

  refs.body.innerHTML = `<ul class="tw-list">${items.map(taskRowHtml).join('')}</ul>`;
}

function openTareas({ focusNew = false } = {}) {
  const win = wm.openApp('tareas');
  if (focusNew) {
    requestAnimationFrame(() => {
      const input = document.querySelector('.window[data-app-id="tareas"] [data-title]');
      if (input instanceof HTMLElement) {
        input.focus({ preventScroll: true });
        input.scrollIntoView({ block: 'nearest' });
      }
    });
  }
  return win;
}

async function completeTask(taskId) {
  if (busyIds.has(taskId)) return;
  busyIds.add(taskId);
  renderWidget();
  try {
    await api.updateTarea(taskId, { completed: true });
    emit('tareas:changed', { source: 'widget', taskId });
    await refreshTareasSummary();
  } catch (error) {
    if (error?.status !== 401) {
      showToast(error?.message || 'No se pudo concluir la tarea.', {
        title: 'Tareas',
        kind: 'error',
        icon: 'alertTriangle',
      });
    }
  } finally {
    busyIds.delete(taskId);
    renderWidget();
  }
}

function handleClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const complete = target.closest('[data-tw-complete]');
  if (complete) {
    completeTask(Number(complete.dataset.twComplete));
    return;
  }
  if (target.closest('[data-tw-retry]')) {
    refreshTareasSummary();
    return;
  }
  if (target.closest('[data-tw-add]')) {
    openTareas({ focusNew: true });
    return;
  }
  if (target.closest('[data-tw-open]') || target.closest('[data-tw-open-task]')) {
    openTareas();
  }
}

export function initTasksWidget() {
  if (initialized) return;
  initialized = true;
  root = document.getElementById('tasks-widget');
  if (!root) return;

  root.innerHTML = widgetTemplate();
  refs = {
    date: root.querySelector('[data-tw-date]'),
    count: root.querySelector('[data-tw-count]'),
    body: root.querySelector('[data-tw-body]'),
  };
  root.addEventListener('click', handleClick);
  on('tareas:summary', renderWidget);
  renderWidget();
}
