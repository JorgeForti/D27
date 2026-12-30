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
import { HttpError, ValidationError } from './errors.js';
import {
  getApp,
  getPreferences,
  listApps,
  resetApp,
  updateApp,
  updatePreferences,
} from './repository.js';
import { ensureCertificates } from './tls.js';
import {
  APP_ACCESS_PERMISSIONS,
  canAccessApp,
  hasPermission,
} from './defaults.js';
import { createCompany, listCompanies } from './companies.js';
import {
  getMessageImage,
  getTodayMessages,
  getUnreadSummary,
  listConversations,
  listMessages,
  markConversationRead,
  sendMessage,
} from './charlas.js';
import { getNewsImage, listNews, publishNews } from './noticias.js';
import { createTask, getTaskSummary, listTasks, updateTask } from './tareas.js';
import { listPermissionIds, listPermissions } from './permissions.js';
import {
  authenticate,
  changeOwnPassword,
  createSession,
  createUser,
  deleteUser,
  getSessionUser,
  getUser,
  listUsers,
  revokeSession,
  updateUser,
} from './users.js';
import {
  validateAppPatch,
  validateLogin,
  validateNewCompany,
  validateNewMessage,
  validateNewsPublication,
  validateNewTask,
  validateNewUser,
  validatePasswordChange,
  validatePreferencesPatch,
  validateTaskPatch,
  validateUserPatch,
} from './validation.js';

const API_CSP = "default-src 'none'; frame-ancestors 'none'";

