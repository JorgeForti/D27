import { store } from './store.js';
import { emit, on } from './events.js';
import { wm } from './windowManager.js';
import { icon } from './icons.js';
import { escapeHtml, iconUrl } from './utils.js';

let launchpadEl = null;
let searchInput = null;
let clearButton = null;
let gridEl = null;
let previousFocus = null;
let opened = false;
let initialized = false;
let hideTimer = null;

function normalize(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function enabledApps() {
  return store.apps.filter((app) => app.enabled);
}

function appCardHtml(app) {
  const meta = app.description || `Versión ${app.version}`;
  return `
    <button type="button" class="lp-app" data-app-id="${escapeHtml(app.id)}" aria-label="Abrir ${escapeHtml(app.name)}">
      <span class="lp-app-icon-wrap">
        <img class="lp-app-icon" src="${escapeHtml(iconUrl(app))}" alt="" draggable="false">
      </span>
      <span class="lp-app-name">${escapeHtml(app.name)}</span>
      <span class="lp-app-desc">${escapeHtml(meta)}</span>
    </button>`;
}

function buildShell() {
  launchpadEl.innerHTML = `
    <div class="launchpad-backdrop" data-launchpad-close></div>
    <div class="launchpad-panel" role="dialog" aria-modal="true" aria-labelledby="launchpad-title">
      <header class="launchpad-header">
        <div class="launchpad-heading">
          <span class="launchpad-eyebrow">Dinamic OS</span>
          <h2 class="launchpad-title" id="launchpad-title">Aplicaciones</h2>
        </div>
        <button type="button" class="launchpad-close" data-launchpad-close aria-label="Cerrar Aplicaciones">${icon('x', 18)}</button>
      </header>
      <div class="launchpad-search">
        ${icon('search', 17)}
        <input id="launchpad-search" class="launchpad-input" type="search" placeholder="Buscar aplicaciones" aria-label="Buscar aplicaciones" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">
        <button type="button" class="launchpad-clear" aria-label="Borrar búsqueda" hidden>${icon('x', 12)}</button>
      </div>
      <div class="launchpad-grid" id="launchpad-grid" role="list"></div>
      <p class="launchpad-hint">Haz clic en una aplicación para abrirla <span aria-hidden="true">·</span> <kbd>Esc</kbd> para cerrar</p>
    </div>
  `;
  searchInput = launchpadEl.querySelector('.launchpad-input');
  clearButton = launchpadEl.querySelector('.launchpad-clear');
  gridEl = launchpadEl.querySelector('#launchpad-grid');

  searchInput.addEventListener('input', renderGrid);
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const first = gridEl.querySelector('.lp-app');
      if (first) openAppFromLaunchpad(first.dataset.appId);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      gridEl.querySelector('.lp-app')?.focus();
    }
  });
  clearButton.addEventListener('click', () => {
    searchInput.value = '';
    renderGrid();
    searchInput.focus();
  });

  launchpadEl.addEventListener('click', (event) => {
    if (event.target.closest('[data-launchpad-close]')) {
      closeLaunchpad();
      return;
    }
    const card = event.target.closest('.lp-app');
    if (card) openAppFromLaunchpad(card.dataset.appId);
  });

  launchpadEl.addEventListener('keydown', handleKeyNavigation);

  // Escape cierra el Launchpad aunque el foco todavía no esté dentro del panel
  // (p. ej. si se abre con el atajo Alt+L y se pulsa Escape de inmediato).
  document.addEventListener('keydown', (event) => {
    if (!opened || event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    closeLaunchpad();
  });
}

function renderGrid() {
  if (!gridEl) return;
  const query = normalize(searchInput.value.trim());
  const apps = enabledApps().filter((app) => {
    if (!query) return true;
    return normalize(app.name).includes(query) || normalize(app.description).includes(query);
  });

  if (clearButton) clearButton.hidden = searchInput.value.length === 0;

  if (apps.length === 0) {
    gridEl.innerHTML = `
      <div class="launchpad-empty">
        <span class="launchpad-empty-icon">${icon('search', 26)}</span>
        <strong>No hay aplicaciones que coincidan</strong>
        <span>Prueba con otro nombre o borra la búsqueda.</span>
      </div>`;
    return;
  }

  gridEl.innerHTML = apps.map(appCardHtml).join('');
  gridEl.querySelectorAll('img').forEach((img) => {
    img.addEventListener('error', () => {
      if (!img.src.endsWith('/assets/icons/brand.svg')) img.src = '/assets/icons/brand.svg';
    });
  });
}

