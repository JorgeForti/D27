import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { config } from './config.js';
import { closeDatabase, getDbState, getPool } from './db.js';
import { DatabaseUnavailableError, HttpError } from './errors.js';
import {
  getApp,
  getPreferences,
  listApps,
  resetApp,
  updateApp,
  updatePreferences,
} from './repository.js';
import { validateAppPatch, validatePreferencesPatch } from './validation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function systemInfo() {
  const db = getDbState();
  return {
    name: config.appName,
    version: config.version,
    environment: config.env,
    nodeVersion: process.version,
    serverTime: new Date().toISOString(),
    database: {
      connected: db.connected,
      engine: 'SQL Server',
      name: db.database,
      server: db.server,
      version: db.version,
      edition: db.edition,
      connectedAt: db.connectedAt,
    },
  };
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', CSP);
    next();
  });

  app.use(express.json({ limit: '32kb' }));

  // ── API ────────────────────────────────────────────────────────────────
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (req, res) => {
    // Dispara un intento de reconexión en segundo plano sin bloquear la respuesta.
    if (!getDbState().connected) getPool().catch(() => {});
    const db = getDbState();
    res.json({
      ok: db.connected,
      status: db.connected ? 'ok' : 'degraded',
      service: 'dinamic-os-api',
      version: config.version,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      database: {
        connected: db.connected,
        engine: 'SQL Server',
        name: db.database,
        server: db.server,
        version: db.version,
        edition: db.edition,
        connectedAt: db.connectedAt,
      },
    });
  });

  app.get('/api/bootstrap', async (req, res) => {
    const [preferences, apps] = await Promise.all([getPreferences(), listApps()]);
    res.json({ preferences, apps, system: systemInfo() });
  });

  app.get('/api/preferences', async (req, res) => {
    res.json(await getPreferences());
  });

  app.patch('/api/preferences', async (req, res) => {
    const patch = validatePreferencesPatch(req.body);
    res.json(await updatePreferences(patch));
  });

  app.get('/api/apps', async (req, res) => {
    res.json(await listApps());
  });

  app.get('/api/apps/:id', async (req, res) => {
    res.json(await getApp(req.params.id));
  });

  app.patch('/api/apps/:id', async (req, res) => {
    const appRow = await getApp(req.params.id);
    const patch = validateAppPatch(req.body, appRow);
    res.json(await updateApp(appRow.id, patch));
  });

  app.post('/api/apps/:id/reset', async (req, res) => {
    res.json(await resetApp(req.params.id));
  });

  app.use('/api', (req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: `Ruta de API no encontrada: ${req.method} ${req.originalUrl}` },
    });
  });

  // ── PWA: manifest y service worker ─────────────────────────────────────
  app.get('/manifest.webmanifest', (req, res) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'manifest.webmanifest'));
  });

  app.get('/sw.js', (req, res) => {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Service-Worker-Allowed', '/');
    res.sendFile(path.join(publicDir, 'sw.js'));
  });

  // ── Archivos estáticos ─────────────────────────────────────────────────
  app.use(
    express.static(publicDir, {
      index: false,
      etag: true,
      lastModified: true,
      setHeaders(res, filePath) {
        if (/\.(png|jpe?g|svg|webp|ico|woff2?)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );

  const sendIndex = (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
  };
  app.get('/', sendIndex);
  app.get('/index.html', sendIndex);

  app.use((req, res) => {
    if (req.method === 'GET' && req.accepts('html')) {
      // Cualquier ruta de interfaz desconocida vuelve al escritorio.
      return sendIndex(req, res);
    }
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Recurso no encontrado.' } });
  });

  // ── Manejo central de errores ──────────────────────────────────────────
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);

    if (error instanceof HttpError) {
      return res.status(error.status).json({
        error: { code: error.code, message: error.message, details: error.details },
      });
    }

    if (error?.type === 'entity.parse.failed') {
      return res.status(400).json({
        error: { code: 'INVALID_JSON', message: 'El cuerpo de la petición no es un JSON válido.' },
      });
    }
    if (error?.type === 'entity.too.large') {
      return res.status(413).json({
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'La petición es demasiado grande.' },
      });
    }
    if (typeof error?.status === 'number' && error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({
        error: { code: 'BAD_REQUEST', message: error.message || 'Petición no válida.' },
      });
    }

    console.error('[api] Error no controlado:', error);
    return res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Ocurrió un error inesperado en el servidor. Inténtalo de nuevo.',
      },
    });
  });

  return app;
}

/**
 * Arranca el servidor HTTP. Se exporta para poder reutilizarlo desde Electron
 * o desde las pruebas de integración.
 */
export function startServer({ port = config.port, host = config.host, silent = false } = {}) {
  const app = createApp();
  const server = http.createServer(app);

  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      const publicHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
      const url = `http://${publicHost}:${actualPort}`;
      if (!silent) {
        console.log(`\n  ◆ ${config.appName} v${config.version}`);
        console.log(`  → Escritorio:  ${url}`);
        console.log(`  → API:         ${url}/api/health\n`);
      }
      resolve({ app, server, port: actualPort, host, url });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

async function runStandalone() {
  const { server, url } = await startServer();

  // Reintento periódico de conexión con SQL Server (no bloquea el arranque).
  const reconnectTimer = setInterval(() => {
    if (!getDbState().connected) getPool().catch(() => {});
  }, 5000);
  reconnectTimer.unref();

  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    clearInterval(reconnectTimer);
    console.log(`\n[server] ${signal} recibido, cerrando…`);
    await new Promise((resolve) => server.close(resolve));
    await closeDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    console.error('[server] Promesa rechazada sin manejar:', reason);
  });
  return url;
}

const isMain =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  runStandalone().catch((error) => {
    if (error?.code === 'EADDRINUSE') {
      console.error(`[server] El puerto ${config.port} ya está en uso. Cambia PORT en tu .env.`);
    } else {
      console.error('[server] No se pudo iniciar Dinamic OS:', error);
    }
    process.exit(1);
  });
}
