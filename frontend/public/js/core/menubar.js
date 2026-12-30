/**
 * Barra de menús: menús desplegables (marca, app activa, Archivo, Ventana,
 * Ayuda), reloj, estado de SQL Server y Centro de control.
 */
import { store } from './store.js';
import { emit, on } from './events.js';
import { wm } from './windowManager.js';
import { launchpad } from './launchpad.js';
import { pwa } from './pwa.js';
import { showToast } from './toast.js';
import { showShortcutsDialog, showInstallHelpDialog } from './dialogs.js';
import { icon } from './icons.js';
import { altShortcut, escapeHtml } from './utils.js';
import { APPEARANCE_OPTIONS, WALLPAPERS } from './constants.js';

const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MENU_ORDER = ['brand', 'app', 'archivo', 'ventana', 'ayuda'];
const CC_TOGGLES = [
  { key: 'dockAutoHide', label: 'Ocultar el Dock automáticamente', icon: 'dockBottom' },
  { key: 'dockMagnify', label: 'Ampliar iconos del Dock', icon: 'expand' },
  { key: 'reduceMotion', label: 'Reducir movimiento', icon: 'auto' },
];

let initialized = false;
let refs = {};
let dropdownEl = null;
let triggerEls = {};
let openMenuId = null;
let currentItems = [];
let ccEl = null;
let ccOpen = false;
let clockTimer = null;
let lastPointerTriggerClientX = null;

/* ───────────────────────────── Utilidades de menús ───────────────────────────── */

function openSettings(section = null) {
  if (!store.canAccessApp('sistema')) {
    showToast('Tu cuenta no tiene acceso a Sistema. Pide acceso a una persona administradora.', {
      title: 'Acceso restringido',
      kind: 'warning',
    });
    return null;
  }
  return wm.openApp('sistema', section ? { section } : undefined);
}

function requestRestart() {
  emit('desktop:restart-request');
}

function requestLogout() {
  emit('auth:logout-request');
}

async function handleInstallAction() {
  const state = pwa.getState();
  if (state.standalone) {
    showToast('Dinamic OS ya se está ejecutando como aplicación instalada en este dispositivo.', {
      title: 'Aplicación instalada',
      kind: 'info',
      icon: 'checkCircle',
    });
    return;
  }
  if (state.canInstall) {
    await pwa.promptInstall();
    return;
  }
  await showInstallHelpDialog({ installed: false });
}

function installMenuItem() {
  const standalone = pwa.isStandalone();
  return {
    label: standalone ? 'Dinamic OS ya está instalada' : 'Instalar Dinamic OS…',
    icon: standalone ? 'checkCircle' : 'download',
    action: handleInstallAction,
  };
}

