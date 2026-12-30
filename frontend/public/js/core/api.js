/**
 * Cliente HTTP para la API de Dinamic OS.
 *
 * El escritorio (módulo frontend, puerto 8080) y la API (módulo backend,
 * puerto 3000) son dos orígenes distintos. La URL base de la API llega en
 * `/config.js` (generado por el servidor del frontend, que conoce el host con
 * el que se está cargando la página y el protocolo HTTP/HTTPS). Si ese archivo
 * no estuviera disponible (p. ej. una carga sin red muy antigua), se deriva
 * del host actual usando el puerto 3000 como valor por defecto.
 *
 * La sesión viaja como token opaco en `Authorization: Bearer <token>`. El
 * token se guarda en localStorage para conservar la sesión al recargar; si el
 * servidor responde 401 a una petición autenticada se avisa al escritorio
 * (handler registrado con `onUnauthorized`) para volver a la pantalla de acceso.
 */

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'UNKNOWN', details = undefined, cause = undefined } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.cause = cause;
  }

  /** true cuando el problema es de red / servidor inaccesible (no una respuesta HTTP). */
  get isNetworkError() {
    return this.status === 0;
  }
}

const REQUEST_TIMEOUT_MS = 20000;
const DEFAULT_BACKEND_PORT = 3000;
const SESSION_KEY = 'dinamic.os.session.v1';

function fallbackApiBase() {
  const { protocol } = window.location;
  const hostname = window.location.hostname.replace(/^\[|\]$/g, '');
  const host = hostname.includes(':') ? `[${hostname}]` : hostname;
  return `${protocol}//${host}:${DEFAULT_BACKEND_PORT}/api`;
}

/** URL base absoluta de la API, sin barra final. */
export const API_BASE = String(window.__DINAMIC_CONFIG__?.apiBase || fallbackApiBase()).replace(/\/+$/, '');

