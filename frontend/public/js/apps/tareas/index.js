/**
 * TAREAS — lista personal de tareas pendientes.
 *
 * Cualquier usuario con sesión puede registrar tareas con nombre, fecha y
 * descripción opcional, y marcarlas como concluidas. Las concluidas quedan al
 * final de la lista, tachadas y con un color tenue. Cada cuenta sólo ve y
 * gestiona sus propias tareas (lo garantiza el backend).
 */
import { api } from '../../core/api.js';
import { on } from '../../core/events.js';
import { store } from '../../core/store.js';
import { refreshTareasSummary } from '../../core/tareas.js';
import { showToast } from '../../core/toast.js';
import { icon } from '../../core/icons.js';
import { escapeHtml } from '../../core/utils.js';

const POLL_INTERVAL_MS = 20000;
const MAX_TITLE = 140;
const MAX_DESCRIPTION = 1000;

function toIsoDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function todayIso() {
  return toIsoDate(new Date());
}

function parseIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatDueDate(value) {
  const date = parseIsoDate(value);
  if (!date) return 'Sin fecha';
  return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

function dueMeta(task) {
  if (task.completed) return null;
  const today = todayIso();
  if (task.dueDate === today) return { label: 'Hoy', tone: 'today' };
  if (task.dueDate < today) return { label: 'Vencida', tone: 'overdue' };
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (task.dueDate === toIsoDate(tomorrow)) return { label: 'Mañana', tone: 'soon' };
  return null;
}

function compareTasks(a, b) {
  if (a.completed !== b.completed) return a.completed ? 1 : -1;
  if (!a.completed) {
    if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    return b.id - a.id;
  }
  const aTime = a.completedAt ? Date.parse(a.completedAt) : 0;
  const bTime = b.completedAt ? Date.parse(b.completedAt) : 0;
  if (aTime !== bTime) return bTime - aTime;
  return b.id - a.id;
}

function tareasTemplate() {
  return `
    <div class="tareas-app">
      <header class="tareas-head">
        <div class="tareas-head-copy">
          <span class="tareas-head-icon">${icon('listChecks', 20)}</span>
          <div>
            <h2>Tareas</h2>
            <p>Tu lista personal de tareas pendientes</p>
          </div>
        </div>
        <button type="button" class="icon-btn" data-action="refresh" aria-label="Actualizar tareas" title="Actualizar">
          ${icon('refresh', 16)}
        </button>
      </header>

      <div class="tareas-scroll" data-scroll>
        <section class="tareas-compose" aria-label="Nueva tarea">
          <div class="tareas-compose-head">
            <h3>Nueva tarea</h3>
            <span class="tareas-compose-note">${icon('lock', 12)} Solo tú ves estas tareas.</span>
          </div>
          <form class="tareas-form" data-form novalidate>
            <div class="tareas-form-row">
              <label class="tareas-field tareas-field--title">
                <span>Nombre</span>
                <input
                  type="text"
                  data-title
                  maxlength="${MAX_TITLE}"
                  placeholder="¿Qué tienes que hacer?"
                  autocomplete="off"
                />
              </label>
              <label class="tareas-field tareas-field--date">
                <span>Fecha</span>
                <input type="date" data-date min="1900-01-01" max="2999-12-31" />
              </label>
            </div>
            <label class="tareas-field">
              <span>Descripción <em>opcional</em></span>
              <textarea
                data-description
                rows="2"
                maxlength="${MAX_DESCRIPTION}"
                placeholder="Detalles o notas de la tarea…"
              ></textarea>
            </label>
            <p class="tareas-form-error" data-form-error role="alert" hidden></p>
            <div class="tareas-form-foot">
              <span class="tareas-counter" data-counter></span>
              <button type="submit" class="btn btn--primary" data-add>
                ${icon('plus', 15)} Agregar tarea
              </button>
            </div>
          </form>
        </section>

        <div class="tareas-summary" data-summary hidden></div>

        <div class="tareas-list" data-list aria-live="polite" aria-label="Lista de tareas"></div>
      </div>
    </div>
  `;
}

function tareasMount(ctx) {
  const root = ctx.root;
  root.innerHTML = tareasTemplate();

  const refs = {
    refresh: root.querySelector('[data-action="refresh"]'),
    scroll: root.querySelector('[data-scroll]'),
    form: root.querySelector('[data-form]'),
    title: root.querySelector('[data-title]'),
    date: root.querySelector('[data-date]'),
    description: root.querySelector('[data-description]'),
    formError: root.querySelector('[data-form-error]'),
    counter: root.querySelector('[data-counter]'),
    add: root.querySelector('[data-add]'),
    summary: root.querySelector('[data-summary]'),
    list: root.querySelector('[data-list]'),
  };

  let destroyed = false;
  let items = [];
  let counts = { total: 0, pending: 0, completed: 0 };
  let loading = true;
  let listError = '';
  let creating = false;
  let listSignature = '';
  let loadSeq = 0;
  let pollTimer = null;
  const busyIds = new Set();

  /* ───────────────────────────── Formulario ───────────────────────────── */

  function setFormError(message) {
    if (!refs.formError) return;
    refs.formError.textContent = message || '';
    refs.formError.hidden = !message;
  }

  function updateFormUi() {
    if (!refs.form) return;
    refs.title.disabled = creating;
    refs.date.disabled = creating;
    refs.description.disabled = creating;
    refs.add.disabled = creating;
    refs.add.classList.toggle('is-busy', creating);
    refs.form.classList.toggle('is-busy', creating);
    if (refs.counter) {
      const length = refs.description.value.length;
      refs.counter.textContent = length > 0 ? `${length} / ${MAX_DESCRIPTION}` : '';
    }
  }

  function resetForm() {
    refs.form?.reset();
    if (refs.date) refs.date.value = todayIso();
    setFormError('');
    if (refs.counter) refs.counter.textContent = '';
    updateFormUi();
  }

  /* ───────────────────────────── Lista ───────────────────────────── */

  function computeCounts() {
    const completed = items.filter((item) => item.completed).length;
    counts = { total: items.length, pending: items.length - completed, completed };
  }

  function taskItemHtml(task) {
    const meta = dueMeta(task);
    const busy = busyIds.has(task.id);
    const dueLabel = formatDueDate(task.dueDate);
    const dateHtml = `
      <span class="tareas-meta-date">
        ${icon('calendar', 13)}
        <span>${escapeHtml(dueLabel)}</span>
      </span>`;
    const statusChip = meta
      ? `<span class="tareas-chip tareas-chip--${meta.tone}">${escapeHtml(meta.label)}</span>`
      : '';
    const completedLabel = task.completed
      ? `<span class="tareas-done-note">${icon('checkCircle', 13)} Concluida${
          task.completedAt ? ` · ${escapeHtml(formatDueDate(toIsoDate(new Date(task.completedAt))))}` : ''
        }</span>`
      : '';
    return `
      <article
        class="tareas-item${task.completed ? ' is-done' : ''}${busy ? ' is-busy' : ''}"
        data-task-id="${task.id}"
      >
        <button
          type="button"
          class="tareas-check"
          role="checkbox"
          aria-checked="${task.completed ? 'true' : 'false'}"
          aria-label="${escapeHtml(
            task.completed
              ? `Marcar «${task.title}» como pendiente`
              : `Marcar «${task.title}» como concluida`,
          )}"
          title="${task.completed ? 'Volver a pendiente' : 'Marcar como concluida'}"
          data-toggle="${task.id}"
          ${busy ? 'disabled' : ''}
        >
          <span class="tareas-check-box">${task.completed ? icon('check', 13) : ''}</span>
        </button>
        <div class="tareas-item-body">
          <h4 class="tareas-item-title">${escapeHtml(task.title)}</h4>
          ${
            task.description
              ? `<p class="tareas-item-description">${escapeHtml(task.description)}</p>`
              : ''
          }
          <div class="tareas-item-meta">
            ${dateHtml}
            ${statusChip}
            ${completedLabel}
          </div>
        </div>
      </article>`;
  }

  function renderList() {
    if (!refs.list) return;
    const signature = JSON.stringify({
      loading,
      listError,
      busy: [...busyIds],
      items: items.map((item) => [
        item.id,
        item.title,
        item.description,
        item.dueDate,
        item.completed,
        item.completedAt,
      ]),
    });
    if (signature === listSignature) return;

    const scrollTop = refs.scroll?.scrollTop || 0;
    listSignature = signature;

    if (refs.summary) {
      refs.summary.hidden = items.length === 0 && (loading || Boolean(listError));
      refs.summary.innerHTML = `
        <span class="tareas-stat"><strong>${counts.pending}</strong> ${counts.pending === 1 ? 'pendiente' : 'pendientes'}</span>
        <span class="tareas-stat tareas-stat--done"><strong>${counts.completed}</strong> ${counts.completed === 1 ? 'concluida' : 'concluidas'}</span>`;
    }

    let html = '';
    if (loading && items.length === 0) {
      html = `
        <div class="tareas-state">
          <span class="tareas-spinner" aria-hidden="true"></span>
          <strong>Cargando tareas…</strong>
          <span>Consultando tu lista personal.</span>
        </div>`;
    } else if (listError && items.length === 0) {
      html = `
        <div class="tareas-state tareas-state--error" role="alert">
          <span class="tareas-state-icon">${icon('alertTriangle', 20)}</span>
          <strong>No se pudieron cargar las tareas</strong>
          <span>${escapeHtml(listError)}</span>
          <button type="button" class="btn btn--secondary btn--sm" data-action="retry">Reintentar</button>
        </div>`;
    } else if (items.length === 0) {
      html = `
        <div class="tareas-state">
          <span class="tareas-state-icon">${icon('listChecks', 22)}</span>
          <strong>No tienes tareas todavía</strong>
          <span>Registra tu primera tarea arriba con un nombre y una fecha. Cuando la concluyas, quedará al final de la lista.</span>
        </div>`;
    } else {
      const pending = items.filter((item) => !item.completed);
      const completed = items.filter((item) => item.completed);
      html = pending.map(taskItemHtml).join('');
      if (completed.length > 0) {
        html += `
          <div class="tareas-done-divider" aria-hidden="true">
            <span>Concluidas</span>
          </div>
          ${completed.map(taskItemHtml).join('')}`;
      }
    }

    refs.list.innerHTML = html;
    if (refs.scroll) refs.scroll.scrollTop = scrollTop;
  }

  /* ───────────────────────────── Carga y acciones ───────────────────────────── */

  async function loadTasks({ silent = false } = {}) {
    if (busyIds.size > 0) return;
    const seq = ++loadSeq;
    if (!silent || items.length === 0) {
      loading = true;
      renderList();
    }
    try {
      const result = await api.tareasList();
      if (destroyed || seq !== loadSeq) return;
      items = Array.isArray(result?.items) ? [...result.items] : [];
      items.sort(compareTasks);
      if (result?.counts) {
        counts = {
          total: Number(result.counts.total || 0),
          pending: Number(result.counts.pending || 0),
          completed: Number(result.counts.completed || 0),
        };
      } else {
        computeCounts();
      }
      listError = '';
      loading = false;
      renderList();
    } catch (error) {
      if (destroyed || seq !== loadSeq) return;
      loading = false;
      if (error?.status !== 401) {
        listError = error?.message || 'No se pudieron cargar las tareas.';
      }
      renderList();
    }
  }

  async function handleCreate(event) {
    event.preventDefault();
    if (creating || destroyed) return;

    const title = refs.title.value.replace(/\s+/g, ' ').trim();
    const dueDate = refs.date.value;
    const description = refs.description.value.trim();
    if (!title) {
      setFormError('Escribe un nombre para la tarea.');
      refs.title.focus();
      return;
    }
    if (!dueDate) {
      setFormError('Selecciona una fecha para la tarea.');
      refs.date.focus();
      return;
    }

    creating = true;
    setFormError('');
    updateFormUi();
    try {
      const result = await api.createTarea({ title, description, dueDate });
      if (destroyed) return;
      if (result?.task) {
        items = [...items.filter((item) => item.id !== result.task.id), result.task];
        items.sort(compareTasks);
        computeCounts();
        listError = '';
        renderList();
      }
      resetForm();
      refreshTareasSummary();
      showToast(`Tarea «${title}» agregada.`, {
        title: 'Tareas',
        kind: 'success',
        icon: 'listChecks',
      });
      loadTasks({ silent: true });
    } catch (error) {
      if (destroyed) return;
      if (error?.status !== 401) {
        setFormError(error?.message || 'No se pudo agregar la tarea. Inténtalo de nuevo.');
      }
    } finally {
      creating = false;
      if (!destroyed) updateFormUi();
    }
  }

  async function handleToggle(taskId) {
    if (destroyed || busyIds.has(taskId)) return;
    const current = items.find((item) => item.id === taskId);
    if (!current) return;
    const nextCompleted = !current.completed;
    busyIds.add(taskId);
    renderList();
    try {
      const result = await api.updateTarea(taskId, { completed: nextCompleted });
      if (destroyed) return;
      const updated = result?.task;
      if (updated) {
        items = items.map((item) => (item.id === updated.id ? updated : item));
      } else {
        items = items.map((item) =>
          item.id === taskId
            ? {
                ...item,
                completed: nextCompleted,
                completedAt: nextCompleted ? new Date().toISOString() : null,
              }
            : item,
        );
      }
      items.sort(compareTasks);
      computeCounts();
      busyIds.delete(taskId);
      renderList();
      refreshTareasSummary();
    } catch (error) {
      if (destroyed) return;
      busyIds.delete(taskId);
      renderList();
      if (error?.status !== 401) {
        showToast(error?.message || 'No se pudo actualizar la tarea.', {
          title: 'Tareas',
          kind: 'error',
          icon: 'alertTriangle',
        });
      }
    }
  }

  /* ───────────────────────────── Eventos ───────────────────────────── */

  refs.refresh?.addEventListener('click', async () => {
    refs.refresh.classList.add('is-spinning');
    await loadTasks({ silent: items.length > 0 });
    if (!destroyed) refs.refresh.classList.remove('is-spinning');
  });

  refs.list?.addEventListener('click', (event) => {
    const retry = event.target.closest('[data-action="retry"]');
    if (retry) {
      loadTasks();
      return;
    }
    const toggle = event.target.closest('[data-toggle]');
    if (toggle) handleToggle(Number(toggle.dataset.toggle));
  });

  refs.form?.addEventListener('submit', handleCreate);
  refs.title?.addEventListener('input', () => setFormError(''));
  refs.date?.addEventListener('input', () => setFormError(''));
  refs.description?.addEventListener('input', () => {
    setFormError('');
    updateFormUi();
  });

  const onVisibilityChange = () => {
    if (destroyed || document.hidden || store.offline) return;
    loadTasks({ silent: items.length > 0 });
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  // El widget de escritorio puede concluir una tarea: refrescamos la lista.
  const offTareasChanged = on('tareas:changed', () => {
    if (destroyed || busyIds.size > 0) return;
    loadTasks({ silent: items.length > 0 });
  });

  /* ───────────────────────────── Arranque ───────────────────────────── */

  if (refs.date) refs.date.value = todayIso();
  updateFormUi();
  renderList();
  loadTasks();

  pollTimer = setInterval(() => {
    if (destroyed || document.hidden || store.offline) return;
    loadTasks({ silent: true });
  }, POLL_INTERVAL_MS);

  return {
    destroy() {
      destroyed = true;
      clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      offTareasChanged();
      if (root) root.innerHTML = '';
    },
  };
}

export const tareasApp = {
  id: 'tareas',
  iconUrl: '/assets/icons/app-tareas.svg',
  mount: tareasMount,
};
