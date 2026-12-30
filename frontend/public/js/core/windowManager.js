/**
 * Gestor de ventanas de Dinamic OS.
 * Se encarga de abrir apps, arrastrar, redimensionar, maximizar, minimizar,
 * apilar, restaurar y persistir la geometría de cada ventana.
 */
import { store } from './store.js';
import { emit, on } from './events.js';
import { getAppDefinition } from './appRegistry.js';
import { showToast } from './toast.js';
import { icon } from './icons.js';
import { clamp, escapeHtml, iconUrl } from './utils.js';

const SAVED_PREFIX = 'dinamic.os.window.';
const EDGE_GAP = 8;
const DOCK_GAP = 20; // separación del Dock respecto al borde + margen de la ventana
const DRAG_THRESHOLD = 6;
const TILE_GAP = 8;
const SNAP_ZONE = 22; // franja junto al borde para encajar la ventana en mosaico
const DOCK_HOVER_QUERY = window.matchMedia('(hover: hover) and (pointer: fine)');

/** @type {Map<string, any>} */
const windows = new Map();
let windowSeq = 0;
let zCounter = 10;
let activeId = null;

let layerEl = null;
let topLayerEl = null;
let dockEl = null;
let menubarEl = null;
let tilePreviewEl = null;
let initialized = false;
let refitFrame = null;
let resizeTimer = null;

/* ───────────────────────────── Utilidades ───────────────────────────── */

function prefersReducedMotion() {
  return store.prefs?.reduceMotion === true;
}

function savedBoundsKey(appId) {
  return `${SAVED_PREFIX}${appId}`;
}

function defaultSizing(app) {
  return {
    defaultWidth: Number(app?.defaultWidth) || 900,
    defaultHeight: Number(app?.defaultHeight) || 620,
    minWidth: Number(app?.minWidth) || 360,
    minHeight: Number(app?.minHeight) || 260,
    id: app?.id || 'app',
  };
}

function effectiveMinSize(app, area) {
  return {
    width: Math.min(defaultSizing(app).minWidth, area.width),
    height: Math.min(defaultSizing(app).minHeight, area.height),
  };
}

function clampBoundsToArea(bounds, area, app) {
  const sizing = defaultSizing(app);
  const min = effectiveMinSize(app, area);
  const width = clamp(Math.round(Number(bounds?.width) || sizing.defaultWidth), min.width, area.width);
  const height = clamp(
    Math.round(Number(bounds?.height) || sizing.defaultHeight),
    min.height,
    area.height,
  );
  const x = clamp(
    Math.round(Number.isFinite(bounds?.x) ? bounds.x : area.x),
    area.x,
    area.x + area.width - width,
  );
  const y = clamp(
    Math.round(Number.isFinite(bounds?.y) ? bounds.y : area.y),
    area.y,
    area.y + area.height - height,
  );
  return { x, y, width, height };
}

function computeDefaultBounds(app, area, cascadeIndex = 0) {
  const sizing = defaultSizing(app);
  const min = effectiveMinSize(app, area);
  const width = clamp(Math.round(sizing.defaultWidth), min.width, area.width);
  const height = clamp(Math.round(sizing.defaultHeight), min.height, area.height);
  const roomX = Math.max(0, area.width - width);
  const roomY = Math.max(0, area.height - height);
  const step = cascadeIndex % 5;
  const x = clamp(area.x + Math.round(roomX / 2) + step * 24, area.x, area.x + roomX);
  const y = clamp(area.y + Math.round(roomY / 2) + step * 20, area.y, area.y + roomY);
  return { x, y, width, height };
}

function readSavedBounds(app) {
  if (!app?.rememberWindow) return null;
  try {
    const raw = localStorage.getItem(savedBoundsKey(app.id));
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return null;
    if (![saved.x, saved.y, saved.width, saved.height].every((n) => Number.isFinite(n))) return null;
    if (saved.width < 240 || saved.height < 180) return null;
    return { x: saved.x, y: saved.y, width: saved.width, height: saved.height };
  } catch {
    return null;
  }
}

function saveBounds(win) {
  const app = store.getApp(win.appId);
  if (!app?.rememberWindow || win.state !== 'normal' || win.tile) return;
  try {
    localStorage.setItem(
      savedBoundsKey(win.appId),
      JSON.stringify({
        x: Math.round(win.bounds.x),
        y: Math.round(win.bounds.y),
        width: Math.round(win.bounds.width),
        height: Math.round(win.bounds.height),
      }),
    );
  } catch {
    /* sin almacenamiento disponible */
  }
}

function clearSavedBounds(appId) {
  try {
    localStorage.removeItem(savedBoundsKey(appId));
  } catch {
    /* ignora */
  }
}