/** Convierte una ruta de la API («/health», «/apps/sistema»…) en URL absoluta. */
export function apiUrl(path) {
  const suffix = String(path || '').startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${suffix}`;
}

/* ───────────────────────────── Sesión (token) ───────────────────────────── */

function readStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.token !== 'string' || !parsed.token) return null;
    return { token: parsed.token, expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : null };
  } catch {
    return null;
  }
}

let session = readStoredSession();
let unauthorizedHandler = null;

function persistSession() {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* almacenamiento bloqueado: la sesión dura lo que la pestaña */
  }
}

export function getSessionToken() {
  return session?.token || null;
}

export function getSessionInfo() {
  return session ? { ...session } : null;
}

/** Guarda el token de sesión devuelto por /api/auth/login. */
export function setSession(next) {
  session = next?.token ? { token: next.token, expiresAt: next.expiresAt || null } : null;
  persistSession();
}

/** Olvida la sesión local (tras cerrar sesión o si el servidor la rechaza). */
export function clearSession() {
  session = null;
  persistSession();
}

/**
 * Registra la función que se ejecuta cuando una petición autenticada recibe
 * 401 (sesión caducada, revocada o cuenta desactivada).
 */
export function onUnauthorized(handler) {
  unauthorizedHandler = typeof handler === 'function' ? handler : null;
}

function notifyUnauthorized(info) {
  if (!unauthorizedHandler) return;
  const handler = unauthorizedHandler;
  setTimeout(() => {
    try {
      handler(info);
    } catch (error) {
      console.error('[api] Error en el handler de sesión caducada:', error);
    }
  }, 0);
}

/* ───────────────────────────── Peticiones ───────────────────────────── */

async function request(path, { method = 'GET', body, timeout = REQUEST_TIMEOUT_MS, auth = true } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const token = auth ? getSessionToken() : null;

  let response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
  } catch (error) {
    const timedOut = error?.name === 'AbortError';
    throw new ApiError(
      timedOut
        ? 'El servidor tardó demasiado en responder.'
        : 'No se pudo conectar con el servidor de Dinamic OS.',
      { status: 0, code: timedOut ? 'TIMEOUT' : 'NETWORK_ERROR', cause: error },
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await response.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const info = payload?.error;
    const error = new ApiError(info?.message || `El servidor respondió con un error (${response.status}).`, {
      status: response.status,
      code: info?.code || 'HTTP_ERROR',
      details: info?.details,
    });
    // Solo es «sesión perdida» si la petición llevaba token y no es el propio login.
    if (response.status === 401 && token) {
      notifyUnauthorized({ code: error.code, message: error.message, path });
    }
    throw error;
  }

  return payload;
}

async function requestBlob(path, { timeout = REQUEST_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const token = getSessionToken();
  let response;
  try {
    response = await fetch(apiUrl(path), {
      method: 'GET',
      headers: {
        Accept: 'image/*',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      // `cache` solo admite valores de la API de Fetch (no directivas HTTP).
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
  } catch (error) {
    const timedOut = error?.name === 'AbortError';
    throw new ApiError(
      timedOut ? 'El servidor tardó demasiado en responder.' : 'No se pudo conectar con el servidor de Dinamic OS.',
      { status: 0, code: timedOut ? 'TIMEOUT' : 'NETWORK_ERROR', cause: error },
    );
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const info = payload?.error;
    const error = new ApiError(info?.message || `El servidor respondió con un error (${response.status}).`, {
      status: response.status,
      code: info?.code || 'HTTP_ERROR',
    });
    if (response.status === 401) notifyUnauthorized({ code: error.code, message: error.message, path });
    throw error;
  }
  return response.blob();
}

export const api = {
  health: () => request('/health', { timeout: 6000, auth: false }),
  // Autenticación
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: { username, password }, auth: false }),
  logout: () => request('/auth/logout', { method: 'POST', body: {} }),
  session: () => request('/auth/session', { auth: false }),
  me: () => request('/auth/me'),
  changePassword: (currentPassword, newPassword) =>
    request('/auth/password', { method: 'POST', body: { currentPassword, newPassword } }),
  // Escritorio
  bootstrap: () => request('/bootstrap'),
  getPreferences: () => request('/preferences'),
  updatePreferences: (patch) => request('/preferences', { method: 'PATCH', body: patch }),
  listApps: () => request('/apps'),
  getApp: (id) => request(`/apps/${encodeURIComponent(id)}`),
  updateApp: (id, patch) =>
    request(`/apps/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }),
  resetApp: (id) => request(`/apps/${encodeURIComponent(id)}/reset`, { method: 'POST', body: {} }),
  // Empresas (administración de plataforma)
  listCompanies: () => request('/companies'),
  createCompany: (payload) => request('/companies', { method: 'POST', body: payload }),
  // Usuarios y accesos
  listPermissions: () => request('/permissions'),
  listUsers: () => request('/users'),
  createUser: (payload) => request('/users', { method: 'POST', body: payload }),
  updateUser: (id, patch) => request(`/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }),
  deleteUser: (id) => request(`/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  // Charlas (mensajería interna)
  charlasConversations: () => request('/charlas/conversations'),
  charlasUnread: () => request('/charlas/unread', { timeout: 8000 }),
  charlasToday: ({ from, to } = {}) => {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const query = params.toString();
    return request(`/charlas/today${query ? `?${query}` : ''}`, { timeout: 8000 });
  },
  charlasMessages: (userId, { afterId, limit } = {}) => {
    const params = new URLSearchParams();
    if (afterId !== undefined && afterId !== null) params.set('afterId', String(afterId));
    if (limit !== undefined && limit !== null) params.set('limit', String(limit));
    const query = params.toString();
    return request(`/charlas/conversations/${encodeURIComponent(userId)}/messages${query ? `?${query}` : ''}`);
  },
  charlasMarkRead: (userId) =>
    request(`/charlas/conversations/${encodeURIComponent(userId)}/read`, { method: 'POST', body: {} }),
  sendCharlasMessage: (payload) => request('/charlas/messages', { method: 'POST', body: payload, timeout: 30000 }),
  charlasMessageImage: (messageId) => requestBlob(`/charlas/messages/${encodeURIComponent(messageId)}/image`),
  // Noticias (publicaciones de la administración de plataforma)
  noticiasList: () => request('/noticias'),
  publishNoticia: (payload) => request('/noticias', { method: 'POST', body: payload, timeout: 30000 }),
  noticiaImage: (id) => requestBlob(`/noticias/${encodeURIComponent(id)}/image`),
  // Tareas (lista personal de cada usuario)
  tareasList: () => request('/tareas'),
  tareasSummary: () => request('/tareas/summary'),
  createTarea: (payload) => request('/tareas', { method: 'POST', body: payload }),
  updateTarea: (id, patch) =>
    request(`/tareas/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }),
};
