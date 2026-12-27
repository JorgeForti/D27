/**
 * Servidor del frontend de Dinamic OS.
 *
 * Módulo independiente del backend (puerto 8080 por defecto, HTTP o HTTPS).
 * Sirve el escritorio (HTML, CSS, JS, iconos, fondos), el manifest y el
 * service worker de la PWA. En `/config.js` publica la configuración de
 * runtime del cliente: la URL de la API (módulo backend) y la versión.
 */
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { config } from './config.js';
import { ensureCertificates } from './tls.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function requestProtocol(req) {
  const forwarded = req.headers['x-forwarded-proto'];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (value) return String(value).split(',')[0].trim().toLowerCase() === 'https' ? 'https' : 'http';
  return req.socket.encrypted ? 'https' : 'http';
}

/**
 * URL de la API para esta petición. Si hay API_URL se usa tal cual; si no, se
 * deriva del host con el que el navegador está cargando el escritorio
 * (localhost, 127.0.0.1, una IP de la red local…) y del puerto del backend.
 */
function deriveApiBase(req, backendPort) {
  const proto = requestProtocol(req);
  const hostHeader = req.headers.host || 'localhost';
  let hostname = 'localhost';
  try {
    hostname = new URL(`${proto}://${hostHeader}`).hostname;
  } catch {
    /* Host poco habitual: se usa localhost */
  }
  const omitPort = (proto === 'https' && backendPort === 443) || (proto === 'http' && backendPort === 80);
  return `${proto}://${hostname}${omitPort ? '' : `:${backendPort}`}/api`;
}

function buildCsp(apiBase) {
  let connectSrc = "'self'";
  if (/^https?:\/\//i.test(apiBase)) {
    try {
      connectSrc += ` ${new URL(apiBase).origin}`;
    } catch {
      /* API_URL inválida: solo se permite el propio origen */
    }
  }
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${connectSrc}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function createApp({
  apiUrl = config.apiUrl,
  backendPort = config.backendPort,
  version = config.version,
  publicDir = config.publicDir,
} = {}) {
  const fixedApiUrl = apiUrl ? String(apiUrl).trim().replace(/\/+$/, '') : null;
  const app = express();
  app.disable('x-powered-by');

  // Cabeceras de seguridad, CSP (con la API permitida en connect-src) y config por petición.
  app.use((req, res, next) => {
    const apiBase = fixedApiUrl || deriveApiBase(req, backendPort);
    res.locals.apiBase = apiBase;

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', buildCsp(apiBase));
    next();
  });

  // Configuración de runtime del cliente: URL de la API y versión del producto.
  app.get('/config.js', (req, res) => {
    const payload = { apiBase: res.locals.apiBase, version };
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(
      `/* Generado por el servidor del frontend de Dinamic OS. */\n` +
        `window.__DINAMIC_CONFIG__ = Object.freeze(${JSON.stringify(payload)});\n`,
    );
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

  // ── Archivos estáticos del escritorio ──────────────────────────────────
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
      // Cualquier ruta de interfaz desconocida vuelve al escritorio (enlaces profundos, PWA).
      return sendIndex(req, res);
    }
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Recurso no encontrado.' } });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    console.error('[frontend] Error no controlado:', error);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'No se pudo servir el recurso solicitado.' },
    });
  });

  return app;
}

/**
 * Arranca el servidor del frontend (HTTP o HTTPS).
 * Se exporta para reutilizarlo desde Electron, el lanzador raíz y las pruebas.
 */
export async function startServer({
  port = config.port,
  host = config.host,
  https: useHttps = config.https,
  silent = false,
  tls = config.tls,
  apiUrl = config.apiUrl,
  backendPort = config.backendPort,
  version = config.version,
  publicDir = config.publicDir,
} = {}) {
  const app = createApp({ apiUrl, backendPort, version, publicDir });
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
        console.log(`\n  ◆ ${config.appName} · ${version}`);
        console.log(`  → Frontend (escritorio):  ${url}${useHttps ? '  (HTTPS)' : ''}`);
        console.log(
          `  → API:                    ${apiUrl || `derivada del host de la petición → puerto ${backendPort}`}\n`,
        );
      }
      resolve({ app, server, port: actualPort, host, url, protocol, https: useHttps, version });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

const isMain =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  startServer().catch((error) => {
    if (error?.code === 'EADDRINUSE') {
      console.error(`[frontend] El puerto ${config.port} ya está en uso. Cambia PORT en frontend/.env.`);
    } else {
      console.error('[frontend] No se pudo iniciar el servidor del frontend:', error);
    }
    process.exit(1);
  });
}
