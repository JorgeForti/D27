/**
 * Pruebas de integración del backend de Dinamic OS.
 *
 * Arrancan un servidor real en un puerto libre contra SQL Server (lee
 * `backend/.env`), validan la API y restauran los valores de fábrica al
 * terminar. Requieren que la base de datos esté disponible (`npm run db:up`).
 *
 * El escritorio (HTML, CSS, JS y PWA) no lo sirve el backend: esas pruebas
 * están en `frontend/tests/`.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readProductVersion, VERSION_PATTERN } from '../src/version.js';

process.env.NODE_ENV = 'test';

const { startServer } = await import('../src/app.js');
const { closeDatabase } = await import('../src/db.js');
const { DEFAULT_PREFERENCES, APP_DEFAULTS } = await import('../src/defaults.js');

let baseUrl = '';
let server;

async function api(method, path, { body, raw, headers = {} } = {}) {
  const init = { method, headers: { Accept: 'application/json', ...headers } };
  if (raw !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = raw;
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const response = await fetch(baseUrl + path, init);
  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { status: response.status, headers: response.headers, body: json, text };
}

before(async () => {
  const started = await startServer({ port: 0, host: '127.0.0.1', https: false, silent: true });
  server = started.server;
  baseUrl = started.url;
  // Primer acceso: crea/verifica el esquema y deja el pool conectado.
  const bootstrap = await api('GET', '/api/bootstrap');
  assert.equal(bootstrap.status, 200, 'SQL Server debe estar disponible para ejecutar las pruebas');

  // Las pruebas parten siempre de los valores de fábrica, aunque la base de
  // datos tenga cambios manuales previos.
  const prefs = await api('PATCH', '/api/preferences', { body: { ...DEFAULT_PREFERENCES } });
  assert.equal(prefs.status, 200);
  const sistema = await api('POST', '/api/apps/sistema/reset', { body: {} });
  assert.equal(sistema.status, 200);
});

after(async () => {
  if (baseUrl) {
    await api('PATCH', '/api/preferences', { body: { ...DEFAULT_PREFERENCES } }).catch(() => {});
    await api('POST', '/api/apps/sistema/reset', { body: {} }).catch(() => {});
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeDatabase();
});

describe('Salud y bootstrap', () => {
  it('GET /api/health responde con SQL Server conectado y la versión Alpha', async () => {
    const { status, headers, body } = await api('GET', '/api/health');
    assert.equal(status, 200);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(body.ok, true);
    assert.equal(body.status, 'ok');
    assert.match(body.version, VERSION_PATTERN);
    assert.equal(body.version, readProductVersion());
    assert.equal(body.service, 'dinamic-os-backend');
    assert.equal(body.database.connected, true);
    assert.equal(body.database.engine, 'SQL Server');
    assert.match(body.database.version, /^\d+\./);
  });

  it('GET /api/bootstrap devuelve preferencias, apps y sistema', async () => {
    const { status, body } = await api('GET', '/api/bootstrap');
    assert.equal(status, 200);
    assert.equal(body.preferences.appearance, 'auto');
    assert.equal(body.preferences.userName, 'Invitado');
    assert.ok(Array.isArray(body.apps));
    const sistema = body.apps.find((app) => app.id === 'sistema');
    assert.ok(sistema, 'La app «sistema» debe estar sembrada');
    assert.equal(sistema.name, 'Sistema');
    assert.equal(sistema.enabled, true);
    assert.equal(sistema.autoStart, true);
    assert.equal(sistema.defaultWidth, 980);
    assert.equal(sistema.defaultHeight, 650);
    assert.equal(body.system.name, 'Dinamic OS');
    assert.match(body.system.version, VERSION_PATTERN);
    assert.equal(body.system.database.connected, true);
  });

  it('incluye cabeceras de seguridad y CSP de API', async () => {
    const { headers } = await api('GET', '/api/health');
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('x-frame-options'), 'DENY');
    assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    const csp = headers.get('content-security-policy');
    assert.equal(csp, "default-src 'none'; frame-ancestors 'none'");
    assert.equal(headers.get('x-powered-by'), null);
  });
});

describe('Servicio, CORS y rutas', () => {
  it('GET / informa del servicio y de la URL del frontend', async () => {
    const { status, body } = await api('GET', '/');
    assert.equal(status, 200);
    assert.equal(body.service, 'dinamic-os-backend');
    assert.equal(body.name, 'Dinamic OS');
    assert.match(body.version, VERSION_PATTERN);
    assert.match(body.frontend, /^https?:\/\//);
    assert.equal(body.api, '/api');
    assert.equal(body.health, '/api/health');
  });

  it('el backend no sirve el escritorio: /index.html es 404 JSON', async () => {
    const { status, headers, body } = await api('GET', '/index.html', {
      headers: { Accept: 'text/html' },
    });
    assert.equal(status, 404);
    assert.match(headers.get('content-type'), /application\/json/);
    assert.equal(body.error.code, 'NOT_FOUND');
    assert.match(body.error.message, /módulo frontend/);
  });

  it('las rutas de API desconocidas devuelven 404 JSON', async () => {
    const { status, body } = await api('GET', '/api/no-existe');
    assert.equal(status, 404);
    assert.equal(body.error.code, 'NOT_FOUND');
    assert.match(body.error.message, /Ruta de API no encontrada: GET \/api\/no-existe/);
  });

  it('permite CORS desde el frontend local (HTTP y HTTPS, puerto 8080)', async () => {
    for (const origin of ['http://localhost:8080', 'http://127.0.0.1:8080', 'https://localhost:8080']) {
      const preflight = await api('OPTIONS', '/api/preferences', {
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'PATCH',
          'Access-Control-Request-Headers': 'Content-Type',
        },
      });
      assert.equal(preflight.status, 204, `Preflight desde ${origin}`);
      assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
      assert.match(preflight.headers.get('access-control-allow-methods'), /PATCH/);
      assert.match(preflight.headers.get('access-control-allow-headers'), /Content-Type/);
      assert.equal(preflight.headers.get('vary'), 'Origin');

      const health = await api('GET', '/api/health', { headers: { Origin: origin } });
      assert.equal(health.status, 200, `GET desde ${origin}`);
      assert.equal(health.headers.get('access-control-allow-origin'), origin);
    }
  });

  it('rechaza orígenes no permitidos con 403 CORS_FORBIDDEN', async () => {
    const { status, headers, body } = await api('GET', '/api/health', {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(status, 403);
    assert.equal(body.error.code, 'CORS_FORBIDDEN');
    assert.equal(headers.get('access-control-allow-origin'), null);
  });

  it('sin cabecera Origin no añade cabeceras CORS', async () => {
    const { status, headers } = await api('GET', '/api/health');
    assert.equal(status, 200);
    assert.equal(headers.get('access-control-allow-origin'), null);
  });
});

describe('Preferencias', () => {
  after(async () => {
    await api('PATCH', '/api/preferences', { body: { ...DEFAULT_PREFERENCES } });
  });

  it('PATCH /api/preferences aplica y persiste cambios válidos', async () => {
    const patch = { appearance: 'dark', accent: 'purple', wallpaper: 'bosque', dockPosition: 'left', clock24: false };
    const { status, body } = await api('PATCH', '/api/preferences', { body: patch });
    assert.equal(status, 200);
    for (const [key, value] of Object.entries(patch)) assert.equal(body[key], value);
    assert.ok(body.updatedAt);

    const fetched = await api('GET', '/api/preferences');
    for (const [key, value] of Object.entries(patch)) assert.equal(fetched.body[key], value);
  });

  it('recorta espacios del nombre de usuario', async () => {
    const { status, body } = await api('PATCH', '/api/preferences', { body: { userName: '  Ana  ' } });
    assert.equal(status, 200);
    assert.equal(body.userName, 'Ana');
  });

  it('un nombre vacío o solo con espacios vuelve a «Invitado»', async () => {
    const { status, body } = await api('PATCH', '/api/preferences', { body: { userName: '   ' } });
    assert.equal(status, 200);
    assert.equal(body.userName, 'Invitado');
  });

  it('rechaza ajustes desconocidos con 422', async () => {
    const { status, body } = await api('PATCH', '/api/preferences', { body: { theme: 'blue' } });
    assert.equal(status, 422);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.equal(body.error.message, 'Ajuste desconocido: "theme".');
  });

  it('rechaza tipos incorrectos con 422', async () => {
    const boolean = await api('PATCH', '/api/preferences', { body: { dockAutoHide: 'yes' } });
    assert.equal(boolean.status, 422);
    assert.equal(boolean.body.error.message, '"dockAutoHide" debe ser verdadero o falso.');

    const name = await api('PATCH', '/api/preferences', { body: { userName: 42 } });
    assert.equal(name.status, 422);
    assert.equal(name.body.error.message, '"userName" debe ser texto.');
  });

  it('rechaza valores fuera de las opciones permitidas', async () => {
    const appearance = await api('PATCH', '/api/preferences', { body: { appearance: 'blue' } });
    assert.equal(appearance.status, 422);
    assert.equal(appearance.body.error.message, 'Valor no válido para "appearance".');

    const accent = await api('PATCH', '/api/preferences', { body: { accent: 'cyan' } });
    assert.equal(accent.status, 422);
    assert.equal(accent.body.error.message, 'Valor no válido para "accent".');
  });

  it('rechaza un cuerpo vacío o que no sea objeto', async () => {
    const empty = await api('PATCH', '/api/preferences', { body: {} });
    assert.equal(empty.status, 422);
    assert.equal(empty.body.error.message, 'No se recibió ningún ajuste para actualizar.');

    const array = await api('PATCH', '/api/preferences', { body: ['appearance'] });
    assert.equal(array.status, 422);
    assert.equal(array.body.error.message, 'El cuerpo de la petición debe ser un objeto JSON.');
  });

  it('un PATCH inválido no altera lo ya guardado', async () => {
    const before = (await api('GET', '/api/preferences')).body;
    await api('PATCH', '/api/preferences', { body: { accent: 'green', unknownKey: 1 } });
    const after = (await api('GET', '/api/preferences')).body;
    assert.equal(after.accent, before.accent);
    assert.equal(after.appearance, before.appearance);
  });

  it('devuelve 400 INVALID_JSON ante un cuerpo mal formado', async () => {
    const { status, body } = await api('PATCH', '/api/preferences', { raw: '{"appearance":' });
    assert.equal(status, 400);
    assert.equal(body.error.code, 'INVALID_JSON');
  });
});

describe('Aplicaciones', () => {
  after(async () => {
    await api('POST', '/api/apps/sistema/reset', { body: {} });
  });

  it('GET /api/apps lista las aplicaciones instaladas', async () => {
    const { status, body } = await api('GET', '/api/apps');
    assert.equal(status, 200);
    assert.ok(Array.isArray(body));
    assert.ok(body.some((app) => app.id === 'sistema'));
  });

  it('GET /api/apps/:id devuelve la aplicación', async () => {
    const { status, body } = await api('GET', '/api/apps/sistema');
    assert.equal(status, 200);
    assert.equal(body.id, 'sistema');
    assert.equal(body.name, 'Sistema');
    assert.equal(body.minWidth, 760);
    assert.equal(body.minHeight, 520);
  });

  it('PATCH /api/apps/:id actualiza y persiste ajustes válidos', async () => {
    const patch = { alwaysOnTop: true, allowMultiple: true, defaultWidth: 1200, defaultHeight: 800, notifications: false };
    const { status, body } = await api('PATCH', '/api/apps/sistema', { body: patch });
    assert.equal(status, 200);
    for (const [key, value] of Object.entries(patch)) assert.equal(body[key], value);

    const fetched = await api('GET', '/api/apps/sistema');
    for (const [key, value] of Object.entries(patch)) assert.equal(fetched.body[key], value);
  });

  it('protege la app «sistema»: no se puede desactivar ni ocultar del Dock', async () => {
    const expected = '"Sistema" es una aplicación del sistema y no se puede desactivar ni ocultar del Dock.';
    const off = await api('PATCH', '/api/apps/sistema', { body: { enabled: false } });
    assert.equal(off.status, 422);
    assert.equal(off.body.error.code, 'VALIDATION_ERROR');
    assert.equal(off.body.error.message, expected);

    const unpin = await api('PATCH', '/api/apps/sistema', { body: { pinnedToDock: false } });
    assert.equal(unpin.status, 422);
    assert.equal(unpin.body.error.message, expected);

    const still = (await api('GET', '/api/apps/sistema')).body;
    assert.equal(still.enabled, true);
    assert.equal(still.pinnedToDock, true);
  });

  it('permite reafirmar los valores protegidos (true)', async () => {
    const { status, body } = await api('PATCH', '/api/apps/sistema', { body: { enabled: true, pinnedToDock: true } });
    assert.equal(status, 200);
    assert.equal(body.enabled, true);
    assert.equal(body.pinnedToDock, true);
  });

  it('valida el rango de tamaño predeterminado', async () => {
    const low = await api('PATCH', '/api/apps/sistema', { body: { defaultWidth: 759 } });
    assert.equal(low.status, 422);
    assert.equal(low.body.error.message, '"defaultWidth" debe estar entre 760 y 1600 píxeles.');

    const high = await api('PATCH', '/api/apps/sistema', { body: { defaultWidth: 1601 } });
    assert.equal(high.status, 422);
    assert.equal(high.body.error.message, '"defaultWidth" debe estar entre 760 y 1600 píxeles.');

    const lowHeight = await api('PATCH', '/api/apps/sistema', { body: { defaultHeight: 519 } });
    assert.equal(lowHeight.status, 422);
    assert.equal(lowHeight.body.error.message, '"defaultHeight" debe estar entre 520 y 1000 píxeles.');
  });

  it('valida tipos y claves desconocidas', async () => {
    const decimal = await api('PATCH', '/api/apps/sistema', { body: { defaultWidth: 900.5 } });
    assert.equal(decimal.status, 422);
    assert.equal(decimal.body.error.message, '"defaultWidth" debe ser un número entero.');

    const boolean = await api('PATCH', '/api/apps/sistema', { body: { notifications: 'yes' } });
    assert.equal(boolean.status, 422);
    assert.equal(boolean.body.error.message, '"notifications" debe ser verdadero o falso.');

    const unknown = await api('PATCH', '/api/apps/sistema', { body: { startupSound: true } });
    assert.equal(unknown.status, 422);
    assert.equal(unknown.body.error.message, 'Ajuste de aplicación desconocido: "startupSound".');

    const empty = await api('PATCH', '/api/apps/sistema', { body: {} });
    assert.equal(empty.status, 422);
    assert.equal(empty.body.error.message, 'No se recibió ningún ajuste para actualizar.');
  });

  it('responde 404 para aplicaciones inexistentes', async () => {
    const get = await api('GET', '/api/apps/calculadora');
    assert.equal(get.status, 404);
    assert.equal(get.body.error.code, 'NOT_FOUND');

    const patch = await api('PATCH', '/api/apps/calculadora', { body: { enabled: false } });
    assert.equal(patch.status, 404);

    const reset = await api('POST', '/api/apps/calculadora/reset', { body: {} });
    assert.equal(reset.status, 404);
  });

  it('POST /api/apps/:id/reset restaura los valores de fábrica', async () => {
    await api('PATCH', '/api/apps/sistema', { body: { defaultWidth: 800, notifications: false, autoStart: false } });
    const { status, body } = await api('POST', '/api/apps/sistema/reset', { body: {} });
    assert.equal(status, 200);
    for (const [key, value] of Object.entries(APP_DEFAULTS)) {
      assert.equal(body[key], value, `El campo ${key} debe volver a su valor de fábrica`);
    }
    assert.equal(body.autoStart, true, 'Sistema debe seguir abriéndose automáticamente');
    assert.equal(body.defaultWidth, 980);
    assert.equal(body.defaultHeight, 650);

    const fetched = (await api('GET', '/api/apps/sistema')).body;
    for (const [key, value] of Object.entries(APP_DEFAULTS)) assert.equal(fetched[key], value);
  });
});
