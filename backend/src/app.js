/**
 * Backend de Dinamic OS: API REST (Express 5) + SQL Server.
 *
 * Módulo independiente del frontend. Escucha por defecto en el puerto 3000,
 * admite HTTP y HTTPS (con certificado local autofirmado si no se aporta uno)
 * y solo atiende /api/… más una ruta raíz informativa. El escritorio (HTML,
 * CSS, JS y PWA) lo sirve el módulo frontend en su propio puerto.
 */
import http from 'node:http';
import https from 'node:https';
import express from 'express';
import { config } from './config.js';
import { getDbState, getPool } from './db.js';
import { HttpError } from './errors.js';
import {
  getApp,
  getPreferences,
  listApps,
  resetApp,
  updateApp,
  updatePreferences,
} from './repository.js';
import { ensureCertificates } from './tls.js';
import { validateAppPatch, validatePreferencesPatch } from './validation.js';

const API_CSP = "default-src 'none'; frame-ancestors 'none'";

function isLocalOrigin(origin) {
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname);
  } catch {
    return false;
  }
}

/** Construye el predicado que decide si un origen puede llamar a la API. */
export function createOriginMatcher({ origins = [], allowLocalhost = false } = {}) {
  const explicit = new Set(origins);
  return (origin) => Boolean(origin) && (explicit.has(origin) || (allowLocalhost && isLocalOrigin(origin)));
}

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

export function createApp({ cors = config.cors, frontendUrl = config.frontendUrl } = {}) {
  const app = express();
  const originAllowed = createOriginMatcher(cors);

  app.disable('x-powered-by');

  // ── Seguridad, CORS y preflight ────────────────────────────────────────
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', API_CSP);

    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Vary', 'Origin');
      if (!originAllowed(origin)) {
        res.status(403).json({
          error: {
            code: 'CORS_FORBIDDEN',
            message: 'Origen no permitido por la política CORS del servidor.',
          },
        });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
      res.setHeader('Access-Control-Max-Age', '600');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '32kb' }));

  // ── Información del servicio en la raíz ────────────────────────────────
  app.get('/', (req, res) => {
    const db = getDbState();
    res.json({
      service: 'dinamic-os-backend',
      name: config.appName,
      version: config.version,
      description: 'API de Dinamic OS. El escritorio se sirve desde el módulo frontend.',
      frontend: frontendUrl,
      api: '/api',
      health: '/api/health',
      database: { connected: db.connected, engine: 'SQL Server', name: db.database },
    });
  });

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
      service: 'dinamic-os-backend',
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

  // El backend no sirve el escritorio: cualquier otra ruta es 404 JSON.
  app.use((req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'Recurso no encontrado. El escritorio se sirve desde el módulo frontend.' },
    });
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
 * Arranca el servidor HTTP o HTTPS del backend.
 * Se exporta para reutilizarlo desde Electron, desde el lanzador raíz y desde
 * las pruebas de integración (con `port: 0` el sistema asigna un puerto libre).
 */
export async function startServer({
  port = config.port,
  host = config.host,
  https: useHttps = config.https,
  silent = false,
  tls = config.tls,
  cors = config.cors,
  frontendUrl = config.frontendUrl,
} = {}) {
  const app = createApp({ cors, frontendUrl });
  let server;

  if (useHttps) {
    const certs = await ensureCertificates({
      certPath: tls.certPath,
      keyPath: tls.keyPath,
      caCertPath: tls.caCertPath,
      caKeyPath: tls.caKeyPath,
      force: Boolean(tls.force),
      log: silent ? () => {} : (message) => console.log(message),
    });
    server = https.createServer({ key: certs.key, cert: certs.cert }, app);
  } else {
    server = http.createServer(app);
  }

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
      const protocol = useHttps ? 'https' : 'http';
      const url = `${protocol}://${publicHost}:${actualPort}`;
      if (!silent) {
        console.log(`\n  ◆ ${config.appName} · ${config.version}`);
        console.log(`  → Backend (API):  ${url}${useHttps ? '  (HTTPS)' : ''}`);
        console.log(`  → Frontend:       ${frontendUrl}`);
        console.log(`  → Salud:          ${url}/api/health\n`);
      }
      resolve({ app, server, port: actualPort, host, url, protocol, https: useHttps, version: config.version });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}
