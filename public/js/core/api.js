/** Cliente HTTP para la API de Dinamic OS. */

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

async function request(path, { method = 'GET', body, timeout = REQUEST_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      credentials: 'same-origin',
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
  health: () => request('/api/health', { timeout: 6000 }),
  bootstrap: () => request('/api/bootstrap'),
  getPreferences: () => request('/api/preferences'),
  updatePreferences: (patch) => request('/api/preferences', { method: 'PATCH', body: patch }),
  listApps: () => request('/api/apps'),
  getApp: (id) => request(`/api/apps/${encodeURIComponent(id)}`),
  updateApp: (id, patch) =>
    request(`/api/apps/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }),
  resetApp: (id) =>
    request(`/api/apps/${encodeURIComponent(id)}/reset`, { method: 'POST', body: {} }),
};
