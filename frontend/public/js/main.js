/**
 * Punto de entrada del cliente de Dinamic OS.
 * Arranca la sesión (SQL Server + autenticación), aplica preferencias e
 * inicializa el shell: ventanas, Dock, Launchpad, barra de menús,
 * notificaciones y PWA.
 *
 * Flujo de acceso:
 *   1. Al cargar se intenta `GET /api/bootstrap` con el token guardado.
 *   2. Sin token (o con token caducado) se muestra la pantalla de acceso.
 *   3. Tras iniciar sesión se arranca el escritorio con los datos del usuario.
 *   4. Si el servidor invalida la sesión (401), se cierran las ventanas y se
 *      vuelve a la pantalla de acceso con un aviso.
 */
import { store } from './core/store.js';
import {
  api,
  ApiError,
  clearSession,
  getSessionToken,
  onUnauthorized,
  setSession,
} from './core/api.js';
import { emit, on } from './core/events.js';
import { initPreferences } from './core/preferences.js';
import { wm } from './core/windowManager.js';
import { initDock } from './core/dock.js';
import { initLaunchpad, launchpad } from './core/launchpad.js';
import { initMenubar, menubar } from './core/menubar.js';
import { initToasts, showToast } from './core/toast.js';
import { confirmDialog } from './core/dialogs.js';
import { initPWA } from './core/pwa.js';
import { hideLogin, initLogin, showLogin } from './core/login.js';
import { registerApps } from './apps/index.js';
import { refreshCharlasUnread, startCharlasMonitor, stopCharlasMonitor } from './core/charlas.js';
import { refreshTareasSummary, startTareasMonitor, stopTareasMonitor } from './core/tareas.js';
import { initTasksWidget } from './core/tasksWidget.js';
import { initCharlasWidget } from './core/charlasWidget.js';

const HEALTH_INTERVAL_MS = 12000;

let listenersAttached = false;
let shellInitialized = false;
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
  bootEls.bootScreen.hidden = false;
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

/* ───────────────────────────── Entrar y salir del escritorio ───────────────────────────── */

async function bootDesktop() {
  if (booting || booted) return;
  booting = true;
  setBootState('loading', 'Conectando con SQL Server…');

  try {
    const result = await store.boot();
    registerApps();

    // El shell se inicializa una sola vez por carga de página; después de
    // cerrar sesión solo se refresca el estado con los datos del nuevo usuario.
    if (!shellInitialized) {
      initPreferences();
      wm.init();
      initDock();
      initLaunchpad();
      initMenubar();
      initTasksWidget();
      initCharlasWidget();
      shellInitialized = true;
    }

    booted = true;
    bootEls.shell.hidden = false;
    document.body.classList.remove('is-booting', 'is-login');
    document.body.classList.add('is-ready');
    bootEls.bootScreen.hidden = true;
    hideLogin();

    requestAnimationFrame(() => wm.refit());

    if (!listenersAttached) {
      listenersAttached = true;
      attachGlobalListeners();
    }
    launchInitialWindows(result);
    startHealthMonitor();
    startCharlasMonitor();
    startTareasMonitor();

    if (result?.offline) {
      showToast(
        'No hay conexión con el servidor. Se muestra la última configuración guardada y los cambios no se podrán guardar hasta recuperar la conexión.',
        { title: 'Modo sin conexión', kind: 'warning', duration: 6500, icon: 'database' },
      );
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      // Token ausente, caducado o revocado: a la pantalla de acceso.
      const lastUsername = store.user?.username || '';
      clearSession();
      store.clear();
      bootEls.bootScreen.hidden = true;
      document.body.classList.remove('is-booting', 'is-ready');
      showLogin({
        notice:
          error.code === 'SESSION_EXPIRED'
            ? 'Tu sesión ha caducado. Vuelve a iniciar sesión.'
            : '',
        tone: 'warning',
        username: lastUsername,
      });
      return;
    }
    if (error instanceof ApiError && error.isNetworkError && !getSessionToken()) {
      // Sin red y sin sesión guardada: se pide acceso y el error se explica al intentar entrar.
      bootEls.bootScreen.hidden = true;
      document.body.classList.remove('is-booting', 'is-ready');
      showLogin({
        notice: 'No se pudo conectar con el servidor de Dinamic OS. Comprueba tu conexión e inténtalo de nuevo.',
        tone: 'warning',
      });
      return;
    }
    console.error('[main] No se pudo iniciar el escritorio:', error);
    setBootState('error', bootErrorMessage(error));
  } finally {
    booting = false;
  }
}