function buildMenuItems(menuId) {
  const activeWindow = wm.getActiveWindow();
  const activeApp = activeWindow ? store.getApp(activeWindow.appId) : null;

  if (menuId === 'brand') {
    const canSettings = store.canAccessApp('sistema');
    const items = [];
    if (canSettings) {
      items.push(
        { label: 'Acerca de Dinamic OS', icon: 'sparkles', action: () => openSettings('acerca') },
        { separator: true },
        { label: 'Ajustes del Sistema…', shortcut: altShortcut(','), action: () => openSettings() },
      );
    }
    items.push(
      { label: 'Abrir Aplicaciones', shortcut: altShortcut('L'), action: () => launchpad.open() },
      installMenuItem(),
      { separator: true },
      { label: 'Reiniciar escritorio…', icon: 'rotateCcw', action: requestRestart },
      { separator: true },
      { label: 'Cerrar sesión…', icon: 'power', action: requestLogout },
    );
    return items;
  }

  if (menuId === 'app') {
    if (!activeApp) {
      const canSettings = store.canAccessApp('sistema');
      const items = [];
      if (canSettings) {
        items.push({ label: 'Abrir Sistema', shortcut: altShortcut(','), icon: 'sliders', action: () => openSettings() });
      }
      items.push(
        { label: 'Abrir Aplicaciones', shortcut: altShortcut('L'), icon: 'grid', action: () => launchpad.open() },
        { separator: true },
        { label: 'Reiniciar escritorio…', icon: 'rotateCcw', action: requestRestart },
      );
      return items;
    }
    return [
      { label: `Acerca de ${activeApp.name}`, icon: 'info', action: () => wm.openApp(activeApp.id, { section: 'acerca' }) },
      { separator: true },
      { label: 'Ajustes…', shortcut: altShortcut(','), action: () => wm.openApp(activeApp.id) },
      { separator: true },
      { label: `Ocultar ${activeApp.name}`, shortcut: altShortcut('M'), action: () => wm.minimizeApp(activeApp.id) },
      { label: `Salir de ${activeApp.name}`, shortcut: altShortcut('Q'), action: () => wm.closeApp(activeApp.id) },
    ];
  }

  if (menuId === 'archivo') {
    const canNew = Boolean(activeWindow && activeApp?.allowMultiple);
    return [
      {
        label: 'Nueva ventana',
        shortcut: altShortcut('N'),
        disabled: !canNew,
        action: () => {
          if (activeApp && activeApp.allowMultiple) wm.openApp(activeApp.id, { forceNew: true });
        },
      },
      {
        label: 'Cerrar ventana',
        shortcut: altShortcut('W'),
        disabled: !activeWindow,
        action: () => activeWindow && wm.closeWindow(activeWindow.id),
      },
      { separator: true },
      {
        label: 'Cerrar todas las ventanas',
        disabled: wm.countWindows() === 0,
        action: () => wm.closeAll(),
      },
    ];
  }

  if (menuId === 'ventana') {
    const visibleCount = wm.getVisibleWindows().length;
    return [
      {
        label: 'Minimizar',
        shortcut: altShortcut('M'),
        disabled: !activeWindow,
        action: () => activeWindow && wm.minimizeWindow(activeWindow.id),
      },
      {
        label: activeWindow?.state === 'maximized' ? 'Restaurar tamaño' : 'Maximizar',
        disabled: !activeWindow,
        action: () => activeWindow && wm.toggleMaximize(activeWindow.id),
      },
      { separator: true },
      {
        label: 'Mosaico a la izquierda',
        icon: 'tileLeft',
        disabled: !activeWindow,
        action: () => activeWindow && wm.tileWindow(activeWindow.id, 'left'),
      },
      {
        label: 'Mosaico a la derecha',
        icon: 'tileRight',
        disabled: !activeWindow,
        action: () => activeWindow && wm.tileWindow(activeWindow.id, 'right'),
      },
      {
        label: 'Lado a lado con otra ventana',
        icon: 'tileLayout',
        disabled: !activeWindow || visibleCount < 2,
        action: () => activeWindow && wm.tileSideBySide(activeWindow.id),
      },
      { separator: true },
      {
        label: 'Traer todas al frente',
        disabled: wm.countWindows() === 0,
        action: () => wm.getVisibleWindows().forEach((win) => wm.focusWindow(win.id)),
      },
    ];
  }

  if (menuId === 'ayuda') {
    return [
      { label: 'Atajos de teclado', icon: 'keyboard', action: () => showShortcutsDialog() },
      { label: 'Abrir Aplicaciones', shortcut: altShortcut('L'), icon: 'grid', action: () => launchpad.open() },
      { separator: true },
      installMenuItem(),
      { label: 'Acerca de Dinamic OS', icon: 'sparkles', action: () => openSettings('acerca') },
    ];
  }

  return [];
}

function menuItemHtml(item, index) {
  if (item.separator) return '<div class="menu-separator" role="separator"></div>';
  return `
    <button
      type="button"
      class="menu-item"
      role="menuitem"
      tabindex="-1"
      data-menu-index="${index}"
      ${item.disabled ? 'disabled aria-disabled="true"' : ''}
    >
      <span class="menu-icon" aria-hidden="true">${item.icon ? icon(item.icon, 15) : ''}</span>
      <span class="menu-label">${escapeHtml(item.label)}</span>
      ${item.shortcut ? `<span class="menu-shortcut">${escapeHtml(item.shortcut)}</span>` : ''}
    </button>`;
}

