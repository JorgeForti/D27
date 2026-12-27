import { WALLPAPERS } from './constants.js';
import { on } from './events.js';
import { store } from './store.js';

const THEME_COLORS = { dark: '#0a0c18', light: '#e8edf6' };
const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');

let wallpaperA = null;
let wallpaperB = null;
let currentWallpaper = null;
let swapTimer = null;
let fadeToken = 0;
let initialized = false;

function resolvedTheme(appearance) {
  if (appearance === 'dark' || appearance === 'light') return appearance;
  return darkModeQuery.matches ? 'dark' : 'light';
}

function applyTheme(appearance) {
  const theme = resolvedTheme(appearance);
  const root = document.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[theme]);
}

function finishWallpaperSwap(id) {
  if (currentWallpaper !== id) {
    swapTimer = setTimeout(() => finishWallpaperSwap(currentWallpaper), 760);
    return;
  }
  swapTimer = null;
  wallpaperA.dataset.wallpaper = id;
  wallpaperB.classList.add('no-transition');
  wallpaperB.classList.remove('is-front');
  wallpaperB.dataset.wallpaper = id;
  // Forzar un reflow para que el siguiente cambio sí pueda animarse.
  void wallpaperB.offsetWidth;
  wallpaperB.classList.remove('no-transition');
}

function setWallpaper(id, { animate = true } = {}) {
  if (!wallpaperA || !wallpaperB) return;
  if (currentWallpaper === id && !swapTimer) return;

  const reduceMotion = store.prefs?.reduceMotion === true;
  if (!animate || reduceMotion) {
    clearTimeout(swapTimer);
    swapTimer = null;
    currentWallpaper = id;
    wallpaperA.dataset.wallpaper = id;
    wallpaperB.dataset.wallpaper = id;
    wallpaperB.classList.add('no-transition');
    wallpaperB.classList.remove('is-front');
    void wallpaperB.offsetWidth;
    wallpaperB.classList.remove('no-transition');
    return;
  }

  // Si ya hay una transición en curso, solo redirigimos el destino.
  if (swapTimer) {
    currentWallpaper = id;
    wallpaperB.dataset.wallpaper = id;
    clearTimeout(swapTimer);
    swapTimer = setTimeout(() => finishWallpaperSwap(id), 760);
    return;
  }

  currentWallpaper = id;
  // Coloca el nuevo fondo en la capa superior (opacidad 0) y fondea a 1.
  wallpaperB.classList.add('no-transition');
  wallpaperB.classList.remove('is-front');
  wallpaperB.dataset.wallpaper = id;
  void wallpaperB.offsetWidth;
  wallpaperB.classList.remove('no-transition');
  wallpaperB.classList.add('is-front');
  swapTimer = setTimeout(() => finishWallpaperSwap(id), 760);
}

function applyPreferences(preferences, { keys = null, animate = true } = {}) {
  if (!preferences) return;
  const all = keys === null;
  const has = (key) => all || keys.includes(key);

  if (has('appearance')) applyTheme(preferences.appearance);
  if (has('accent')) document.documentElement.dataset.accent = preferences.accent;
  if (has('wallpaper')) setWallpaper(preferences.wallpaper, { animate });

  const body = document.body;
  if (has('dockSize')) body.dataset.dockSize = preferences.dockSize;
  if (has('dockPosition')) body.dataset.dockPosition = preferences.dockPosition;
  if (has('dockMagnify')) body.dataset.dockMagnify = preferences.dockMagnify ? 'on' : 'off';
  if (has('dockAutoHide')) body.dataset.dockAutohide = preferences.dockAutoHide ? 'on' : 'off';
  if (has('reduceMotion')) body.classList.toggle('reduce-motion', preferences.reduceMotion === true);
  if (has('reduceTransparency')) {
    body.classList.toggle('reduce-transparency', preferences.reduceTransparency === true);
  }
}

function registerWallpapers() {
  for (const { id } of WALLPAPERS) {
    const img = new Image();
    img.src = `/assets/wallpapers/${id}.jpg`;
  }
  // Evita que un clic en el siguiente fondo durante la carga muestre un hueco.
  const preload = document.createElement('link');
  preload.rel = 'preload';
  preload.as = 'image';
  preload.href = `/assets/wallpapers/${store.prefs.wallpaper}.jpg`;
  document.head.appendChild(preload);
}

export function initPreferences() {
  if (initialized) return;
  initialized = true;

  wallpaperA = document.getElementById('wallpaper-a');
  wallpaperB = document.getElementById('wallpaper-b');

  const initial = store.prefs;
  if (wallpaperA && wallpaperB) {
    wallpaperA.dataset.wallpaper = initial.wallpaper;
    wallpaperB.dataset.wallpaper = initial.wallpaper;
    currentWallpaper = initial.wallpaper;
  }
  applyPreferences(initial, { animate: false });
  registerWallpapers();

  on('prefs:changed', ({ preferences, keys, source }) => {
    applyPreferences(preferences, { keys, animate: source !== 'rollback' });
  });

  // Si el tema está en «Automático», sigue los cambios del sistema operativo.
  const onSystemThemeChange = () => {
    if (store.prefs?.appearance === 'auto') applyTheme('auto');
  };
  if (typeof darkModeQuery.addEventListener === 'function') {
    darkModeQuery.addEventListener('change', onSystemThemeChange);
  } else {
    darkModeQuery.addListener(onSystemThemeChange);
  }
}

export { fadeToken };