/** Cierra la sesión local y vuelve a la pantalla de acceso. */
function leaveDesktop({ notice = '', tone = 'info', username = '' } = {}) {
  clearSession();
  launchpad.close();
  menubar.closeAll();
  wm.closeAll({ immediate: true });
  document.querySelectorAll('#overlay-root .modal-layer').forEach((node) => node.remove());
  store.clear();
  stopHealthMonitor();
  stopCharlasMonitor();
  stopTareasMonitor();
  booted = false;
  document.body.classList.remove('is-ready');
  if (bootEls?.shell) bootEls.shell.hidden = true;
  if (bootEls?.bootScreen) bootEls.bootScreen.hidden = true;
  showLogin({ notice, tone, username });
}

async function handleLogin({ username, password }) {
  const auth = await api.login(username, password);
  setSession({ token: auth.token, expiresAt: auth.expiresAt });
  // Cada sesión empieza con el estado y la caché local limpios.
  store.clear();
  hideLogin();
  await bootDesktop();
}

async function handleLogoutRequest() {
  if (!booted || restarting) return;
  menubar.closeAll();
  const username = store.user?.username || '';
  const displayName = store.user?.displayName || 'tu cuenta';
  const confirmed = await confirmDialog({
    title: '¿Cerrar sesión?',
    message: 'Se cerrarán todas las ventanas abiertas y volverás a la pantalla de acceso.',
    detail: `La sesión de ${displayName} se cerrará en este dispositivo. Los ajustes guardados en SQL Server se conservan.`,
    confirmText: 'Cerrar sesión',
    cancelText: 'Cancelar',
    iconName: 'power',
  });
  if (!confirmed) return;

  try {
    await api.logout();
  } catch {
    /* Aunque la red falle, la sesión local se cierra igualmente. */
  }
  leaveDesktop({ notice: 'Sesión cerrada correctamente.', tone: 'success', username });
}

function handleUnauthorized(info) {
  if (!booted) return;
  leaveDesktop({
    notice:
      info?.code === 'SESSION_EXPIRED'
        ? 'Tu sesión ha caducado o se cerró en otro lugar. Vuelve a iniciar sesión.'
        : 'Necesitas iniciar sesión de nuevo para continuar.',
    tone: 'warning',
    username: store.user?.username || '',
  });
}

function launchInitialWindows(result) {
  const params = new URLSearchParams(window.location.search);
  const requestedApp = params.get('app');
  const requestedSection = params.get('section');

  if (requestedApp) {
    const app = store.getApp(requestedApp);
    if (app) {
      wm.openApp(app.id, requestedSection ? { section: requestedSection } : undefined);
    } else if (!store.canAccessApp(requestedApp)) {
      showToast('Tu cuenta no tiene acceso a esa aplicación. Pide acceso a una persona administradora.', {
        title: 'Acceso restringido',
        kind: 'warning',
      });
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
  if (restarting || !booted) return;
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
    if (!booted) return; // La sesión caducó durante el reinicio.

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
  if (store.offline || !booted) return;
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
        if (!booted) return;
        refreshCharlasUnread();
        refreshTareasSummary();
        showToast('La conexión con el servidor se restableció. La configuración está sincronizada.', {
          title: 'De nuevo en línea',
          kind: 'success',
          icon: 'checkCircle',
          duration: 3600,
        });
      } catch (error) {
        // Si la sesión ya no es válida, el manejador global de 401 devuelve al acceso.
        if (error instanceof ApiError && error.status === 401) return;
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
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) return;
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
}

function stopHealthMonitor() {
  clearInterval(healthTimer);
  healthTimer = null;
  healthBusy = false;
}

let networkListenersAttached = false;
function attachNetworkListeners() {
  if (networkListenersAttached) return;
  networkListenersAttached = true;
  window.addEventListener('online', () => pollHealth());
  window.addEventListener('offline', markOffline);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pollHealth();
  });
}

/* ───────────────────────────── Listeners globales ───────────────────────────── */

function attachGlobalListeners() {
  document.addEventListener('keydown', onGlobalKeyDown);
  attachNetworkListeners();
  on('desktop:restart-request', handleRestartRequest);
  on('auth:logout-request', handleLogoutRequest);
  on('auth:password-changed', ({ message } = {}) => {
    if (booted) {
      showToast(message || 'Tu clave de acceso se actualizó correctamente.', {
        title: 'Clave actualizada',
        kind: 'success',
        icon: 'key',
        duration: 4200,
      });
    }
  });

  // Al abrir Launchpad o un diálogo, cierra menús y popovers abiertos.
  on('launchpad:state', ({ open }) => {
    if (open) menubar.closeAll();
  });

  // Abrir una conversación concreta desde una notificación de Charlas.
  on('charlas:open', ({ userId } = {}) => {
    if (!booted) return;
    menubar.closeAll();
    wm.openApp('charlas');
    if (userId) setTimeout(() => emit('charlas:focus', { userId }), 0);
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
initLogin({ onLogin: handleLogin });
onUnauthorized(handleUnauthorized);
bootDesktop();