/** Extrae el token opaco de la cabecera «Authorization: Bearer <token>». */
function bearerToken(req) {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(String(header).trim());
  return match ? match[1] : null;
}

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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization');
      res.setHeader('Access-Control-Max-Age', '600');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Charlas admite imágenes de hasta 2 MB (unos 2,7 MB en base64): su ruta de
  // envío usa un límite propio antes del parser general del resto de la API.
  app.use('/api/charlas/messages', express.json({ limit: '4mb' }));
  // Noticias también admite imágenes de hasta 2 MB en la publicación.
  app.use('/api/noticias', express.json({ limit: '4mb' }));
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

  /** Exige una sesión válida (cabecera Authorization: Bearer <token>). */
  async function requireAuth(req, res, next) {
    const token = bearerToken(req);
    if (!token) {
      throw new HttpError(401, 'Inicia sesión para continuar.', 'UNAUTHENTICATED');
    }
    const current = await getSessionUser(token);
    if (!current) {
      throw new HttpError(401, 'Tu sesión no es válida o ha caducado. Inicia sesión de nuevo.', 'SESSION_EXPIRED');
    }
    req.auth = { token, user: current.user, session: current.session };
    next();
  }

  /** Exige un acceso (permiso) concreto; los administradores tienen todos. */
  function requirePermission(permission) {
    return (req, res, next) => {
      if (!hasPermission(req.auth?.user, permission)) {
        throw new HttpError(
          403,
          'No tienes acceso a esta función. Pídele a una persona administradora que te lo conceda.',
          'FORBIDDEN',
        );
      }
      next();
    };
  }

  /** Reservado a la administración de plataforma (cuenta sin empresa). */
  function requirePlatformAdmin(req, res, next) {
    if (!req.auth?.user?.isPlatformAdmin) {
      throw new HttpError(
        403,
        'Solo la administración de plataforma puede gestionar empresas.',
        'FORBIDDEN',
      );
    }
    next();
  }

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

  // ── Autenticación (rutas públicas) ─────────────────────────────────────
  app.post('/api/auth/login', async (req, res) => {
    const { username, password } = validateLogin(req.body);
    const user = await authenticate(username, password);
    const session = await createSession(user.id);
    const fresh = await getUser(user.id);
    res.json({ token: session.token, expiresAt: session.expiresAt, user: fresh });
  });

  app.get('/api/auth/session', async (req, res) => {
    const token = bearerToken(req);
    const current = token ? await getSessionUser(token) : null;
    if (!current) {
      res.json({ authenticated: false });
      return;
    }
    res.json({ authenticated: true, user: current.user, session: current.session });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = bearerToken(req);
    if (token) await revokeSession(token);
    res.json({ ok: true });
  });

  // ── Sesión actual ──────────────────────────────────────────────────────
  app.get('/api/auth/me', requireAuth, async (req, res) => {
    res.json({ user: req.auth.user, session: req.auth.session, permissions: await listPermissions() });
  });

  app.post('/api/auth/password', requireAuth, async (req, res) => {
    const { currentPassword, newPassword } = validatePasswordChange(req.body);
    res.json(await changeOwnPassword(req.auth.user.id, currentPassword, newPassword, req.auth.token));
  });

  // ── Escritorio (requiere sesión) ───────────────────────────────────────
  app.get('/api/bootstrap', requireAuth, async (req, res) => {
    const [preferences, apps] = await Promise.all([getPreferences(), listApps()]);
    const user = req.auth.user;
    res.json({
      preferences,
      // Cada usuario solo recibe las aplicaciones para las que tiene acceso.
      apps: apps.filter((app) => canAccessApp(user, app.id)),
      system: systemInfo(),
      user,
      permissions: await listPermissions(),
      appPermissions: APP_ACCESS_PERMISSIONS,
      session: req.auth.session,
    });
  });

  // Catálogo de accesos guardado en SQL Server (para pintar la gestión de usuarios).
  app.get('/api/permissions', requireAuth, async (req, res) => {
    res.json({ permissions: await listPermissions() });
  });

  app.get('/api/preferences', requireAuth, async (req, res) => {
    res.json(await getPreferences());
  });

  app.patch('/api/preferences', requireAuth, requirePermission('sistema.preferences'), async (req, res) => {
    const patch = validatePreferencesPatch(req.body);
    res.json(await updatePreferences(patch));
  });

  app.get('/api/apps', requireAuth, requirePermission('sistema.access'), async (req, res) => {
    res.json(await listApps());
  });

  app.get('/api/apps/:id', requireAuth, requirePermission('sistema.access'), async (req, res) => {
    res.json(await getApp(req.params.id));
  });

  app.patch('/api/apps/:id', requireAuth, requirePermission('sistema.apps'), async (req, res) => {
    const appRow = await getApp(req.params.id);
    const patch = validateAppPatch(req.body, appRow);
    res.json(await updateApp(appRow.id, patch));
  });

  app.post('/api/apps/:id/reset', requireAuth, requirePermission('sistema.apps'), async (req, res) => {
    res.json(await resetApp(req.params.id));
  });

  // ── Empresas (solo administración de plataforma) ───────────────────────
  app.get('/api/companies', requireAuth, requirePlatformAdmin, async (req, res) => {
    res.json({ companies: await listCompanies(), permissions: await listPermissions() });
  });

  app.post('/api/companies', requireAuth, requirePlatformAdmin, async (req, res) => {
    const data = validateNewCompany(req.body);
    const result = await createCompany(data);
    res.status(201).json(result);
  });

  // ── Usuarios y accesos ─────────────────────────────────────────────────
  app.get('/api/users', requireAuth, requirePermission('sistema.users'), async (req, res) => {
    const actor = req.auth.user;
    const [users, permissions, companies] = await Promise.all([
      actor.isPlatformAdmin ? listUsers() : listUsers({ companyId: actor.companyId }),
      listPermissions(),
      actor.isPlatformAdmin ? listCompanies() : Promise.resolve([]),
    ]);
    res.json({ users, permissions, companies });
  });

  app.post('/api/users', requireAuth, requirePermission('sistema.users'), async (req, res) => {
    const actor = req.auth.user;
    const validPermissions = await listPermissionIds();
    const data = validateNewUser(req.body, { validPermissions });

    if (data.isAdmin && !actor.isAdmin) {
      throw new HttpError(403, 'Solo una persona administradora puede crear cuentas administradoras.', 'FORBIDDEN');
    }
    if (data.isAdmin) data.permissions = [...validPermissions];

    if (actor.isPlatformAdmin) {
      if (!data.companyId) {
        throw new ValidationError('Selecciona la empresa a la que pertenecerá el usuario.', { field: 'companyId' });
      }
    } else {
      // La empresa administradora solo puede crear usuarios dentro de su empresa.
      data.companyId = actor.companyId;
      if (!data.isAdmin) {
        const own = new Set(actor.permissions || []);
        const extra = (data.permissions || []).filter((permission) => !own.has(permission));
        if (extra.length > 0) {
          throw new HttpError(
            403,
            'No puedes conceder accesos que tu propia cuenta no tiene.',
            'FORBIDDEN',
          );
        }
      }
    }

    res.status(201).json(await createUser(data));
  });

  app.patch('/api/users/:id', requireAuth, requirePermission('sistema.users'), async (req, res) => {
    const actor = req.auth.user;
    const target = await getUser(req.params.id);
    const validPermissions = await listPermissionIds();
    const patch = validateUserPatch(req.body, { validPermissions });

    // Aislamiento multiempresa: nadie fuera de la administración de plataforma
    // puede tocar cuentas de otra empresa ni la cuenta de plataforma.
    if (!actor.isPlatformAdmin) {
      if (target.isPlatformAdmin || target.companyId !== actor.companyId) {
        throw new HttpError(403, 'No puedes modificar usuarios de otra empresa.', 'FORBIDDEN');
      }
      if (target.id === actor.id) {
        throw new HttpError(
          403,
          'No puedes modificar tu propia cuenta desde la gestión de usuarios. Cambia tu clave desde tu cuenta.',
          'FORBIDDEN',
        );
      }
    }

    if (target.id === actor.id) {
      if (patch.password !== undefined) {
        throw new ValidationError('Para cambiar tu propia clave usa la opción «Cambiar clave» de tu cuenta.');
      }
      if (patch.isAdmin === false) {
        throw new ValidationError(
          'No puedes quitarte a ti mismo el rol de administrador. Pídeselo a otra persona administradora.',
        );
      }
      if (patch.active === false) {
        throw new ValidationError('No puedes desactivar tu propia cuenta.');
      }
    }

    if (patch.isAdmin === true && !actor.isAdmin) {
      throw new HttpError(
        403,
        'Solo una persona administradora puede otorgar el rol de administrador.',
        'FORBIDDEN',
      );
    }
    if (!actor.isAdmin && patch.permissions !== undefined) {
      const own = new Set(actor.permissions || []);
      const extra = patch.permissions.filter((permission) => !own.has(permission));
      if (extra.length > 0) {
        throw new HttpError(403, 'No puedes conceder accesos que tu propia cuenta no tiene.', 'FORBIDDEN');
      }
    }

    res.json(await updateUser(target.id, patch));
  });

  app.delete('/api/users/:id', requireAuth, requirePermission('sistema.users'), async (req, res) => {
    const actor = req.auth.user;
    const target = await getUser(req.params.id);
    if (target.id === actor.id) {
      throw new ValidationError('No puedes eliminar tu propia cuenta.');
    }
    if (!actor.isPlatformAdmin && (target.isPlatformAdmin || target.companyId !== actor.companyId)) {
      throw new HttpError(403, 'No puedes eliminar usuarios de otra empresa.', 'FORBIDDEN');
    }
    if (target.isAdmin && !actor.isAdmin) {
      throw new HttpError(403, 'Solo una persona administradora puede eliminar cuentas administradoras.', 'FORBIDDEN');
    }
    if (target.isAdmin && target.active) {
      // Nunca puede quedar una empresa (o la plataforma) sin administrador activo.
      const users =
        target.companyId === null
          ? await listUsers()
          : await listUsers({ companyId: target.companyId });
      const otherAdmins = users.filter(
        (user) =>
          user.isAdmin &&
          user.active &&
          user.id !== target.id &&
          (target.companyId === null ? user.companyId === null : user.companyId === target.companyId),
      ).length;
      if (otherAdmins === 0) {
        throw new ValidationError(
          target.companyId === null
            ? 'Debe existir al menos una cuenta administradora de plataforma activa.'
            : 'Debe existir al menos un administrador activo en la empresa. No puedes eliminar a la última cuenta administradora.',
        );
      }
    }
    res.json(await deleteUser(target.id));
  });

  // ── Charlas (mensajería interna) ───────────────────────────────────────
  app.get('/api/charlas/conversations', requireAuth, async (req, res) => {
    res.json(await listConversations(req.auth.user));
  });

  app.get('/api/charlas/unread', requireAuth, async (req, res) => {
    res.json(await getUnreadSummary(req.auth.user));
  });

  app.get('/api/charlas/today', requireAuth, async (req, res) => {
    res.json(await getTodayMessages(req.auth.user, { from: req.query.from, to: req.query.to }));
  });

  app.get('/api/charlas/conversations/:userId/messages', requireAuth, async (req, res) => {
    res.json(
      await listMessages(req.auth.user, req.params.userId, {
        afterId: req.query.afterId,
        limit: req.query.limit,
      }),
    );
  });

  app.post('/api/charlas/conversations/:userId/read', requireAuth, async (req, res) => {
    res.json(await markConversationRead(req.auth.user, req.params.userId));
  });

  app.post('/api/charlas/messages', requireAuth, async (req, res) => {
    const data = validateNewMessage(req.body);
    const result = await sendMessage(req.auth.user, data);
    res.status(201).json(result);
  });

  app.get('/api/charlas/messages/:id/image', requireAuth, async (req, res) => {
    const image = await getMessageImage(req.auth.user, req.params.id);
    res.setHeader('Content-Type', image.mimeType);
    res.setHeader('Content-Length', String(image.data.length));
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(image.fileName)}`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.end(image.data);
  });

  // ── Noticias (publicaciones de la administración de plataforma) ────────
  app.get('/api/noticias', requireAuth, async (req, res) => {
    res.json(await listNews(req.auth.user));
  });

  app.post('/api/noticias', requireAuth, async (req, res) => {
    if (!req.auth.user.isPlatformAdmin) {
      throw new HttpError(
        403,
        'Solo la administración de plataforma puede publicar noticias.',
        'FORBIDDEN',
      );
    }
    const data = validateNewsPublication(req.body);
    res.status(201).json(await publishNews(req.auth.user, data));
  });

  app.get('/api/noticias/:id/image', requireAuth, async (req, res) => {
    const image = await getNewsImage(req.auth.user, req.params.id);
    res.setHeader('Content-Type', image.mimeType);
    res.setHeader('Content-Length', String(image.data.length));
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(image.fileName)}`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.end(image.data);
  });

  // ── Tareas (lista personal de cada usuario) ────────────────────────────
  app.get('/api/tareas', requireAuth, async (req, res) => {
    res.json(await listTasks(req.auth.user));
  });

  app.get('/api/tareas/summary', requireAuth, async (req, res) => {
    res.json(await getTaskSummary(req.auth.user));
  });

  app.post('/api/tareas', requireAuth, async (req, res) => {
    const data = validateNewTask(req.body);
    res.status(201).json(await createTask(req.auth.user, data));
  });

  app.patch('/api/tareas/:id', requireAuth, async (req, res) => {
    const patch = validateTaskPatch(req.body);
    res.json(await updateTask(req.auth.user, req.params.id, patch));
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