/** Espacio útil del escritorio: debajo de la barra de menús y libre del Dock. */
function measureWorkArea() {
  const vw = Math.max(300, window.innerWidth || document.documentElement.clientWidth || 300);
  const vh = Math.max(260, window.innerHeight || document.documentElement.clientHeight || 260);
  const menuBottom = menubarEl
    ? Math.ceil(menubarEl.getBoundingClientRect().bottom)
    : 32;

  let left = EDGE_GAP;
  let right = vw - EDGE_GAP;
  const top = menuBottom + 4;
  let bottom = vh - EDGE_GAP;

  const prefs = store.prefs;
  if (dockEl && prefs) {
    const position = prefs.dockPosition || 'bottom';
    // offsetWidth/Height no se ven afectados por la magnificación al pasar el cursor.
    // En pantallas táctiles el Dock nunca se oculta (solo hay hover real en ratón/trackpad).
    const dockHidden = prefs.dockAutoHide && DOCK_HOVER_QUERY.matches;
    if (!dockHidden) {
      if (position === 'bottom') {
        bottom = Math.min(bottom, vh - dockEl.offsetHeight - DOCK_GAP);
      } else if (position === 'left') {
        left = Math.max(left, dockEl.offsetWidth + DOCK_GAP);
      } else if (position === 'right') {
        right = Math.min(right, vw - dockEl.offsetWidth - DOCK_GAP);
      }
    }
  }

  // El widget «Tareas de hoy» vive en una capa inferior (z-index 5) a las
  // ventanas (z-index 10): no se reserva su columna, de modo que las ventanas
  // maximizadas o en mosaico aprovechan todo el ancho útil de la pantalla.
  const width = Math.max(240, right - left);
  const height = Math.max(200, bottom - top);
  return {
    x: left,
    y: top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    vw,
    vh,
  };
}

function tileBounds(area, side) {
  const half = Math.round((area.width - TILE_GAP) / 2);
  if (side === 'left') {
    return { x: area.x, y: area.y, width: half, height: area.height };
  }
  return {
    x: area.x + half + TILE_GAP,
    y: area.y,
    width: area.width - half - TILE_GAP,
    height: area.height,
  };
}

function clearTile(win) {
  if (!win || !win.tile) return;
  win.tile = null;
  win.el.classList.remove('is-tiled');
  delete win.el.dataset.tile;
}

function hideTilePreview() {
  if (!tilePreviewEl) return;
  tilePreviewEl.hidden = true;
  delete tilePreviewEl.dataset.side;
}

function showTilePreview(side) {
  if (!tilePreviewEl) return;
  const area = measureWorkArea();
  const bounds = tileBounds(area, side);
  tilePreviewEl.dataset.side = side;
  tilePreviewEl.textContent = side === 'left' ? 'Mosaico a la izquierda' : 'Mosaico a la derecha';
  tilePreviewEl.style.left = `${Math.round(bounds.x)}px`;
  tilePreviewEl.style.top = `${Math.round(bounds.y)}px`;
  tilePreviewEl.style.width = `${Math.round(bounds.width)}px`;
  tilePreviewEl.style.height = `${Math.round(bounds.height)}px`;
  tilePreviewEl.hidden = false;
}

function applyTiledState(win, side, area) {
  win.tile = side;
  win.state = 'normal';
  win.restoreBounds = null;
  win.restoreTile = null;
  win.el.classList.remove('is-maximized');
  win.el.classList.add('is-tiled');
  win.el.dataset.tile = side;
  return tileBounds(area, side);
}

function getWindow(id) {
  return windows.get(id) || null;
}

function getAppWindows(appId, { includeMinimized = true } = {}) {
  const list = [...windows.values()].filter(
    (win) => win.appId === appId && !win.closing && (includeMinimized || !win.minimized),
  );
  list.sort((a, b) => a.createdAt - b.createdAt);
  return list;
}

function topmostOf(list) {
  return list.reduce((best, win) => (!best || win.z > best.z ? win : best), null);
}

function visibleWindows() {
  return [...windows.values()].filter((win) => !win.minimized && !win.closing);
}

function pickNextActive(excludeId = null) {
  const candidates = visibleWindows().filter((win) => win.id !== excludeId);
  return topmostOf(candidates);
}

function emitWindowsChanged() {
  const active = activeId ? windows.get(activeId) : null;
  emit('windows:changed', {
    count: windows.size,
    activeWindowId: activeId,
    activeAppId: active && !active.minimized ? active.appId : null,
    activeTitle: active ? active.title : null,
    activeState: active ? active.state : null,
    windows: [...windows.values()].map((win) => ({
      id: win.id,
      appId: win.appId,
      title: win.title,
      minimized: win.minimized,
      state: win.state,
      tile: win.tile || null,
      alwaysOnTop: win.alwaysOnTop,
    })),
  });
}

function updateActiveClasses() {
  const active = activeId ? windows.get(activeId) : null;
  if (!active || active.minimized || active.closing) {
    activeId = null;
  }
  for (const win of windows.values()) {
    win.el.classList.toggle('is-active', win.id === activeId);
    win.el.setAttribute('aria-hidden', win.minimized ? 'true' : 'false');
  }
}

function applyBounds(win, bounds) {
  const next = {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
  };
  win.bounds = next;
  win.el.style.left = `${next.x}px`;
  win.el.style.top = `${next.y}px`;
  win.el.style.width = `${next.width}px`;
  win.el.style.height = `${next.height}px`;
}

function stopAnimations(win) {
  try {
    win.el.getAnimations().forEach((animation) => animation.cancel());
  } catch {
    /* algunos navegadores antiguos no soportan getAnimations */
  }
}

