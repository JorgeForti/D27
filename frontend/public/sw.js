/**
 * Service Worker de Dinamic OS.
 * - Precaché del shell completo (HTML, CSS, JS, iconos y fondos).
 * - Navegaciones: red primero, con caída al index.html en caché.
 * - Recursos estáticos: caché primero (rápido y disponible sin conexión).
 * - /config.js (URL de la API y versión): red primero, con copia en caché.
 * - La API (/api/…) vive en otro origen (backend, puerto 3000) y nunca se
 *   cachea: los datos los gestiona la app (SQL Server y bootstrap en localStorage).
 */
const VERSION = 'dinamic-os-alpha-26.1230.1058';
const CACHE = `${VERSION}-shell`;
const INDEX_KEY = '/index.html';
const CONFIG_KEY = '/config.js';

const PRECACHE = [
  '/',
  INDEX_KEY,
  '/manifest.webmanifest',
  CONFIG_KEY,

  '/css/base.css',
  '/css/shell.css',
  '/css/windows.css',
  '/css/system.css',
  '/css/charlas.css',
  '/css/noticias.css',
  '/css/tareas.css',

  '/js/main.js',
  '/js/apps/index.js',
  '/js/apps/system/index.js',
  '/js/apps/system/admin.js',
  '/js/apps/charlas/index.js',
  '/js/apps/noticias/index.js',
  '/js/apps/tareas/index.js',
  '/js/core/api.js',
  '/js/core/appRegistry.js',
  '/js/core/charlas.js',
  '/js/core/charlasWidget.js',
  '/js/core/tareas.js',
  '/js/core/constants.js',
  '/js/core/dialogs.js',
  '/js/core/dock.js',
  '/js/core/events.js',
  '/js/core/icons.js',
  '/js/core/launchpad.js',
  '/js/core/login.js',
  '/js/core/menubar.js',
  '/js/core/preferences.js',
  '/js/core/pwa.js',
  '/js/core/store.js',
  '/js/core/tasksWidget.js',
  '/js/core/toast.js',
  '/js/core/utils.js',
  '/js/core/windowManager.js',

  '/assets/icons/brand.svg',
  '/assets/icons/favicon.svg',
  '/assets/icons/favicon-64.png',
  '/assets/icons/apple-touch-icon.png',
  '/assets/icons/app-sistema.svg',
  '/assets/icons/app-charlas.svg',
  '/assets/icons/app-noticias.svg',
  '/assets/icons/app-tareas.svg',
  '/assets/icons/app-launchpad.svg',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/icon-maskable-192.png',
  '/assets/icons/icon-maskable-512.png',

  '/assets/wallpapers/sonoma.jpg',
  '/assets/wallpapers/amanecer.jpg',
  '/assets/wallpapers/bosque.jpg',
  '/assets/wallpapers/oceano.jpg',
  '/assets/wallpapers/grafito.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // `reload` evita guardar copias obsoletas de la caché HTTP del navegador.
      await cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })));
      // No llamamos a skipWaiting(): la app avisa y el usuario decide actualizar.
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith('dinamic-os-') && key !== CACHE).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isApiRequest(url) {
  return url.pathname === '/api' || url.pathname.startsWith('/api/');
}

async function handleNavigation(request, url) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && url.origin === self.location.origin) {
      // Guarda la última versión del documento para futuras navegaciones sin red.
      cache.put(INDEX_KEY, response.clone()).catch(() => {});
    }
    return response;
  } catch (error) {
    const cached =
      (await cache.match(INDEX_KEY)) ||
      (await cache.match('/')) ||
      (await caches.match(INDEX_KEY));
    if (cached) return cached;
    throw error;
  }
}

function offlineConfigResponse() {
  // Último recurso sin red y sin caché: misma derivación que hace el servidor.
  const hostname = self.location.hostname.replace(/^\[|\]$/g, '');
  const host = hostname.includes(':') ? `[${hostname}]` : hostname;
  const apiBase = `${self.location.protocol}//${host}:3000/api`;
  const body = `window.__DINAMIC_CONFIG__ = Object.freeze(${JSON.stringify({ apiBase })});\n`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function handleConfig(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(CONFIG_KEY, response.clone()).catch(() => {});
    return response;
  } catch {
    const cached = await cache.match(CONFIG_KEY);
    return cached || offlineConfigResponse();
  }
}

async function handleAsset(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: false });
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (error) {
    // Imágenes de apps inexistentes: mejor un icono de marca que un hueco roto.
    if (request.destination === 'image') {
      const fallback = await cache.match('/assets/icons/brand.svg');
      if (fallback) return fallback;
    }
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isApiRequest(url)) return;
  if (url.pathname === '/sw.js') return;

  if (url.pathname === CONFIG_KEY) {
    event.respondWith(handleConfig(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request, url));
    return;
  }

  event.respondWith(handleAsset(request));
});
