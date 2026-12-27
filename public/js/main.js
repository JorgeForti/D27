/**
 * Punto de entrada del cliente de Dinamic OS.
 * Arranca el estado (SQL Server), aplica preferencias e inicializa el shell:
 * ventanas, Dock, Launchpad, barra de menús, notificaciones y PWA.
 */
import { store } from './core/store.js';
import { api, ApiError } from './core/api.js';
import { emit, on } from './core/events.js';
import { initPreferences } from './core/preferences.js';
import { wm } from './core/windowManager.js';
import { initDock } from './core/dock.js';
import { initLaunchpad, launchpad } from './core/launchpad.js';
import { initMenubar, menubar } from './core/menubar.js';
import { initToasts, showToast } from './core/toast.js';
import { confirmDialog } from './core/dialogs.js';
import { initPWA } from './core/pwa.js';
import { registerApps } from './apps/index.js';

const HEALTH_INTERVAL_MS = 12000;

let bootedOnce = false;
let booted = false;
let booting = false;
let healthTimer = null;
let healthBusy = false;
let restarting = false;
let bootEls = null;

/* ───────────────────────────── Pantalla de arranque ───────────────────────────── */

function cacheBootElements() {
  const bootScreen = document.getElementById('boot-screen');
  const shell = document.getElementById('shell');
  bootEls = {
    bootScreen,
    shell,
    status: bootScreen?.querySelector('[data-boot-status]'),
    retry: bootScreen?.querySelector('[data-boot-retry]'),
  };
  bootEls.retry?.addEventListener('click', () => {
    if (!booting) bootDesktop();
  });
}

function setBootState(state, message) {
  if (!bootEls) return;
  bootEls.bootScreen.dataset.state = state;
  if (message && bootEls.status) bootEls.status.textContent = message;
  if (bootEls.retry) bootEls.retry.hidden = state !== 'error';
}

function bootErrorMessage(error) {
  if (error instanceof ApiError) {
    if (error.status === 503) {
      return 'No se pudo conectar con SQL Server. Comprueba que el servidor de base de datos esté encendido y vuelve a intentarlo.';
    }
    if (error.isNetworkError) {
      return 'No se pudo contactar con el servidor de Dinamic OS. Comprueba tu conexión y vuelve a intentarlo.';
    }
    return error.message;
  }
  return 'Ocurrió un error inesperado al iniciar el escritorio. Vuelve a intentarlo.';
}

/* ───────────────────────────── Arranque del escritorio ───────────────────────────── */

async function bootDesktop() {
  if (booting || booted) return;
  booting = true;
  setBootState('loading', 'Conectando con SQL Server…');

  try {
    const result = await store.boot();
    registerApps();

    // El shell se inicializa una sola vez; después solo se refresca el estado.
    if (!booted) {
      initPreferences();
      wm.init();
      initDock();
      initLaunchpad();
      initMenubar();
    }

    booted = true;
    bootEls.shell.hidden = false;
    document.body.classList.remove('is-booting');
    document.body.classList.add('is-ready');
    bootEls.bootScreen.hidden = true;

    requestAnimationFrame(() => wm.refit());

    if (!bootedOnce) {
      bootedOnce = true;
      attachGlobalListeners();
      launchInitialWindows(result);
      startHealthMonitor();
    }

    if (result?.offline) {
      showToast(
        'No hay conexión con el servidor. Se muestra la última configuración guardada y los cambios no se podrán guardar hasta recuperar la conexión.',
        { title: 'Modo sin conexión', kind: 'warning', duration: 6500, icon: 'database' },
      );
    }
  } catch (error) {
    console.error('[main] No se pudo iniciar el escritorio:', error);
    setBootState('error', bootErrorMessage(error));
  } finally {
    booting = false;
  }
}

function launchInitialWindows(result) {
  const params = new URLSearchParams(window.location.search);
  const requestedApp = params.get('app');
  const requestedSection = params.get('section');

  if (requestedApp) {
    const app = store.getApp(requestedApp);
    if (app) {
      wm.openApp(app.id, requestedSection ? { section: requestedSection } : undefined);
    } else {
      showToast(`No hay ninguna aplicación instalada con el identificador «${requestedApp}».`, {
        title: 'Aplicación no encontrada',
        kind: 'warning',
      });
    }
    // Consume el enlace profundo para que recargar no vuelva a abrir la app.
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch {
      /* historial no disponible */
    }
  }

  const alreadyOpen = wm.countWindows() > 0;
  if (!alreadyOpen) {
    const autoStart = store.apps.filter((app) => app.enabled && app.autoStart);
    autoStart.forEach((app) => wm.openApp(app.id));
  }

  if (result?.offline && alreadyOpen) {
    // Sin conexión y con app solicitada: nada más que hacer.
  }
}

/* ───────────────────────────── Reinicio del escritorio ───────────────────────────── */