function setTitle(win, title) {
  const text = String(title || '').trim() || win.appName;
  win.title = text;
  win.titleTextEl.textContent = text;
  win.el.setAttribute('aria-label', text);
  emitWindowsChanged();
}

function notifyFromApp(appId, payload = {}) {
  const app = store.getApp(appId);
  if (!app || !app.enabled) return false;
  if (!app.notifications) return false;
  showToast(payload.body || payload.message || '', {
    title: payload.title || app.name,
    kind: payload.kind || 'info',
    app,
    duration: payload.duration,
    icon: payload.icon,
  });
  return true;
}

/* ───────────────────────────── Apertura ───────────────────────────── */

function buildWindowElement(win, app, def) {
  const el = document.createElement('section');
  el.className = 'window';
  el.id = win.id;
  el.dataset.appId = app.id;
  el.dataset.windowId = win.id;
  el.tabIndex = -1;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', app.name);

  const iconSrc = def.iconUrl || iconUrl(app);
  el.innerHTML = `
    <header class="window-titlebar" data-drag-handle>
      <div class="traffic-lights" role="group" aria-label="Controles de ventana">
        <button type="button" class="traffic-light traffic-close" data-window-action="close" aria-label="Cerrar ventana" title="Cerrar">${icon('x', 8)}</button>
        <button type="button" class="traffic-light traffic-minimize" data-window-action="minimize" aria-label="Minimizar ventana" title="Minimizar">${icon('minus', 8)}</button>
        <button type="button" class="traffic-light traffic-zoom" data-window-action="zoom" aria-label="Maximizar o restaurar ventana" title="Maximizar / restaurar">${icon('expand', 8)}</button>
      </div>
      <div class="window-title">
        <img class="window-title-icon" src="${escapeHtml(iconSrc)}" alt="" draggable="false">
        <span class="window-title-text"></span>
      </div>
      <div class="window-titlebar-spacer" aria-hidden="true"></div>
    </header>
    <div class="window-body"></div>
    ${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']
      .map((dir) => `<div class="resize-handle resize-${dir}" data-resize="${dir}" aria-hidden="true"></div>`)
      .join('')}
  `;

  const iconEl = el.querySelector('.window-title-icon');
  iconEl.addEventListener('error', () => {
    iconEl.src = '/assets/icons/brand.svg';
  });

  win.el = el;
  win.bodyEl = el.querySelector('.window-body');
  win.titleTextEl = el.querySelector('.window-title-text');
  win.titleTextEl.textContent = win.title = app.name;
  return el;
}