function resetTriggerStates() {
  Object.values(triggerEls).forEach((button) => {
    button.setAttribute('aria-expanded', 'false');
    button.classList.remove('is-open');
  });
}

function positionDropdown(trigger, menuId) {
  const rect = trigger.getBoundingClientRect();
  const width = dropdownEl.offsetWidth;
  const height = dropdownEl.offsetHeight;
  let left = Math.min(rect.left, window.innerWidth - width - 8);
  left = Math.max(8, left);
  let top = rect.bottom + 5;
  if (top + height > window.innerHeight - 8) {
    top = Math.max(8, rect.top - height - 5);
  }
  dropdownEl.style.left = `${Math.round(left)}px`;
  dropdownEl.style.top = `${Math.round(top)}px`;
  dropdownEl.dataset.menu = menuId;
}

function openMenu(menuId, { focusFirst = false } = {}) {
  const trigger = triggerEls[menuId];
  if (!trigger) return;
  if (ccOpen) closeControlCenter();

  const items = buildMenuItems(menuId);
  if (items.length === 0) return;

  currentItems = items;
  openMenuId = menuId;
  resetTriggerStates();
  trigger.setAttribute('aria-expanded', 'true');
  trigger.classList.add('is-open');

  dropdownEl.innerHTML = items.map(menuItemHtml).join('');
  dropdownEl.hidden = false;
  dropdownEl.style.minWidth = menuId === 'brand' || menuId === 'ayuda' ? '256px' : '224px';
  positionDropdown(trigger, menuId);

  if (focusFirst) {
    dropdownEl.querySelector('.menu-item:not(:disabled)')?.focus({ preventScroll: true });
  }
}

function closeMenu({ restoreFocus = false } = {}) {
  if (!openMenuId) return;
  const trigger = triggerEls[openMenuId];
  openMenuId = null;
  currentItems = [];
  resetTriggerStates();
  dropdownEl.hidden = true;
  dropdownEl.innerHTML = '';
  delete dropdownEl.dataset.menu;
  if (restoreFocus && trigger) trigger.focus({ preventScroll: true });
}

