/**
 * Cliente HTTP para la API de Dinamic OS.
 *
 * El escritorio (módulo frontend, puerto 8080) y la API (módulo backend,
 * puerto 3000) son dos orígenes distintos. La URL base de la API llega en
 * `/config.js` (generado por el servidor del frontend, que conoce el host con
 * el que se está cargando la página y el protocolo HTTP/HTTPS). Si ese archivo
 * no estuviera disponible (p. ej. una carga sin red muy antigua), se deriva
 * del host actual usando el puerto 3000 como valor por defecto.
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

async function request(path, { method = 'GET', body, timeout = REQUEST_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  let response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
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
    throw new ApiError(info?.message || `El servidor respondió con un error (${response.status}).`, {
      status: response.status,
      code: info?.code || 'HTTP_ERROR',
      details: info?.details,
    });
  }

  return payload;
}

export const api = {
  health: () => request('/health', { timeout: 6000 }),
  bootstrap: () => request('/bootstrap'),
  getPreferences: () => request('/preferences'),
  updatePreferences: (patch) => request('/preferences', { method: 'PATCH', body: patch }),
  listApps: () => request('/apps'),
  getApp: (id) => request(`/apps/${encodeURIComponent(id)}`),
  updateApp: (id, patch) =>
    request(`/apps/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }),
  resetApp: (id) => request(`/apps/${encodeURIComponent(id)}/reset`, { method: 'POST', body: {} }),
};