function createWindow(app, def, launchParams) {
  const id = `window-${++windowSeq}`;
  const area = measureWorkArea();
  const existingForApp = getAppWindows(app.id);

  const saved = readSavedBounds(app);
  const initialNormalBounds = saved
    ? clampBoundsToArea(saved, area, app)
    : computeDefaultBounds(app, area, existingForApp.length);

  // En pantallas pequeñas (móvil/tableta en vertical) las ventanas nacen maximizadas.
  const startMaximized = area.width < 720 || area.height < 480;

  const win = {
    id,
    appId: app.id,
    appName: app.name,
    title: app.name,
    el: null,
    bodyEl: null,
    titleTextEl: null,
    bounds: { ...initialNormalBounds },
    restoreBounds: startMaximized ? { ...initialNormalBounds } : null,
    state: startMaximized ? 'maximized' : 'normal',
    tile: null,
    restoreTile: null,
    minimized: false,
    closing: false,
    alwaysOnTop: Boolean(app.alwaysOnTop),
    z: 0,
    createdAt: Date.now(),
    cleanup: null,
    commandHandler: null,
    cancelInteraction: null,
    launchParams,
    animToken: 0,
    def,
  };

  buildWindowElement(win, app, def);
  applyBounds(
    win,
    startMaximized
      ? { x: area.x, y: area.y, width: area.width, height: area.height }
      : initialNormalBounds,
  );
  win.el.classList.toggle('is-maximized', startMaximized);
  win.z = ++zCounter;
  win.el.style.zIndex = String(win.z);
  (win.alwaysOnTop ? topLayerEl : layerEl).appendChild(win.el);

  windows.set(id, win);

  const ctx = {
    windowId: id,
    root: win.bodyEl,
    launchParams,
    getApp: () => store.getApp(app.id) || app,
    getPreferences: () => ({ ...store.prefs }),
    getSystemInfo: () => store.system,
    setTitle: (title) => setTitle(win, title),
    onCommand: (handler) => {
      win.commandHandler = typeof handler === 'function' ? handler : null;
      return () => {
        if (win.commandHandler === handler) win.commandHandler = null;
      };
    },
    close: () => closeWindow(id),
    minimize: () => minimizeWindow(id),
    toggleMaximize: () => toggleMaximize(id),
    focus: () => focusWindow(id),
    notify: (payload) => notifyFromApp(app.id, payload),
    restartDesktop: () => emit('desktop:restart-request'),
    openApp: (appId, options) => openApp(appId, options),
  };

  try {
    const result = def.mount(ctx);
    if (typeof result === 'function') {
      win.cleanup = result;
    } else if (result && typeof result.destroy === 'function') {
      win.cleanup = () => result.destroy();
    }
  } catch (error) {
    console.error(`[wm] Error al montar «${app.id}»:`, error);
    windows.delete(id);
    win.el.remove();
    updateActiveClasses();
    showToast('La aplicación no pudo iniciarse. Revisa la consola para más detalles.', {
      title: `Error en ${app.name}`,
      kind: 'error',
    });
    emitWindowsChanged();
    return null;
  }

  bindWindowEvents(win);

  activeId = id;
  updateActiveClasses();
  emitWindowsChanged();

  if (!prefersReducedMotion() && typeof win.el.animate === 'function') {
    win.el.animate(
      [
        { opacity: 0, transform: 'scale(.94) translateY(10px)' },
        { opacity: 1, transform: 'scale(1) translateY(0)' },
      ],
      { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' },
    );
  }

  return win;
}

/**
 * Abre una aplicación. Si ya tiene ventanas visibles, las trae al frente;
 * si están minimizadas, las restaura. `forceNew` crea otra instancia cuando
 * la app tiene permitidas varias ventanas.
 */
function openApp(appId, { forceNew = false, section = null } = {}) {
  if (!store.canAccessApp(appId)) {
    showToast('Tu cuenta no tiene acceso a esta aplicación. Pide acceso a una persona administradora.', {
      title: 'Acceso restringido',
      kind: 'warning',
    });
    return null;
  }
  const app = store.getApp(appId);
  if (!app) {
    showToast(`La aplicación «${appId}» no está instalada.`, {
      title: 'Aplicación no disponible',
      kind: 'warning',
    });
    return null;
  }

  if (!app.enabled) {
    showToast(`«${app.name}» está desactivada. Actívala desde Sistema › Aplicaciones.`, {
      title: 'Aplicación desactivada',
      kind: 'warning',
    });
    return null;
  }

  const def = getAppDefinition(appId);
  if (!def) {
    showToast('La aplicación está registrada en SQL Server pero aún no tiene interfaz instalada.', {
      title: app.name,
      kind: 'info',
    });
    return null;
  }

  const existing = getAppWindows(appId);

  if (existing.length > 0) {
    const visible = existing.filter((win) => !win.minimized);
    const target = forceNew && app.allowMultiple ? null : topmostOf(visible) || visible[0] || existing[existing.length - 1];

    if (!target) {
      // forceNew con varias ventanas permitidas y todas visibles: creamos otra.
    } else {
      if (section && typeof target.commandHandler === 'function') {
        try {
          target.commandHandler({ type: 'navigate', section });
        } catch (error) {
          console.error('[wm] Error ejecutando comando de navegación:', error);
        }
      }
      if (target.minimized) {
        restoreWindow(target.id);
      } else {
        focusWindow(target.id);
      }
      return target;
    }
  }

  const launchParams = new URLSearchParams();
  if (section) launchParams.set('section', section);
  return createWindow(app, def, launchParams);
}

/* ─────────────────────────── Foco y ciclo de vida ─────────────────────────── */

function focusWindow(id) {
  const win = getWindow(id);
  if (!win || win.closing) return;
  if (win.minimized) {
    restoreWindow(id);
    return;
  }
  const changed = activeId !== id;
  activeId = id;
  win.z = ++zCounter;
  win.el.style.zIndex = String(win.z);
  updateActiveClasses();
  if (changed) emitWindowsChanged();
}

function animateBounds(win, from, to, { animate = true } = {}) {
  applyBounds(win, to);
  if (!animate || prefersReducedMotion() || typeof win.el.animate !== 'function') return;
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  const sx = from.width / Math.max(1, to.width);
  const sy = from.height / Math.max(1, to.height);
  if (Math.abs(dx) + Math.abs(dy) + Math.abs(1 - sx) + Math.abs(1 - sy) < 0.002) return;
  win.el.animate(
    [
      { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
      { transformOrigin: 'top left', transform: 'translate(0, 0) scale(1, 1)' },
    ],
    { duration: 230, easing: 'cubic-bezier(.2, .8, .2, 1)' },
  );
}

function applyTilePlan(plan, activeWin) {
  if (!plan.length) return;
  const area = measureWorkArea();
  for (const entry of plan) {
    const target = entry.win;
    if (!target || target.closing || target.minimized) continue;
    const from = { ...target.bounds };
    stopAnimations(target);
    target.animToken += 1;
    const bounds = applyTiledState(target, entry.side, area);
    animateBounds(target, from, bounds);
  }
  if (activeWin) {
    activeId = activeWin.id;
    activeWin.z = ++zCounter;
    activeWin.el.style.zIndex = String(activeWin.z);
  }
  updateActiveClasses();
  emitWindowsChanged();
}

/**
 * Coloca una ventana en la mitad izquierda o derecha del área de trabajo.
 * Si otra ventana ya ocupa esa mitad, se intercambian; si `partner` es true
 * (mosaico lado a lado), la otra ventana visible se coloca en la mitad opuesta.
 */
function tileWindow(id, side, { partner = false } = {}) {
  const win = getWindow(id);
  if (!win || win.closing || win.minimized) return false;
  if (side !== 'left' && side !== 'right') return false;

  const others = visibleWindows().filter((item) => item.id !== id);
  const opposite = side === 'left' ? 'right' : 'left';
  const plan = [];

  if (partner) {
    const other = topmostOf(others);
    if (!other) return false;
    plan.push({ win, side }, { win: other, side: opposite });
  } else {
    const conflict = others.find((item) => item.tile === side);
    if (conflict) plan.push({ win: conflict, side: opposite });
    plan.push({ win, side });
  }

  applyTilePlan(plan, win);
  return true;
}

/** Pone la ventana activa y la otra ventana visible una al lado de la otra. */
function tileSideBySide(id) {
  const win = getWindow(id);
  if (!win || win.closing || win.minimized) return false;
  const other = topmostOf(visibleWindows().filter((item) => item.id !== id));
  if (!other) return false;
  const side = win.tile === 'right' ? 'right' : 'left';
  const opposite = side === 'left' ? 'right' : 'left';
  applyTilePlan([{ win, side }, { win: other, side: opposite }], win);
  return true;
}

function toggleMaximize(id, { animate = true } = {}) {
  const win = getWindow(id);
  if (!win || win.closing || win.minimized) return;
  const app = store.getApp(win.appId) || defaultSizing();
  const area = measureWorkArea();
  win.animToken += 1;
  stopAnimations(win);

  if (win.state === 'maximized') {
    const from = { ...win.bounds };
    let target;
    win.state = 'normal';
    win.el.classList.remove('is-maximized');
    if (win.restoreTile) {
      win.tile = win.restoreTile;
      win.restoreTile = null;
      win.el.classList.add('is-tiled');
      win.el.dataset.tile = win.tile;
      win.restoreBounds = null;
      target = tileBounds(area, win.tile);
    } else {
      target = clampBoundsToArea(
        win.restoreBounds || computeDefaultBounds(app, area, 0),
        area,
        app,
      );
      win.restoreBounds = null;
    }
    animateBounds(win, from, target, { animate });
    saveBounds(win);
  } else {
    const from = { ...win.bounds };
    win.restoreBounds = { ...from };
    win.restoreTile = win.tile || null;
    clearTile(win);
    win.state = 'maximized';
    win.el.classList.add('is-maximized');
    animateBounds(win, from, { x: area.x, y: area.y, width: area.width, height: area.height }, { animate });
  }
  emitWindowsChanged();
}

function dockIconElement(appId) {
  if (!dockEl) return null;
  return dockEl.querySelector(`.dock-item[data-app-id="${CSS.escape(appId)}"]`);
}

function minimizeWindow(id) {
  const win = getWindow(id);
  if (!win || win.closing || win.minimized) return;

  win.cancelInteraction?.();
  win.cancelInteraction = null;
  stopAnimations(win);
  const token = ++win.animToken;

  const rect = win.el.getBoundingClientRect();
  const iconEl = dockIconElement(win.appId);
  let dx = 0;
  let dy = Math.max(80, window.innerHeight - rect.top);
  if (iconEl) {
    const target = iconEl.getBoundingClientRect();
    dx = target.left + target.width / 2 - (rect.left + rect.width / 2);
    dy = target.top + target.height / 2 - (rect.top + rect.height / 2);
  }

  win.minimized = true;
  win.el.classList.add('is-minimizing');
  win.el.style.pointerEvents = 'none';

  if (activeId === id) {
    activeId = pickNextActive(id)?.id || null;
  }
  updateActiveClasses();
  emitWindowsChanged();

  const finish = () => {
    if (win.animToken !== token) return;
    win.el.classList.remove('is-minimizing');
    win.el.style.pointerEvents = '';
    if (windows.has(id) && win.minimized) {
      win.el.classList.add('is-minimized');
    }
  };

  if (prefersReducedMotion() || typeof win.el.animate !== 'function') {
    finish();
    return;
  }

  win.el
    .animate(
      [
        { transformOrigin: 'center', transform: 'translate(0, 0) scale(1)', opacity: 1 },
        {
          transformOrigin: 'center',
          transform: `translate(${dx}px, ${dy}px) scale(.08)`,
          opacity: 0,
        },
      ],
      { duration: 240, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'forwards' },
    )
    .finished.catch(() => {})
    .finally(() => {
      win.el.style.transform = '';
      finish();
    });
}

function restoreWindow(id) {
  const win = getWindow(id);
  if (!win || win.closing) return;
  if (!win.minimized) {
    focusWindow(id);
    return;
  }

  stopAnimations(win);
  win.animToken += 1;
  win.el.style.pointerEvents = '';
  win.el.style.transform = '';
  win.el.classList.remove('is-minimized', 'is-minimizing');

  const app = store.getApp(win.appId) || defaultSizing();
  const area = measureWorkArea();
  if (win.state === 'maximized') {
    applyBounds(win, { x: area.x, y: area.y, width: area.width, height: area.height });
  } else if (win.tile) {
    applyBounds(win, tileBounds(area, win.tile));
  } else {
    applyBounds(win, clampBoundsToArea(win.bounds, area, app));
  }

  win.minimized = false;
  activeId = id;
  win.z = ++zCounter;
  win.el.style.zIndex = String(win.z);
  updateActiveClasses();
  emitWindowsChanged();

  if (prefersReducedMotion() || typeof win.el.animate !== 'function') return;

  const rect = win.el.getBoundingClientRect();
  const iconEl = dockIconElement(win.appId);
  let dx = 0;
  let dy = Math.max(80, window.innerHeight - (rect.top + rect.height / 2));
  if (iconEl) {
    const target = iconEl.getBoundingClientRect();
    dx = target.left + target.width / 2 - (rect.left + rect.width / 2);
    dy = target.top + target.height / 2 - (rect.top + rect.height / 2);
  }
  win.el.animate(
    [
      {
        transformOrigin: 'center',
        transform: `translate(${dx}px, ${dy}px) scale(.08)`,
        opacity: 0,
      },
      { transformOrigin: 'center', transform: 'translate(0, 0) scale(1)', opacity: 1 },
    ],
    { duration: 250, easing: 'cubic-bezier(.2, .8, .2, 1)' },
  );
}

function closeWindow(id, { immediate = false } = {}) {
  const win = getWindow(id);
  if (!win || win.closing) return;

  win.closing = true;
  win.cancelInteraction?.();
  win.cancelInteraction = null;
  stopAnimations(win);
  win.animToken += 1;
  windows.delete(id);

  try {
    win.cleanup?.();
  } catch (error) {
    console.error('[wm] Error al cerrar una ventana:', error);
  }

  const el = win.el;
  if (immediate || prefersReducedMotion() || typeof el.animate !== 'function') {
    el.remove();
  } else {
    el.style.pointerEvents = 'none';
    el.animate(
      [
        { opacity: 1, transform: 'scale(1)' },
        { opacity: 0, transform: 'scale(.96)' },
      ],
      { duration: 140, easing: 'ease-in' },
    )
      .finished.catch(() => {})
      .finally(() => el.remove());
  }

  if (activeId === id) {
    activeId = pickNextActive(id)?.id || null;
  }
  updateActiveClasses();
  emitWindowsChanged();
}

function closeApp(appId, options = {}) {
  const list = getAppWindows(appId);
  for (const win of list) closeWindow(win.id, options);
}

function minimizeApp(appId) {
  const list = getAppWindows(appId, { includeMinimized: false });
  for (const win of list) minimizeWindow(win.id);
}

function closeAll(options = {}) {
  const list = [...windows.values()];
  for (const win of list) closeWindow(win.id, { immediate: true, ...options });
  hideTilePreview();
  activeId = null;
  updateActiveClasses();
  emitWindowsChanged();
}

function handleDockClick(appId) {
  const app = store.getApp(appId);
  if (!app || !app.enabled) return;
  const list = getAppWindows(appId);
  if (list.length === 0) {
    openApp(appId);
    return;
  }
  const visible = list.filter((win) => !win.minimized);
  if (visible.length > 0) {
    focusWindow(topmostOf(visible).id);
    return;
  }
  const latestMinimized = list.reduce(
    (latest, win) => (!latest || win.createdAt >= latest.createdAt ? win : latest),
    null,
  );
  if (latestMinimized) {
    restoreWindow(latestMinimized.id);
  } else {
    openApp(appId);
  }
}

/* ─────────────────────────── Arrastre y redimensión ─────────────────────────── */

function startDrag(win, event) {
  if (event.button !== 0 || event.isPrimary === false) return;
  if (win.closing || win.minimized) return;
  if (event.target.closest('button, a, input, select, textarea, [data-no-drag]')) return;

  event.preventDefault();
  stopAnimations(win);

  const handle = event.currentTarget;
  const pointerId = event.pointerId;
  try {
    handle.setPointerCapture(pointerId);
  } catch {
    /* pointer capture opcional */
  }

  const wasMaximized = win.state === 'maximized';
  let dragging = !wasMaximized;
  let startX = event.clientX;
  let startY = event.clientY;
  let startBounds = { ...win.bounds };
  let snapSide = null;

  const updateSnapPreview = (side) => {
    if (side === snapSide) return;
    snapSide = side;
    if (snapSide) showTilePreview(snapSide);
    else hideTilePreview();
  };

  if (dragging) {
    win.el.classList.add('is-dragging');
    document.body.classList.add('is-window-dragging');
  }

  const cleanup = () => {
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onEnd);
    handle.removeEventListener('pointercancel', onCancelEvent);
    win.el.classList.remove('is-dragging');
    document.body.classList.remove('is-window-dragging');
    hideTilePreview();
    if (win.cancelInteraction === cancel) win.cancelInteraction = null;
    try {
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    } catch {
      /* ignora */
    }
  };

  const cancel = () => cleanup();

  const onMove = (e) => {
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!dragging) {
      if (Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
      // Arrastrar una ventana maximizada la restaura bajo el cursor.
      const app = store.getApp(win.appId) || defaultSizing();
      const area = measureWorkArea();
      const old = win.bounds;
      const base = win.restoreBounds || computeDefaultBounds(app, area, 0);
      const min = effectiveMinSize(app, area);
      const width = clamp(Math.round(base.width), min.width, area.width);
      const height = clamp(Math.round(base.height), min.height, area.height);
      const ratio = clamp((e.clientX - old.x) / Math.max(1, old.width), 0.05, 0.95);
      const x = clamp(Math.round(e.clientX - width * ratio), area.x, area.x + area.width - width);
      const y = clamp(Math.round(e.clientY - 24), area.y, area.y + area.height - height);

      win.state = 'normal';
      win.restoreBounds = null;
      win.restoreTile = null;
      win.el.classList.remove('is-maximized');
      applyBounds(win, { x, y, width, height });

      startX = e.clientX;
      startY = e.clientY;
      startBounds = { ...win.bounds };
      dragging = true;
      win.el.classList.add('is-dragging');
      document.body.classList.add('is-window-dragging');
      emitWindowsChanged();
      return;
    }

    if (win.tile) {
      clearTile(win);
      win.restoreTile = null;
    }
    const area = measureWorkArea();
    const maxX = area.x + Math.max(0, area.width - startBounds.width);
    const maxY = area.y + Math.max(0, area.height - startBounds.height);
    applyBounds(win, {
      x: clamp(startBounds.x + dx, area.x, maxX),
      y: clamp(startBounds.y + dy, area.y, maxY),
      width: startBounds.width,
      height: startBounds.height,
    });

    const nextSnap =
      e.clientX <= area.x + SNAP_ZONE
        ? 'left'
        : e.clientX >= area.x + area.width - SNAP_ZONE
          ? 'right'
          : null;
    updateSnapPreview(nextSnap);
  };

  const onEnd = (e) => {
    if (e.pointerId !== pointerId) return;
    const snap = snapSide;
    cleanup();
    if (snap) tileWindow(win.id, snap);
    else if (dragging) saveBounds(win);
  };

  const onCancelEvent = (e) => {
    if (e.pointerId !== pointerId) return;
    cleanup();
    if (dragging) saveBounds(win);
  };

  win.cancelInteraction = cancel;
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onEnd);
  handle.addEventListener('pointercancel', onCancelEvent);
}