async function handleRestartRequest() {
  if (restarting) return;
  menubar.closeAll();
  const confirmed = await confirmDialog({
    title: '¿Reiniciar el escritorio?',
    message: 'Se cerrarán todas las ventanas y se abrirán de nuevo las aplicaciones con inicio automático.',
    detail: 'Los ajustes guardados en SQL Server se conservan. Las ventanas sin guardar de otras aplicaciones se cerrarán.',
    confirmText: 'Reiniciar',
    cancelText: 'Cancelar',
    iconName: 'rotateCcw',
  });
  if (!confirmed) return;

  restarting = true;
  try {
    launchpad.close();
    menubar.closeAll();
    wm.closeAll({ immediate: true });

    if (!store.offline) {
      try {
        await store.refreshFromServer();
      } catch {
        /* Si el servidor no responde seguimos con el último estado conocido. */
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 180));
    const autoStart = store.apps.filter((app) => app.enabled && app.autoStart);
    autoStart.forEach((app) => wm.openApp(app.id));

    showToast(
      autoStart.length > 0
        ? `Se abrieron ${autoStart.length === 1 ? 'la aplicación de inicio automático' : `las ${autoStart.length} aplicaciones de inicio automático`}.`
        : 'No hay aplicaciones con inicio automático activado.',
      { title: 'Escritorio reiniciado', kind: 'success', icon: 'rotateCcw', duration: 3600 },
    );
  } finally {
    restarting = false;
  }
}

/* ───────────────────────────── Atajos de teclado ───────────────────────────── */

function onGlobalKeyDown(event) {
  if (!booted || event.defaultPrevented || event.repeat) return;
  if (!event.altKey || event.ctrlKey || event.metaKey) return;
  if (document.querySelector('#overlay-root .modal-layer')) return;
  if (launchpad.isOpen()) return;

  const activeWindow = wm.getActiveWindow();
  const activeApp = activeWindow ? store.getApp(activeWindow.appId) : null;
  let handled = true;

  switch (event.code) {
    case 'Comma':
      menubar.closeAll();
      wm.openApp('sistema');
      break;
    case 'KeyL':
      menubar.closeAll();
      launchpad.toggle();
      break;
    case 'KeyW':
      if (activeWindow) wm.closeWindow(activeWindow.id);
      else handled = false;
      break;
    case 'KeyM':
      if (activeWindow) wm.minimizeWindow(activeWindow.id);
      else handled = false;
      break;
    case 'KeyN':
      if (activeWindow && activeApp?.allowMultiple) wm.openApp(activeApp.id, { forceNew: true });
      else if (!activeWindow) handled = false;
      break;
    case 'KeyQ':
      if (activeApp) wm.closeApp(activeApp.id);
      else handled = false;
      break;
    default:
      handled = false;
  }

  if (!handled) return;
  event.preventDefault();
  event.stopPropagation();
}

/* ───────────────────────────── Vigilancia de conexión ───────────────────────────── */

function markOffline() {
  if (store.offline) return;
  store.offline = true;
  emit('system:changed', { system: store.system, offline: true });
  showToast('Se perdió la conexión con el servidor. Los cambios no se podrán guardar hasta recuperarla.', {
    title: 'Sin conexión',
    kind: 'warning',
    icon: 'database',
    duration: 5200,
  });
}

function syncDatabaseInfo(database) {
  if (!database) return;
  const current = store.system?.database || {};
  if (
    current.connected === database.connected &&
    current.version === database.version &&
    current.name === database.name &&
    current.edition === database.edition
  ) {
    return;
  }
  const wasConnected = current.connected !== false;
  store.system = {
    ...(store.system || {}),
    database: { ...current, ...database },
  };
  emit('system:changed', { system: store.system, offline: store.offline });
  return { wasConnected };
}

async function pollHealth() {
  if (!booted || healthBusy) return;
  healthBusy = true;
  try {
    const health = await api.health();

    if (store.offline) {
      // El servidor volvió: resincronizamos todo con SQL Server.
      try {
        await store.refreshFromServer();
        showToast('La conexión con el servidor se restableció. La configuración está sincronizada.', {
          title: 'De nuevo en línea',
          kind: 'success',
          icon: 'checkCircle',
          duration: 3600,
        });
      } catch {
        /* la base de datos sigue caída; el estado del sistema se actualiza abajo */
        if (health?.database) syncDatabaseInfo(health.database);
      }
      return;
    }

    if (health?.database) {
      const before = store.system?.database;
      const wasDisconnected = before?.connected === false;
      syncDatabaseInfo(health.database);
      if (wasDisconnected && health.database.connected) {
        // La base de datos volvió tras una caída: recuperamos los datos vigentes.
        try {
          await store.refreshFromServer();
        } catch {
          /* se reintentará en el siguiente ciclo */
        }
      }
    }
  } catch {
    markOffline();
  } finally {
    healthBusy = false;
  }
}

function startHealthMonitor() {
  clearInterval(healthTimer);
  healthTimer = setInterval(pollHealth, HEALTH_INTERVAL_MS);
  window.addEventListener('online', () => pollHealth());
  window.addEventListener('offline', markOffline);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pollHealth();
  });
}

/* ───────────────────────────── Listeners globales ───────────────────────────── */

function attachGlobalListeners() {
  document.addEventListener('keydown', onGlobalKeyDown);
  on('desktop:restart-request', handleRestartRequest);

  // Al abrir Launchpad o un diálogo, cierra menús y popovers abiertos.
  on('launchpad:state', ({ open }) => {
    if (open) menubar.closeAll();
  });

  // Si el foco cambia a una ventana mientras hay un menú abierto, ciérralo.
  window.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Element && event.target.closest('.window')) {
      menubar.closeAll();
    }
  });
}

/* ───────────────────────────── Inicio ───────────────────────────── */

initToasts();
cacheBootElements();
initPWA();
bootDesktop();
