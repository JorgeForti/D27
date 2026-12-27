import { emit } from './events.js';
import { showToast } from './toast.js';

let deferredPrompt = null;
let registration = null;
let initialized = false;
let refreshing = false;
let promptedWorker = null;

export function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.navigator.standalone === true
  );
}

function getState() {
  return {
    supported: 'serviceWorker' in navigator,
    registered: Boolean(registration),
    controlled: Boolean(navigator.serviceWorker?.controller),
    updateWaiting: Boolean(registration?.waiting),
    standalone: isStandalone(),
    canInstall: Boolean(deferredPrompt),
  };
}

function notifyState() {
  emit('pwa:state', getState());
}

function promptUpdate(reg) {
  if (!reg?.waiting || promptedWorker === reg.waiting) return;
  promptedWorker = reg.waiting;
  showToast('Ya puedes actualizar Dinamic OS. Se recargará el escritorio para aplicar la nueva versión.', {
    title: 'Nueva versión disponible',
    kind: 'info',
    icon: 'refresh',
    duration: 15000,
    action: {
      label: 'Actualizar',
      onClick: () => {
        refreshing = true;
        reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
      },
    },
  });
}

function watchInstalling(reg) {
  const installing = reg.installing;
  if (!installing) return;
  installing.addEventListener('statechange', () => {
    if (installing.state === 'installed' && navigator.serviceWorker.controller) {
      promptUpdate(reg);
      notifyState();
    }
  });
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    notifyState();
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    registration = reg;

    if (reg.waiting) promptUpdate(reg);
    if (reg.installing) watchInstalling(reg);
    reg.addEventListener('updatefound', () => watchInstalling(reg));

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) {
        refreshing = false;
        window.location.reload();
        return;
      }
      notifyState();
    });

    notifyState();
  } catch (error) {
    console.warn('[pwa] No se pudo registrar el service worker:', error);
    notifyState();
  }
}

export function initPWA() {
  if (initialized) return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    // Guardamos el evento para lanzar el diálogo nativo desde el menú o SISTEMA.
    event.preventDefault();
    deferredPrompt = event;
    notifyState();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notifyState();
    showToast('Dinamic OS se instaló correctamente. Ya puedes abrirlo como una aplicación independiente.', {
      title: 'Aplicación instalada',
      kind: 'success',
    });
  });

  notifyState();

  if (document.readyState === 'complete') {
    registerServiceWorker();
  } else {
    window.addEventListener('load', registerServiceWorker, { once: true });
  }
}

/** Lanza el diálogo nativo de instalación (si el navegador lo permite). */
async function promptInstall() {
  if (!deferredPrompt) return { outcome: 'unavailable' };
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  promptEvent.prompt();
  let choice = { outcome: 'dismissed' };
  try {
    choice = await promptEvent.userChoice;
  } catch {
    /* el usuario cerró el diálogo */
  }
  notifyState();
  return choice;
}

/** Fuerza una comprobación de actualizaciones del service worker. */
async function checkForUpdates() {
  if (!('serviceWorker' in navigator)) return { status: 'unsupported' };
  try {
    const reg = registration || (await navigator.serviceWorker.getRegistration('/'));
    if (!reg) return { status: 'unsupported' };
    registration = reg;
    await reg.update();
    if (reg.waiting) {
      promptUpdate(reg);
      return { status: 'available' };
    }
    if (reg.installing) return { status: 'downloading' };
    return { status: 'current' };
  } catch {
    return { status: 'error' };
  }
}

export const pwa = {
  getState,
  promptInstall,
  checkForUpdates,
  isStandalone,
};