function startResize(win, event, dir) {
  if (event.button !== 0 || event.isPrimary === false) return;
  if (win.closing || win.minimized || win.state === 'maximized') return;

  event.preventDefault();
  event.stopPropagation();
  stopAnimations(win);
  if (win.tile) {
    clearTile(win);
    win.restoreTile = null;
  }

  const handle = event.currentTarget;
  const pointerId = event.pointerId;
  try {
    handle.setPointerCapture(pointerId);
  } catch {
    /* pointer capture opcional */
  }

  const startX = event.clientX;
  const startY = event.clientY;
  const start = { ...win.bounds };

  win.el.classList.add('is-resizing');
  document.body.classList.add('is-window-resizing');
  document.body.dataset.resizeDir = dir;

  const cleanup = () => {
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onEnd);
    handle.removeEventListener('pointercancel', onCancelEvent);
    win.el.classList.remove('is-resizing');
    document.body.classList.remove('is-window-resizing');
    delete document.body.dataset.resizeDir;
    if (win.cancelInteraction === cancel) win.cancelInteraction = null;
    try {
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    } catch {
      /* ignora */
    }
  };

  const cancel = () => cleanup();

  const onMove = (e) => {
    if (e.pointerId !== pointerId) return;
    const app = store.getApp(win.appId) || defaultSizing();
    const area = measureWorkArea();
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const minW = Math.min(defaultSizing(app).minWidth, area.width);
    const minH = Math.min(defaultSizing(app).minHeight, area.height);

    let { x, y, width, height } = start;
    const right = start.x + start.width;
    const bottom = start.y + start.height;

    if (dir.includes('e')) {
      width = clamp(start.width + dx, minW, area.x + area.width - start.x);
    }
    if (dir.includes('s')) {
      height = clamp(start.height + dy, minH, area.y + area.height - start.y);
    }
    if (dir.includes('w')) {
      x = clamp(start.x + dx, area.x, right - minW);
      width = right - x;
    }
    if (dir.includes('n')) {
      y = clamp(start.y + dy, area.y, bottom - minH);
      height = bottom - y;
    }

    applyBounds(win, { x, y, width, height });
  };

  const onEnd = (e) => {
    if (e.pointerId !== pointerId) return;
    cleanup();
    saveBounds(win);
  };

  const onCancelEvent = (e) => {
    if (e.pointerId !== pointerId) return;
    cleanup();
    saveBounds(win);
  };

  win.cancelInteraction = cancel;
  handle.addEventListener('pointermove', onMove);
  handle.addEventListener('pointerup', onEnd);
  handle.addEventListener('pointercancel', onCancelEvent);
}

