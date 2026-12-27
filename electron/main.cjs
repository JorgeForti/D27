/**
 * Dinamic OS · proceso principal de Electron.
 *
 * Arranca el mismo servidor Express + SQL Server que usa la PWA en un puerto
 * local libre (127.0.0.1) y abre el escritorio en una ventana nativa. Así la
 * versión de escritorio y la web comparten el 100 % del código.
 *
 * Uso:
 *   npm run desktop:install   (una sola vez, descarga Electron)
 *   npm run desktop
 *
 * Notas:
 * - Es un prototipo de integración: no incluye empaquetado (electron-builder).
 * - El renderer se ejecuta aislado (sin Node) y solo puede navegar al servidor
 *   local; los enlaces externos se abren en el navegador del sistema.
 */
'use strict';

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, dialog, shell } = require('electron');

const isDev = !app.isPackaged;
const ROOT = path.resolve(__dirname, '..');
const SERVER_ENTRY = pathToFileURL(path.join(ROOT, 'server', 'app.js')).href;

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {import('node:http').Server | null} */
let httpServer = null;
/** @type {NodeJS.Timeout | null} */
let reconnectTimer = null;
/** @type {(typeof import('../server/db.js')) | null} */
let dbModule = null;
let cleanedUp = false;
let cleaningUp = false;

if (!app.requestSingleInstanceLock()) {
  // Ya hay una instancia abierta: esta se cierra y la existente se enfoca.
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(boot).catch(handleBootError);
}

async function boot() {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.dinamic.os');
  }

  // El servidor y la base de datos se cargan como ESM (el resto del proyecto).
  const { startServer } = await import(SERVER_ENTRY);
  dbModule = await import(pathToFileURL(path.join(ROOT, 'server', 'db.js')).href);

  // Puerto 0 = puerto libre asignado por el sistema; solo escucha en localhost.
  const started = await startServer({ port: 0, host: '127.0.0.1', silent: true });
  httpServer = started.server;

  // Si SQL Server no está disponible al abrir, se reintenta cada 5 s en segundo plano.
  reconnectTimer = setInterval(() => {
    if (!dbModule.getDbState().connected) dbModule.getPool().catch(() => {});
  }, 5000);
  reconnectTimer.unref();

  createWindow(started.url);
}

function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Dinamic OS',
    backgroundColor: '#0d1018',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: isDev,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  // La ventana solo puede navegar al servidor local embebido.
  const allowedOrigin = new URL(url).origin;
  mainWindow.webContents.on('will-navigate', (event, target) => {
    try {
      if (new URL(target).origin === allowedOrigin) return;
    } catch {
      /* URL no válida: se bloquea */
    }
    event.preventDefault();
    if (/^https?:\/\//i.test(target)) shell.openExternal(target).catch(() => {});
  });

  // Los enlaces con target="_blank" se abren fuera de la app.
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target)) shell.openExternal(target).catch(() => {});
    return { action: 'deny' };
  });

  // Sin recarga por teclado (F5, Ctrl+R o Cmd+R) en producción.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (!isDev && (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r'))) {
      event.preventDefault();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(url);

  if (isDev) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }
}

function handleBootError(error) {
  console.error('[electron] No se pudo iniciar Dinamic OS:', error);
  dialog.showErrorBox(
    'Dinamic OS',
    `No se pudo iniciar el servidor local de Dinamic OS.\n\n${error?.message || String(error)}`,
  );
  app.exit(1);
}

async function cleanup() {
  if (cleanedUp || cleaningUp) return;
  cleaningUp = true;
  if (reconnectTimer) {
    clearInterval(reconnectTimer);
    reconnectTimer = null;
  }
  if (httpServer) {
    const server = httpServer;
    httpServer = null;
    await new Promise((resolve) => server.close(resolve));
  }
  if (dbModule) {
    await dbModule.closeDatabase().catch(() => {});
  }
  cleanedUp = true;
}

// Una sola ventana: al cerrarla se cierra la app (y con ella el servidor local).
app.on('window-all-closed', () => {
  app.quit();
});

// Antes de salir, cerramos el servidor HTTP y el pool de SQL Server con calma.
app.on('before-quit', (event) => {
  if (cleanedUp) return;
  event.preventDefault();
  cleanup()
    .catch(() => {})
    .finally(() => {
      app.quit();
    });
});

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});
