import { store } from './store.js';
import { emit, on } from './events.js';
import { wm } from './windowManager.js';
import { escapeHtml, iconUrl } from './utils.js';
import { getCharlasUnread } from './charlas.js';
import { getTareasSummary } from './tareas.js';

let dockEl = null;
let itemsEl = null;
let revealEl = null;
let initialized = false;
let signature = '';
let hideTimer = null;

const DOCK_HOVER_QUERY = window.matchMedia('(hover: hover) and (pointer: fine)');
const BOUNCE_MS = 1350;

function prefersAutoHide() {
  return store.prefs?.dockAutoHide === true && DOCK_HOVER_QUERY.matches;
}

function dockApps() {
  return store.apps.filter((app) => app.enabled && app.pinnedToDock);
}

function buildItemHtml(app) {
  return `
    <button type="button" class="dock-item dock-item--app" data-dock="app" data-app-id="${escapeHtml(app.id)}" aria-label="${escapeHtml(app.name)}" aria-haspopup="dialog">
      <img class="dock-item-art" src="${escapeHtml(iconUrl(app))}" alt="" draggable="false">
      <span class="dock-badge" data-dock-badge hidden></span>
      <span class="dock-running-dot" aria-hidden="true"></span>
      <span class="dock-tooltip">${escapeHtml(app.name)}</span>
    </button>`;
}

function computeItemsHtml() {
  return `
    <button type="button" class="dock-item dock-item--launchpad" data-dock="launchpad" aria-label="Aplicaciones" aria-haspopup="dialog">
      <img class="dock-item-art" src="/assets/icons/app-launchpad.svg" alt="" draggable="false">
      <span class="dock-tooltip">Aplicaciones</span>
    </button>
    <span class="dock-separator" role="separator" aria-hidden="true"></span>
    ${dockApps().map(buildItemHtml).join('')}
  `;
}

function bindImageFallbacks(root) {
  root.querySelectorAll('img').forEach((img) => {
    img.addEventListener('error', () => {
      if (!img.src.endsWith('/assets/icons/brand.svg')) {
        img.src = '/assets/icons/brand.svg';
      }
    });
  });
}

function updateStates() {
  if (!itemsEl) return;
  const activeAppId = wm.getActiveAppId();
  itemsEl.querySelectorAll('.dock-item[data-app-id]').forEach((item) => {
    const appId = item.dataset.appId;
    const app = store.getApp(appId);
    const running = wm.isAppRunning(appId);
    const active = activeAppId === appId && wm.hasVisibleWindows(appId);
    item.classList.toggle('is-running', running);
    item.classList.toggle('is-active', active);
    const name = app?.name || appId;
    const suffix = running ? (active ? ' — activa' : ' — abierta') : '';
    let badgeCount = 0;
    let badgeSuffix = '';
    if (appId === 'charlas') {
      badgeCount = getCharlasUnread().totalUnread;
      if (badgeCount > 0) {
        badgeSuffix = ` — ${badgeCount} ${badgeCount === 1 ? 'mensaje sin leer' : 'mensajes sin leer'}`;
      }
    } else if (appId === 'tareas') {
      const summary = getTareasSummary();
      badgeCount = summary.pending;
      if (badgeCount > 0) {
        const parts = [`${badgeCount} ${badgeCount === 1 ? 'tarea pendiente' : 'tareas pendientes'}`];
        if (summary.overdue > 0) {
          parts.push(`${summary.overdue} ${summary.overdue === 1 ? 'vencida' : 'vencidas'}`);
        }
        if (summary.dueToday > 0) {
          parts.push(`${summary.dueToday} para hoy`);
        }
        badgeSuffix = ` — ${parts.join(', ')}`;
      }
    }
    const badge = item.querySelector('.dock-badge');
    if (badge) {
      badge.hidden = badgeCount <= 0;
      badge.textContent = badgeCount > 99 ? '99+' : badgeCount > 0 ? String(badgeCount) : '';
    }
    item.classList.toggle('has-badge', badgeCount > 0);
    item.setAttribute('aria-label', `${name}${suffix}${badgeSuffix}`);
  });
}