function bindWindowEvents(win) {
  const el = win.el;
  const titlebar = el.querySelector('.window-titlebar');

  el.addEventListener(
    'pointerdown',
    (event) => {
      if (win.closing || win.minimized) return;
      if (event.target.closest('[data-window-action="close"]')) return;
      if (activeId !== win.id) focusWindow(win.id);
    },
    true,
  );

  el.querySelectorAll('[data-window-action]').forEach((button) => {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const action = button.dataset.windowAction;
      if (action === 'close') closeWindow(win.id);
      else if (action === 'minimize') minimizeWindow(win.id);
      else if (action === 'zoom') toggleMaximize(win.id);
    });
  });

  titlebar.addEventListener('pointerdown', (event) => startDrag(win, event));
  titlebar.addEventListener('dblclick', (event) => {
    if (event.target.closest('button')) return;
    toggleMaximize(win.id);
  });

  el.querySelectorAll('.resize-handle').forEach((handle) => {
    handle.addEventListener('pointerdown', (event) => startResize(win, event, handle.dataset.resize));
  });
}

/* ─────────────────────────── Capas y cambios de estado ─────────────────────────── */

function setAlwaysOnTop(win, onTop) {
  const wantTop = Boolean(onTop);
  if (win.alwaysOnTop === wantTop) return;
  win.alwaysOnTop = wantTop;
  (wantTop ? topLayerEl : layerEl).appendChild(win.el);
  win.z = ++zCounter;
  win.el.style.zIndex = String(win.z);
  emitWindowsChanged();
}