function openAppFromLaunchpad(appId) {
  closeLaunchpad({ restoreFocus: false });
  const win = wm.openApp(appId);
  if (win) {
    requestAnimationFrame(() => {
      win.el?.focus?.({ preventScroll: true });
    });
  } else {
    previousFocus?.focus?.({ preventScroll: true });
  }
}

function focusableElements() {
  return [...launchpadEl.querySelectorAll('button, input, [href], [tabindex]:not([tabindex="-1"])')].filter(
    (el) => !el.disabled && !el.hidden && el.offsetParent !== null,
  );
}

function handleKeyNavigation(event) {
  if (!opened) return;

  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeLaunchpad();
    return;
  }

  if (event.key === 'Tab') {
    const focusables = focusableElements();
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !launchpadEl.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !launchpadEl.contains(active))) {
      event.preventDefault();
      first.focus();
    }
    return;
  }

  if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
  const cards = [...gridEl.querySelectorAll('.lp-app')];
  if (cards.length === 0) return;

  const currentIndex = cards.indexOf(document.activeElement);
  if (currentIndex === -1) {
    // Desde el buscador, bajar lleva a la primera app.
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      cards[0].focus();
    }
    return;
  }

  // Calcula columnas reales comparando la posición vertical de las tarjetas.
  const firstTop = cards[0].offsetTop;
  let columns = 0;
  while (columns < cards.length && cards[columns].offsetTop === firstTop) columns += 1;
  columns = Math.max(1, columns);

  let nextIndex = currentIndex;
  if (event.key === 'ArrowRight') nextIndex = Math.min(cards.length - 1, currentIndex + 1);
  else if (event.key === 'ArrowLeft') nextIndex = Math.max(0, currentIndex - 1);
  else if (event.key === 'ArrowDown') nextIndex = Math.min(cards.length - 1, currentIndex + columns);
  else if (event.key === 'ArrowUp') nextIndex = Math.max(0, currentIndex - columns);

  event.preventDefault();
  cards[nextIndex]?.focus();
}

function openLaunchpad() {
  if (opened || !launchpadEl) return;
  opened = true;
  clearTimeout(hideTimer);
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  searchInput.value = '';
  renderGrid();
  launchpadEl.hidden = false;
  document.body.classList.add('launchpad-open');
  requestAnimationFrame(() => {
    launchpadEl.classList.add('is-visible');
  });
  emit('launchpad:state', { open: true });
  setTimeout(() => {
    if (opened) searchInput.focus({ preventScroll: true });
  }, 80);
}

function closeLaunchpad({ restoreFocus = true } = {}) {
  if (!opened || !launchpadEl) return;
  opened = false;
  launchpadEl.classList.remove('is-visible');
  document.body.classList.remove('launchpad-open');
  emit('launchpad:state', { open: false });
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (!opened) launchpadEl.hidden = true;
  }, 260);
  if (restoreFocus && previousFocus?.isConnected) {
    previousFocus.focus({ preventScroll: true });
  }
}

function toggleLaunchpad() {
  if (opened) closeLaunchpad();
  else openLaunchpad();
}

export function initLaunchpad() {
  if (initialized) return;
  initialized = true;
  launchpadEl = document.getElementById('launchpad');
  if (!launchpadEl) return;

  buildShell();
  on('launchpad:toggle', toggleLaunchpad);
  on('apps:changed', () => {
    if (opened) {
      renderGrid();
      if (enabledApps().length === 0) closeLaunchpad();
    }
  });
}

export const launchpad = {
  open: openLaunchpad,
  close: closeLaunchpad,
  toggle: toggleLaunchpad,
  isOpen: () => opened,
};
