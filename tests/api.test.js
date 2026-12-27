/**
 * Pruebas de integración de la API de Dinamic OS.
 *
 * Arrancan un servidor real en un puerto libre contra SQL Server (el mismo
 * `.env` del proyecto), validan la API y restauran los valores de fábrica al
 * terminar. Requieren que la base de datos esté disponible (`npm run db:up`).
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';

const { startServer } = await import('../server/app.js');
const { closeDatabase } = await import('../server/db.js');
const { DEFAULT_PREFERENCES, APP_DEFAULTS } = await import('../server/defaults.js');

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
  const started = await startServer({ port: 0, host: '127.0.0.1', silent: true });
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
  it('GET /api/health responde con SQL Server conectado', async () => {
    const { status, headers, body } = await api('GET', '/api/health');
    assert.equal(status, 200);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(body.ok, true);
    assert.equal(body.status, 'ok');
    assert.equal(body.version, '0.1.0');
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
    assert.equal(body.system.version, '0.1.0');
    assert.equal(body.system.database.connected, true);
  });

  it('incluye cabeceras de seguridad y CSP', async () => {
    const { headers } = await api('GET', '/api/health');
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('x-frame-options'), 'DENY');
    assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    const csp = headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(headers.get('x-powered-by'), null);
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

describe('Recursos estáticos, PWA y rutas desconocidas', () => {
  it('sirve el escritorio en / e /index.html', async () => {
    for (const route of ['/', '/index.html']) {
      const response = await fetch(baseUrl + route, { headers: { Accept: 'text/html' } });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /text\/html/);
      assert.equal(response.headers.get('cache-control'), 'no-cache');
      const html = await response.text();
      assert.match(html, /<div id="shell"/);
      assert.match(html, /<div id="boot-screen"/);
    }
  });

  it('sirve el manifest y el service worker con sus cabeceras', async () => {
    const manifest = await api('GET', '/manifest.webmanifest');
    assert.equal(manifest.status, 200);
    assert.match(manifest.headers.get('content-type'), /application\/manifest\+json/);
    assert.equal(manifest.body.name, 'Dinamic OS');
    assert.equal(manifest.body.display, 'standalone');
    assert.ok(manifest.body.icons.some((icon) => icon.sizes === '512x512'));

    const sw = await fetch(baseUrl + '/sw.js');
    assert.equal(sw.status, 200);
    assert.match(sw.headers.get('content-type'), /javascript/);
    assert.equal(sw.headers.get('service-worker-allowed'), '/');
    assert.match(sw.headers.get('cache-control'), /no-store/);
    const code = await sw.text();
    assert.match(code, /const PRECACHE = \[/);
  });

  it('todos los recursos precacheados por el service worker existen', async () => {
    const sw = await fetch(baseUrl + '/sw.js');
    const code = await sw.text();
    const block = code.slice(code.indexOf('const PRECACHE = ['), code.indexOf('];', code.indexOf('const PRECACHE = [')));
    const urls = [...block.matchAll(/'(\/[^']*)'/g)].map((match) => match[1]);
    assert.ok(urls.length >= 40, `Se esperaban al menos 40 recursos precacheados, hay ${urls.length}`);
    for (const url of urls) {
      const response = await fetch(baseUrl + url);
      assert.equal(response.status, 200, `El recurso precacheado ${url} debe existir`);
      assert.ok((await response.arrayBuffer()).byteLength > 0, `${url} no debe estar vacío`);
    }
  });

  it('sirve los recursos estáticos con cache-control adecuado', async () => {
    const css = await fetch(baseUrl + '/css/base.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
    assert.equal(css.headers.get('cache-control'), 'no-cache');

    const img = await fetch(baseUrl + '/assets/icons/icon-192.png');
    assert.equal(img.status, 200);
    assert.match(img.headers.get('cache-control'), /max-age=86400/);
  });

  it('una ruta de interfaz desconocida devuelve el escritorio si el cliente acepta HTML', async () => {
    const html = await fetch(baseUrl + '/ajustes/inexistente', { headers: { Accept: 'text/html' } });
    assert.equal(html.status, 200);
    assert.match(html.headers.get('content-type'), /text\/html/);

    const json = await api('GET', '/ajustes/inexistente');
    assert.equal(json.status, 404);
    assert.equal(json.body.error.code, 'NOT_FOUND');
  });

  it('las rutas de API desconocidas devuelven 404 JSON', async () => {
    const { status, body } = await api('GET', '/api/no-existe');
    assert.equal(status, 404);
    assert.equal(body.error.code, 'NOT_FOUND');
    assert.match(body.error.message, /Ruta de API no encontrada: GET \/api\/no-existe/);
  });
});