function removeSavedIfNeeded(app) {
  if (app && app.rememberWindow === false) clearSavedBounds(app.id);
}

function applyAppChangeToWindows(app) {
  for (const win of getAppWindows(app.id)) {
    setAlwaysOnTop(win, app.alwaysOnTop);
  }
}

function syncAllApps() {
  for (const win of [...windows.values()]) {
    const app = store.getApp(win.appId);
    if (!app || !app.enabled) {
      closeWindow(win.id);
      continue;
    }
    setAlwaysOnTop(win, app.alwaysOnTop);
    removeSavedIfNeeded(app);
  }
  scheduleRefit();
}

function handleAppsChanged(detail) {
  if (!detail) return;
  if (detail.source === 'refresh' || detail.keys === null) {
    syncAllApps();
    return;
  }
  const { app, keys = [], source } = detail;
  if (!app) return;

  if (keys.includes('alwaysOnTop')) applyAppChangeToWindows(app);
  if (keys.includes('rememberWindow')) removeSavedIfNeeded(app);

  // Cerrar ventanas solo cuando el servidor confirma la desactivación.
  if (source !== 'local' && app.enabled === false) {
    closeApp(app.id);
  }
  scheduleRefit();
}

function refitToWorkArea() {
  const area = measureWorkArea();
  for (const win of windows.values()) {
    if (win.closing) continue;
    const app = store.getApp(win.appId) || defaultSizing();
    if (win.state === 'maximized') {
      applyBounds(win, { x: area.x, y: area.y, width: area.width, height: area.height });
    } else if (win.tile) {
      applyBounds(win, tileBounds(area, win.tile));
    } else {
      applyBounds(win, clampBoundsToArea(win.bounds, area, app));
    }
  }
}