function renderDock() {
  if (!itemsEl) return;
  const list = dockApps();
  const nextSignature = JSON.stringify(list.map((app) => [app.id, app.name, app.icon]));
  if (nextSignature === signature) {
    updateStates();
    return;
  }

  const hadFocus = itemsEl.contains(document.activeElement)
    ? document.activeElement.closest('.dock-item')
    : null;
  const focusKey = hadFocus
    ? hadFocus.dataset.appId || hadFocus.dataset.dock
    : null;

  signature = nextSignature;
  itemsEl.innerHTML = computeItemsHtml();
  bindImageFallbacks(itemsEl);
  updateStates();

  if (focusKey) {
    const selector =
      itemsEl.querySelector(`.dock-item[data-app-id="${CSS.escape(focusKey)}"]`) ||
      itemsEl.querySelector(`.dock-item[data-dock="${CSS.escape(focusKey)}"]`);
    selector?.focus({ preventScroll: true });
  }
}

function clearHideTimer() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

function showPeek() {
  if (!dockEl || !prefersAutoHide()) return;
  clearHideTimer();
  dockEl.classList.add('is-peeking');
}

function scheduleHide(delay = 320) {
  if (!dockEl) return;
  clearHideTimer();
  if (!prefersAutoHide()) {
    dockEl.classList.remove('is-peeking');
    return;
  }
  hideTimer = setTimeout(() => {
    hideTimer = null;
    if (!dockEl || !prefersAutoHide()) return;
    if (dockEl.matches(':hover') || dockEl.contains(document.activeElement)) return;
    dockEl.classList.remove('is-peeking');
  }, delay);
}

function handleDockClick(event) {
  const button = event.target.closest('.dock-item');
  if (!button) return;
  const kind = button.dataset.dock;

  if (kind === 'launchpad') {
    emit('launchpad:toggle');
    return;
  }

  const appId = button.dataset.appId;
  const app = store.getApp(appId);
  if (!app) return;

  const wasRunning = wm.isAppRunning(appId);
  if (!wasRunning) {
    button.classList.remove('is-bouncing');
    // Reinicia la animación de rebote si se pulsa dos veces seguidas.
    void button.offsetWidth;
    button.classList.add('is-bouncing');
    setTimeout(() => button.classList.remove('is-bouncing'), BOUNCE_MS);
  }
  wm.handleDockClick(appId);
}

export function initDock() {
  if (initialized) return;
  initialized = true;

  dockEl = document.getElementById('dock');
  itemsEl = document.getElementById('dock-items');
  revealEl = document.getElementById('dock-reveal');
  if (!dockEl || !itemsEl) return;

  itemsEl.addEventListener('click', handleDockClick);

  if (revealEl) {
    revealEl.addEventListener('pointerenter', showPeek);
    revealEl.addEventListener('mouseenter', showPeek);
    revealEl.addEventListener('click', showPeek);
    // Si el cursor sale de la franja sin llegar a entrar en el Dock, se vuelve a ocultar.
    revealEl.addEventListener('pointerleave', () => scheduleHide());
    revealEl.addEventListener('mouseleave', () => scheduleHide());
  }

  dockEl.addEventListener('pointerenter', () => {
    if (prefersAutoHide()) showPeek();
  });
  dockEl.addEventListener('pointerleave', () => scheduleHide());
  dockEl.addEventListener('focusin', () => showPeek());
  dockEl.addEventListener('focusout', () => {
    if (!dockEl.matches(':hover')) scheduleHide(120);
  });

  on('apps:changed', () => renderDock());
  on('windows:changed', () => updateStates());
  on('charlas:unread', () => updateStates());
  on('tareas:summary', () => updateStates());
  on('launchpad:state', ({ open }) => {
    itemsEl
      .querySelector('.dock-item--launchpad')
      ?.classList.toggle('is-open', Boolean(open));
  });
  on('prefs:changed', ({ keys }) => {
    if (!keys) return;
    if (keys.includes('dockAutoHide')) {
      clearHideTimer();
      if (!prefersAutoHide()) dockEl.classList.remove('is-peeking');
    }
  });

  const onHoverCapabilityChange = () => {
    if (!prefersAutoHide()) {
      clearHideTimer();
      dockEl.classList.remove('is-peeking');
    }
  };
  if (typeof DOCK_HOVER_QUERY.addEventListener === 'function') {
    DOCK_HOVER_QUERY.addEventListener('change', onHoverCapabilityChange);
  }

  renderDock();
}