function activateMenuItem(index) {
  const item = currentItems[index];
  if (!item || item.disabled || item.separator) return;
  closeMenu();
  try {
    const result = item.action?.();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (error) {
    console.error('[menubar] Error en acción de menú:', error);
  }
}

function cycleMenu(direction) {
  const visibleOrder = MENU_ORDER.filter((id) => triggerEls[id] && triggerEls[id].offsetParent !== null);
  if (visibleOrder.length === 0) return;
  const currentIndex = visibleOrder.indexOf(openMenuId);
  const nextId = visibleOrder[(currentIndex + direction + visibleOrder.length) % visibleOrder.length];
  openMenu(nextId, { focusFirst: true });
}

function toggleMenu(menuId, event) {
  if (openMenuId === menuId) {
    closeMenu({ restoreFocus: true });
  } else {
    const viaKeyboard = event?.detail === 0;
    openMenu(menuId, { focusFirst: viaKeyboard });
  }
}

/* ───────────────────────────── Reloj y estado ───────────────────────────── */

function updateClock() {
  if (!refs.clock || !store.prefs) return;
  const now = new Date();
  const prefs = store.prefs;
  const dateText = `${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`;

  let hours = now.getHours();
  let suffix = '';
  if (!prefs.clock24) {
    suffix = hours >= 12 ? ' p. m.' : ' a. m.';
    hours = hours % 12 || 12;
  }
  const hh = prefs.clock24 ? String(hours).padStart(2, '0') : String(hours);
  const mm = String(now.getMinutes()).padStart(2, '0');
  let timeText = `${hh}:${mm}`;
  if (prefs.showSeconds) timeText += `:${String(now.getSeconds()).padStart(2, '0')}`;
  timeText += suffix;

  refs.clockDate.textContent = dateText;
  refs.clockTime.textContent = timeText;
  refs.clock.dateTime = now.toISOString();
  refs.clock.setAttribute('aria-label', `${dateText}, ${timeText}`);
}

function syncAppContext() {
  if (!refs.app) return;
  const active = wm.getActiveWindow();
  const activeApp = active ? store.getApp(active.appId) : null;
  refs.app.textContent = activeApp ? activeApp.name : 'Escritorio';
  refs.app.setAttribute(
    'aria-label',
    activeApp ? `Menú de ${activeApp.name}` : 'Menú de Escritorio',
  );
  refs.app.classList.toggle('is-desktop', !activeApp);
}

function syncDbStatus() {
  if (!refs.db) return;
  const connected = !store.offline && store.system?.database?.connected !== false;
  const db = store.system?.database;
  refs.db.classList.toggle('is-offline', !connected);
  const description = connected
    ? `SQL Server conectado${db?.name ? ` · base de datos ${db.name}` : ''}`
    : 'Sin conexión con SQL Server · usando la última configuración guardada';
  refs.db.title = `${description}. Abrir Acerca de Sistema.`;
  refs.db.setAttribute('aria-label', `${description}. Abrir Acerca de Sistema.`);
}

/* ───────────────────────────── Centro de control ───────────────────────────── */

function ccToggleRowHtml({ key, label, icon: iconName }) {
  return `
    <button type="button" class="cc-toggle-row" role="switch" aria-checked="false" data-cc-toggle="${key}">
      <span class="cc-toggle-icon" aria-hidden="true">${icon(iconName, 16)}</span>
      <span class="cc-toggle-label">${escapeHtml(label)}</span>
      <span class="switch switch--sm" aria-hidden="true"><span class="switch-thumb"></span></span>
    </button>`;
}

function buildControlCenter() {
  ccEl = document.createElement('section');
  ccEl.className = 'control-center';
  ccEl.hidden = true;
  ccEl.tabIndex = -1;
  ccEl.setAttribute('role', 'dialog');
  ccEl.setAttribute('aria-label', 'Centro de control');
  ccEl.innerHTML = `
    <div class="cc-profile">
      <span class="cc-avatar" data-cc-avatar aria-hidden="true">I</span>
      <div class="cc-profile-copy">
        <span class="cc-eyebrow" data-cc-role>Sesión local</span>
        <strong class="cc-user" data-cc-user>Invitado</strong>
      </div>
      <button type="button" class="cc-logout" data-cc-logout aria-label="Cerrar sesión" title="Cerrar sesión">
        ${icon('power', 15)}<span>Cerrar sesión</span>
      </button>
    </div>
    <p class="cc-locked-note" data-cc-locked hidden>
      ${icon('lock', 13)}<span>Tu cuenta no puede cambiar la apariencia del escritorio.</span>
    </p>
    <div class="cc-block">
      <div class="cc-block-title">Apariencia</div>
      <div class="cc-segmented" role="group" aria-label="Apariencia">
        ${APPEARANCE_OPTIONS.map(
          (option) => `
          <button type="button" class="cc-seg-btn" data-cc-appearance="${option.id}" aria-pressed="false">
            ${icon(option.id === 'auto' ? 'auto' : option.id === 'light' ? 'sun' : 'moon', 15)}
            <span>${escapeHtml(option.label)}</span>
          </button>`,
        ).join('')}
      </div>
    </div>
    <div class="cc-block cc-block--toggles">
      ${CC_TOGGLES.map(ccToggleRowHtml).join('')}
    </div>
    <button type="button" class="cc-wallpaper-btn" data-cc-wallpaper aria-label="Cambiar al siguiente fondo de pantalla">
      <span class="cc-wallpaper-thumb" data-cc-wallpaper-thumb data-wallpaper="sonoma" aria-hidden="true"></span>
      <span class="cc-wallpaper-copy">
        <span class="cc-eyebrow">Fondo de pantalla</span>
        <span class="cc-wallpaper-name" data-cc-wallpaper-name>Sonoma</span>
      </span>
      <span class="cc-wallpaper-next">${icon('refresh', 14)}<span>Siguiente</span></span>
    </button>
    <button type="button" class="cc-settings-btn" data-cc-open-settings>
      ${icon('sliders', 16)}
      <span>Abrir ajustes de Sistema</span>
      ${icon('chevronRight', 14)}
    </button>
  `;

  ccEl.addEventListener('click', (event) => {
    if (event.target.closest('[data-cc-logout]')) {
      closeControlCenter();
      requestLogout();
      return;
    }

    if (event.target.closest('[data-cc-open-settings]')) {
      closeControlCenter();
      openSettings();
      return;
    }

    if (!store.hasPermission('sistema.preferences')) {
      if (event.target.closest('[data-cc-appearance], [data-cc-toggle], [data-cc-wallpaper]')) {
        showToast('Tu cuenta no puede cambiar la apariencia del escritorio. Pide el acceso «Cambiar apariencia y escritorio».', {
          title: 'Acceso restringido',
          kind: 'warning',
        });
      }
      return;
    }

    const appearanceBtn = event.target.closest('[data-cc-appearance]');
    if (appearanceBtn) {
      const value = appearanceBtn.dataset.ccAppearance;
      if (store.prefs.appearance !== value) {
        store.updatePreferences({ appearance: value }).catch(() => {});
      }
      return;
    }

    const toggleBtn = event.target.closest('[data-cc-toggle]');
    if (toggleBtn) {
      const key = toggleBtn.dataset.ccToggle;
      store.updatePreferences({ [key]: !store.prefs[key] }).catch(() => {});
      return;
    }

    if (event.target.closest('[data-cc-wallpaper]')) {
      const currentIndex = WALLPAPERS.findIndex((item) => item.id === store.prefs.wallpaper);
      const next = WALLPAPERS[(currentIndex + 1) % WALLPAPERS.length];
      store.updatePreferences({ wallpaper: next.id }).catch(() => {});
    }
  });

  document.getElementById('overlay-root').appendChild(ccEl);
}

function syncControlCenter() {
  if (!ccEl || !store.prefs) return;
  const prefs = store.prefs;
  const user = store.user;
  const userName = user?.displayName || prefs.userName || 'Invitado';
  const roleText = user
    ? `${user.isAdmin ? 'Administrador' : 'Usuario'} · @${user.username}`
    : 'Sesión local';

  const roleEl = ccEl.querySelector('[data-cc-role]');
  if (roleEl) roleEl.textContent = roleText;
  ccEl.querySelector('[data-cc-user]').textContent = userName;
  ccEl.querySelector('[data-cc-avatar]').textContent = userName.trim().charAt(0).toUpperCase() || 'I';

  const canPrefs = store.hasPermission('sistema.preferences');
  const canSettings = store.canAccessApp('sistema');
  const lockedNote = ccEl.querySelector('[data-cc-locked]');
  if (lockedNote) lockedNote.hidden = canPrefs;

  ccEl.classList.toggle('is-readonly', !canPrefs);
  ccEl.querySelectorAll('[data-cc-appearance]').forEach((button) => {
    const active = button.dataset.ccAppearance === prefs.appearance;
    button.disabled = !canPrefs;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  ccEl.querySelectorAll('[data-cc-toggle]').forEach((button) => {
    const on = Boolean(prefs[button.dataset.ccToggle]);
    button.disabled = !canPrefs;
    button.setAttribute('aria-checked', String(on));
    button.classList.toggle('is-on', on);
  });

  const wallpaperBtn = ccEl.querySelector('[data-cc-wallpaper]');
  if (wallpaperBtn) wallpaperBtn.disabled = !canPrefs;

  const settingsBtn = ccEl.querySelector('[data-cc-open-settings]');
  if (settingsBtn) {
    settingsBtn.disabled = !canSettings;
    settingsBtn.hidden = !canSettings;
  }

  const wallpaper = WALLPAPERS.find((item) => item.id === prefs.wallpaper) || WALLPAPERS[0];
  const thumb = ccEl.querySelector('[data-cc-wallpaper-thumb]');
  if (thumb) thumb.dataset.wallpaper = wallpaper.id;
  const name = ccEl.querySelector('[data-cc-wallpaper-name]');
  if (name) name.textContent = wallpaper.label;
}

function positionControlCenter() {
  if (!ccEl || !refs.control) return;
  const rect = refs.control.getBoundingClientRect();
  const margin = 8;
  const vw = window.innerWidth;
  const width = ccEl.offsetWidth;
  // Alineado al botón que lo abre, pero siempre dentro de la pantalla (en móvil el
  // botón no está pegado al borde derecho porque el reloj va después).
  const preferredRight = vw - rect.right;
  const maxRight = Math.max(margin, vw - width - margin);
  const right = Math.min(Math.max(margin, preferredRight), maxRight);
  ccEl.style.top = `${Math.round(rect.bottom + 6)}px`;
  ccEl.style.right = `${Math.round(right)}px`;
  ccEl.style.left = 'auto';
}

function openControlCenter({ focusFirst = false } = {}) {
  if (!ccEl) return;
  if (openMenuId) closeMenu();
  syncControlCenter();
  ccOpen = true;
  ccEl.hidden = false;
  positionControlCenter();
  requestAnimationFrame(() => {
    if (ccOpen) ccEl.classList.add('is-open');
  });
  refs.control.setAttribute('aria-expanded', 'true');
  refs.control.classList.add('is-open');
  if (focusFirst) {
    ccEl.querySelector('.cc-seg-btn.is-active')?.focus({ preventScroll: true });
  }
}

function closeControlCenter({ restoreFocus = false } = {}) {
  if (!ccOpen || !ccEl) return;
  ccOpen = false;
  ccEl.classList.remove('is-open');
  refs.control.setAttribute('aria-expanded', 'false');
  refs.control.classList.remove('is-open');
  setTimeout(() => {
    if (!ccOpen && ccEl) {
      ccEl.hidden = true;
      ccEl.style.top = '';
      ccEl.style.right = '';
    }
  }, 180);
  if (restoreFocus) refs.control.focus({ preventScroll: true });
}

/* ───────────────────────────── Eventos globales ───────────────────────────── */

function onDocumentPointerDown(event) {
  const target = event.target;
  if (openMenuId) {
    if (!target.closest('.menu-dropdown') && !target.closest('[data-menu-trigger]')) {
      closeMenu();
    }
  }
  if (ccOpen) {
    if (!target.closest('.control-center') && !target.closest('#menubar-control')) {
      closeControlCenter();
    }
  }
}

function onDocumentKeyDown(event) {
  if (openMenuId) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu({ restoreFocus: true });
      return;
    }

    const items = [...dropdownEl.querySelectorAll('.menu-item:not(:disabled)')];
    const activeIndex = items.indexOf(document.activeElement);

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      if (items.length === 0) return;
      items[activeIndex < 0 ? 0 : (activeIndex + 1) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (items.length === 0) return;
      items[activeIndex < 0 ? items.length - 1 : (activeIndex - 1 + items.length) % items.length].focus();
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      if (document.activeElement?.classList.contains('menu-item') || activeIndex >= 0) {
        event.preventDefault();
        event.stopPropagation();
        cycleMenu(event.key === 'ArrowRight' ? 1 : -1);
      }
    }
    return;
  }

  if (ccOpen && event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeControlCenter({ restoreFocus: true });
  }
}

function bindResizeAndBlur() {
  window.addEventListener('resize', () => {
    if (openMenuId) closeMenu();
    if (ccOpen) closeControlCenter();
  });
  window.addEventListener('blur', () => {
    if (openMenuId) closeMenu();
    if (ccOpen) closeControlCenter();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (openMenuId) closeMenu();
      if (ccOpen) closeControlCenter();
    }
  });
}