function scheduleRefit() {
  if (refitFrame !== null) return;
  refitFrame = requestAnimationFrame(() => {
    refitFrame = null;
    refitToWorkArea();
  });
}

/* ───────────────────────────── Inicialización ───────────────────────────── */

function initWindowManager() {
  if (initialized) return;
  initialized = true;

  layerEl = document.getElementById('windows-layer');
  topLayerEl = document.getElementById('windows-top-layer');
  dockEl = document.getElementById('dock');
  menubarEl = document.getElementById('menubar');

  const stage = document.getElementById('desktop');
  if (stage) {
    tilePreviewEl = document.createElement('div');
    tilePreviewEl.className = 'tile-preview';
    tilePreviewEl.hidden = true;
    tilePreviewEl.setAttribute('aria-hidden', 'true');
    stage.appendChild(tilePreviewEl);
  }

  on('apps:changed', handleAppsChanged);
  on('prefs:changed', ({ keys }) => {
    if (!keys) return;
    if (keys.some((key) => ['dockSize', 'dockPosition', 'dockAutoHide'].includes(key))) {
      scheduleRefit();
    }
  });

  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(scheduleRefit, 60);
  });

  // La fuente o el zoom del navegador pueden cambiar la barra de menús sin resize.
  if (typeof ResizeObserver === 'function' && menubarEl) {
    const observer = new ResizeObserver(() => scheduleRefit());
    observer.observe(menubarEl);
    if (dockEl) observer.observe(dockEl);
  }
}

export const wm = {
  init: initWindowManager,
  openApp,
  closeWindow,
  closeApp,
  minimizeWindow,
  minimizeApp,
  restoreWindow,
  toggleMaximize,
  tileWindow,
  tileSideBySide,
  focusWindow,
  handleDockClick,
  closeAll,
  getWindow,
  getAppWindows,
  getVisibleWindows: () => visibleWindows().sort((a, b) => a.z - b.z),
  getActiveWindow: () => (activeId ? windows.get(activeId) || null : null),
  getActiveAppId: () => (activeId ? windows.get(activeId)?.appId || null : null),
  isAppRunning: (appId) => getAppWindows(appId).length > 0,
  hasVisibleWindows: (appId) => getAppWindows(appId, { includeMinimized: false }).length > 0,
  countWindows: () => windows.size,
  getWorkArea: measureWorkArea,
  refit: scheduleRefit,
};