/* ───────────────────────────── Inicialización ───────────────────────────── */

function bindTrigger(menuId, button) {
  if (!button) return;
  triggerEls[menuId] = button;
  button.dataset.menuTrigger = menuId;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleMenu(menuId, event);
  });
  button.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse') return;
    if (!openMenuId || openMenuId === menuId) return;
    // Solo cambia de menú si hay otro abierto y el puntero no viene de un clic reciente.
    openMenu(menuId);
  });
  button.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu(menuId, { focusFirst: true });
    }
  });
}

export function initMenubar() {
  if (initialized) return;
  initialized = true;

  refs = {
    menubar: document.getElementById('menubar'),
    brand: document.getElementById('menubar-brand'),
    app: document.getElementById('menubar-app'),
    archivo: document.getElementById('menubar-file'),
    ventana: document.getElementById('menubar-window'),
    ayuda: document.getElementById('menubar-help'),
    db: document.getElementById('menubar-db'),
    control: document.getElementById('menubar-control'),
    clock: document.getElementById('menubar-clock'),
    clockDate: document.querySelector('#menubar-clock .clock-date'),
    clockTime: document.querySelector('#menubar-clock .clock-time'),
  };
  if (!refs.menubar) return;

  const dbIcon = refs.db?.querySelector('.menubar-db-icon');
  if (dbIcon) dbIcon.innerHTML = icon('database', 14);
  if (refs.control) refs.control.innerHTML = icon('controlCenter', 18);

  const overlayRoot = document.getElementById('overlay-root');
  dropdownEl = document.createElement('div');
  dropdownEl.className = 'menu-dropdown';
  dropdownEl.setAttribute('role', 'menu');
  dropdownEl.hidden = true;
  overlayRoot.appendChild(dropdownEl);

  dropdownEl.addEventListener('click', (event) => {
    const button = event.target.closest('[data-menu-index]');
    if (button) activateMenuItem(Number(button.dataset.menuIndex));
  });

  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  document.addEventListener('keydown', onDocumentKeyDown, true);
  bindResizeAndBlur();

  bindTrigger('brand', refs.brand);
  bindTrigger('app', refs.app);
  bindTrigger('archivo', refs.archivo);
  bindTrigger('ventana', refs.ventana);
  bindTrigger('ayuda', refs.ayuda);

  refs.control?.addEventListener('click', (event) => {
    event.stopPropagation();
    if (ccOpen) closeControlCenter({ restoreFocus: true });
    else openControlCenter({ focusFirst: event.detail === 0 });
  });

  refs.db?.addEventListener('click', () => openSettings('acerca'));

  buildControlCenter();
  syncAppContext();
  syncDbStatus();
  syncControlCenter();
  updateClock();
  clearInterval(clockTimer);
  clockTimer = setInterval(updateClock, 1000);

  on('windows:changed', () => {
    syncAppContext();
    if (openMenuId === 'app' || openMenuId === 'archivo' || openMenuId === 'ventana') {
      // Mantiene coherente el menú abierto si cambia el foco por otra vía.
      const openTrigger = triggerEls[openMenuId];
      openMenu(openMenuId, { focusFirst: false });
      if (openTrigger && openTrigger !== document.activeElement) {
        // No robamos el foco si el usuario está dentro del menú.
        if (!dropdownEl.contains(document.activeElement)) openTrigger.focus({ preventScroll: true });
      }
    }
  });

  on('apps:changed', () => {
    syncAppContext();
    if (openMenuId === 'app') openMenu('app', { focusFirst: false });
  });

  on('prefs:changed', () => {
    updateClock();
    syncControlCenter();
  });

  on('auth:changed', () => {
    syncControlCenter();
    if (openMenuId === 'brand' || openMenuId === 'app') openMenu(openMenuId, { focusFirst: false });
  });

  on('system:changed', () => syncDbStatus());
}

export const menubar = {
  closeAll: () => {
    closeMenu();
    closeControlCenter();
  },
};
