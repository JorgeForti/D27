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
const { closeDatabase, getPool, sql } = await import('../src/db.js');
const { DEFAULT_PREFERENCES, APP_DEFAULTS, DEFAULT_ADMIN, PERMISSIONS } = await import(
  '../src/defaults.js'
);

let baseUrl = '';
let server;
let adminToken = '';
let adminUserId = null;
const TEST_PREFIX = `TST-${Date.now().toString(36).toUpperCase()}`;
const TEST_PASSWORD = 'Prueba1234';

async function api(method, path, { body, raw, headers = {}, token } = {}) {
  const init = { method, headers: { Accept: 'application/json', ...headers } };
  // Por defecto las pruebas usan la sesión de la cuenta administradora de
  // plataforma; `token: null` fuerza una petición sin autenticar.
  const effectiveToken = token === undefined ? adminToken : token;
  if (effectiveToken) init.headers.Authorization = `Bearer ${effectiveToken}`;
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

function loginAs(username, password) {
  return api('POST', '/api/auth/login', { body: { username, password }, token: null });
}

function testCompanyPayload(suffix, extra = {}) {
  return {
    name: `Empresa Prueba ${suffix}`,
    reference: `${TEST_PREFIX}-${suffix}`,
    address: 'Calle de Prueba 1',
    country: 'España',
    region: 'Comunidad de Madrid',
    city: 'Madrid',
    website: 'https://empresa-prueba.test',
    phone: '+34 600 111 222',
    email: `contacto.${suffix.toLowerCase()}@prueba.test`,
    taxId: `${TEST_PREFIX}-TAX-${suffix}`,
    generalInfo: 'Empresa creada por las pruebas de integración.',
    adminUsername: `adm.${TEST_PREFIX}.${suffix}`.toLowerCase(),
    adminDisplayName: `Admin ${suffix}`,
    adminPassword: TEST_PASSWORD,
    ...extra,
  };
}

before(async () => {
  const started = await startServer({ port: 0, host: '127.0.0.1', https: false, silent: true });
  server = started.server;
  baseUrl = started.url;
  // Primer acceso: el login inicializa el esquema, siembra accesos y la cuenta
  // administradora si la base está vacía, y deja el pool conectado.
  const login = await loginAs(DEFAULT_ADMIN.username, DEFAULT_ADMIN.password);
  assert.equal(login.status, 200, 'La cuenta administradora inicial debe poder iniciar sesión');
  adminToken = login.body.token;
  adminUserId = login.body.user.id;

  const health = await api('GET', '/api/health', { token: null });
  assert.equal(health.status, 200, 'SQL Server debe estar disponible para ejecutar las pruebas');
  assert.equal(health.body.database.connected, true);

  // Las pruebas parten siempre de los valores de fábrica, aunque la base de
  // datos tenga cambios manuales previos.
  const prefs = await api('PATCH', '/api/preferences', { body: { ...DEFAULT_PREFERENCES } });
  assert.equal(prefs.status, 200);
  const sistema = await api('POST', '/api/apps/sistema/reset', { body: {} });
  assert.equal(sistema.status, 200);
  const tareas = await api('POST', '/api/apps/tareas/reset', { body: {} });
  assert.equal(tareas.status, 200);
});

after(async () => {
  if (baseUrl) {
    // Limpia las empresas y usuarios creados por las pruebas (en cascada:
    // accesos y sesiones).
    try {
      const pool = await getPool();
      await pool
        .request()
        .input('prefix', `${TEST_PREFIX}-%`)
        .query(`
          DELETE FROM dbo.news WHERE title LIKE @prefix;
          DELETE FROM dbo.tasks WHERE title LIKE @prefix;
          DELETE FROM dbo.charlas_messages
          WHERE body LIKE N'Nueva noticia publicada: «' + @prefix
             OR sender_id IN (
                  SELECT id FROM dbo.users
                  WHERE company_id IN (SELECT id FROM dbo.companies WHERE reference LIKE @prefix)
                )
             OR recipient_id IN (
                  SELECT id FROM dbo.users
                  WHERE company_id IN (SELECT id FROM dbo.companies WHERE reference LIKE @prefix)
                )
             OR sender_name LIKE N'Usuario Charlas%'
             OR recipient_name LIKE N'Usuario Charlas%';
          DELETE FROM dbo.users
          WHERE company_id IN (SELECT id FROM dbo.companies WHERE reference LIKE @prefix);
          DELETE FROM dbo.companies WHERE reference LIKE @prefix;
        `);
    } catch {
      /* si la BD no está disponible, las pruebas ya habrán fallado antes */
    }
    await api('PATCH', '/api/preferences', { body: { ...DEFAULT_PREFERENCES } }).catch(() => {});
    await api('POST', '/api/apps/sistema/reset', { body: {} }).catch(() => {});
    await api('POST', '/api/apps/tareas/reset', { body: {} }).catch(() => {});
    await api('POST', '/api/auth/logout', { body: {} }).catch(() => {});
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
    assert.equal(body.preferences.dockMagnify, false, 'La ampliación del Dock está apagada de fábrica');
    assert.ok(Array.isArray(body.apps));
    const sistema = body.apps.find((app) => app.id === 'sistema');
    assert.ok(sistema, 'La app «sistema» debe estar sembrada');
    assert.equal(sistema.name, 'Sistema');
    assert.equal(sistema.enabled, true);
    assert.equal(sistema.autoStart, false);
    assert.equal(sistema.defaultWidth, 980);
    assert.equal(sistema.defaultHeight, 650);
    const tareas = body.apps.find((app) => app.id === 'tareas');
    assert.ok(tareas, 'La app «tareas» debe estar sembrada');
    assert.equal(tareas.autoStart, false, 'Ninguna app arranca automáticamente de fábrica');
    assert.ok(body.apps.every((app) => app.autoStart === false), 'Todas las apps tienen autoStart apagado');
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
    await api('PATCH', '/api/apps/sistema', { body: { defaultWidth: 800, notifications: false, autoStart: true } });
    const { status, body } = await api('POST', '/api/apps/sistema/reset', { body: {} });
    assert.equal(status, 200);
    for (const [key, value] of Object.entries(APP_DEFAULTS)) {
      assert.equal(body[key], value, `El campo ${key} debe volver a su valor de fábrica`);
    }
    assert.equal(body.autoStart, false, 'Sistema no debe abrirse automáticamente');
    assert.equal(body.defaultWidth, 980);
    assert.equal(body.defaultHeight, 650);

    const fetched = (await api('GET', '/api/apps/sistema')).body;
    for (const [key, value] of Object.entries(APP_DEFAULTS)) assert.equal(fetched[key], value);

    // Ninguna app, tampoco Tareas, arranca automáticamente de fábrica.
    await api('PATCH', '/api/apps/tareas', { body: { autoStart: true, defaultWidth: 700 } });
    const tareasReset = await api('POST', '/api/apps/tareas/reset', { body: {} });
    assert.equal(tareasReset.status, 200);
    assert.equal(tareasReset.body.autoStart, false, 'Tareas no debe abrirse automáticamente de fábrica');
    for (const [key, value] of Object.entries(APP_DEFAULTS)) {
      let expected = value;
      if (key === 'defaultWidth') expected = 860;
      if (key === 'defaultHeight') expected = 640;
      assert.equal(tareasReset.body[key], expected, `El campo ${key} de Tareas debe volver a su valor de fábrica`);
    }
    assert.equal(tareasReset.body.defaultWidth, 860);
    assert.equal(tareasReset.body.defaultHeight, 640);
  });
});


describe('Autenticación y sesión', () => {
  it('protege la API: sin token responde 401 UNAUTHENTICATED', async () => {
    for (const [method, path] of [
      ['GET', '/api/bootstrap'],
      ['GET', '/api/preferences'],
      ['GET', '/api/apps'],
      ['GET', '/api/users'],
      ['GET', '/api/companies'],
      ['GET', '/api/permissions'],
      ['GET', '/api/auth/me'],
    ]) {
      const res = await api(method, path, { token: null });
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.equal(res.body.error.code, 'UNAUTHENTICATED');
    }
    const patch = await api('PATCH', '/api/preferences', { token: null, body: { appearance: 'dark' } });
    assert.equal(patch.status, 401);
  });

  it('rechaza credenciales incorrectas con 401 INVALID_CREDENTIALS', async () => {
    const wrong = await loginAs(DEFAULT_ADMIN.username, 'ClaveIncorrecta99');
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');
    assert.equal(wrong.body.error.message, 'Usuario o clave incorrectos.');

    const unknown = await loginAs('no.existe', 'ClaveIncorrecta99');
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.error.code, 'INVALID_CREDENTIALS');
  });

  it('valida el cuerpo del login', async () => {
    const missing = await api('POST', '/api/auth/login', { token: null, body: { username: 'admin' } });
    assert.equal(missing.status, 422);
    assert.equal(missing.body.error.code, 'VALIDATION_ERROR');
  });

  it('inicia sesión con la cuenta administradora de plataforma', async () => {
    const { status, body } = await loginAs(DEFAULT_ADMIN.username, DEFAULT_ADMIN.password);
    assert.equal(status, 200);
    assert.ok(body.token && body.token.length >= 32);
    assert.ok(body.expiresAt);
    assert.equal(body.user.username, DEFAULT_ADMIN.username);
    assert.equal(body.user.isAdmin, true);
    assert.equal(body.user.isPlatformAdmin, true);
    assert.equal(body.user.companyId, null);
    assert.deepEqual([...body.user.permissions].sort(), PERMISSIONS.map((p) => p.id).sort());
  });

  it('GET /api/auth/session informa de la sesión sin exponer datos si falta el token', async () => {
    const anon = await api('GET', '/api/auth/session', { token: null });
    assert.equal(anon.status, 200);
    assert.equal(anon.body.authenticated, false);

    const current = await api('GET', '/api/auth/session');
    assert.equal(current.status, 200);
    assert.equal(current.body.authenticated, true);
    assert.equal(current.body.user.username, DEFAULT_ADMIN.username);
    assert.ok(current.body.session.expiresAt);

    const invalid = await api('GET', '/api/auth/session', { token: 'token-inventado' });
    assert.equal(invalid.status, 200);
    assert.equal(invalid.body.authenticated, false);
  });

  it('GET /api/auth/me devuelve el usuario y el catálogo de accesos de la base de datos', async () => {
    const { status, body } = await api('GET', '/api/auth/me');
    assert.equal(status, 200);
    assert.equal(body.user.username, DEFAULT_ADMIN.username);
    assert.ok(Array.isArray(body.permissions));
    assert.ok(body.permissions.length >= 4);
    const access = body.permissions.find((permission) => permission.id === 'sistema.access');
    assert.ok(access);
    assert.equal(typeof access.label, 'string');
    assert.equal(typeof access.group, 'string');
    assert.equal(access.active, true);
  });

  it('el catálogo de accesos está persistido en dbo.permissions', async () => {
    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.NVarChar(64), 'sistema.users')
      .query('SELECT * FROM dbo.permissions WHERE id = @id;');
    assert.equal(result.recordset.length, 1);
    assert.ok(result.recordset[0].label.length > 0);
    assert.equal(Boolean(result.recordset[0].active), true);

    const count = await pool.request().query('SELECT COUNT(*) AS total FROM dbo.permissions;');
    assert.ok(Number(count.recordset[0].total) >= PERMISSIONS.length);

    const listed = await api('GET', '/api/permissions');
    assert.equal(listed.status, 200);
    assert.ok(listed.body.permissions.some((permission) => permission.id === 'sistema.access'));
  });

  it('el bootstrap autenticado incluye usuario, permisos y aplicaciones permitidas', async () => {
    const { status, body } = await api('GET', '/api/bootstrap');
    assert.equal(status, 200);
    assert.equal(body.user.username, DEFAULT_ADMIN.username);
    assert.equal(body.user.isPlatformAdmin, true);
    assert.ok(Array.isArray(body.permissions));
    assert.ok(body.permissions.some((permission) => permission.id === 'sistema.preferences'));
    assert.ok(body.apps.some((app) => app.id === 'sistema'));
    assert.equal(body.appPermissions.sistema, 'sistema.access');
    assert.ok(body.session.expiresAt);
  });

  it('cerrar sesión revoca el token', async () => {
    const login = await loginAs(DEFAULT_ADMIN.username, DEFAULT_ADMIN.password);
    assert.equal(login.status, 200);
    const token = login.body.token;

    const before = await api('GET', '/api/auth/me', { token });
    assert.equal(before.status, 200);

    const logout = await api('POST', '/api/auth/logout', { token, body: {} });
    assert.equal(logout.status, 200);
    assert.equal(logout.body.ok, true);

    const after = await api('GET', '/api/auth/me', { token });
    assert.equal(after.status, 401);
    assert.equal(after.body.error.code, 'SESSION_EXPIRED');
  });

  it('protege a la cuenta administradora de plataforma contra autodesactivación o autodegradación', async () => {
    const deactivate = await api('PATCH', `/api/users/${adminUserId}`, { body: { active: false } });
    assert.equal(deactivate.status, 422);
    assert.equal(deactivate.body.error.message, 'No puedes desactivar tu propia cuenta.');

    const demote = await api('PATCH', `/api/users/${adminUserId}`, { body: { isAdmin: false } });
    assert.equal(demote.status, 422);
    assert.match(demote.body.error.message, /No puedes quitarte a ti mismo el rol de administrador/);

    const password = await api('PATCH', `/api/users/${adminUserId}`, { body: { password: 'OtraClave123' } });
    assert.equal(password.status, 422);
    assert.match(password.body.error.message, /Cambiar clave/);

    const remove = await api('DELETE', `/api/users/${adminUserId}`);
    assert.equal(remove.status, 422);
    assert.equal(remove.body.error.message, 'No puedes eliminar tu propia cuenta.');
  });
});

describe('Empresas y usuarios (plataforma multiempresa)', () => {
  const state = {};

  it('valida los datos obligatorios y el formato del registro de empresa', async () => {
    const noName = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { name: '   ' }),
    });
    assert.equal(noName.status, 422);
    assert.equal(noName.body.error.message, 'El nombre de la empresa es un campo obligatorio.');

    const badReference = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { reference: 'A' }),
    });
    assert.equal(badReference.status, 422);
    assert.match(badReference.body.error.message, /referencia/i);

    const badEmail = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { email: 'no-es-un-correo' }),
    });
    assert.equal(badEmail.status, 422);
    assert.match(badEmail.body.error.message, /correo electrónico/i);

    const badPhone = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { phone: 'llámame' }),
    });
    assert.equal(badPhone.status, 422);
    assert.match(badPhone.body.error.message, /teléfono/i);

    const badWebsite = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { website: 'no es una web' }),
    });
    assert.equal(badWebsite.status, 422);
    assert.match(badWebsite.body.error.message, /dirección web/i);

    const badWebsiteScheme = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { website: 'javascript:alert(1)' }),
    });
    assert.equal(badWebsiteScheme.status, 422);
    assert.match(badWebsiteScheme.body.error.message, /http o https/i);

    const noTaxId = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { taxId: '' }),
    });
    assert.equal(noTaxId.status, 422);
    assert.match(noTaxId.body.error.message, /identificación fiscal/i);

    const noAdmin = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { adminUsername: '' }),
    });
    assert.equal(noAdmin.status, 422);
    assert.equal(noAdmin.body.error.message, 'El usuario administrador es obligatorio.');

    const weakPassword = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { adminPassword: 'corta' }),
    });
    assert.equal(weakPassword.status, 422);
    assert.match(weakPassword.body.error.message, /clave/i);

    const unknown = await api('POST', '/api/companies', {
      body: testCompanyPayload('VAL', { extra: 'no permitido' }),
    });
    assert.equal(unknown.status, 422);
    assert.match(unknown.body.error.message, /Campo desconocido/);

    const listed = await api('GET', '/api/companies');
    assert.equal(listed.body.companies.some((company) => company.reference === `${TEST_PREFIX}-VAL`), false);
  });

  it('registra una empresa y genera su administrador con todos los accesos del catálogo', async () => {
    const payload = testCompanyPayload('A', {
      reference: `${TEST_PREFIX}-A`.toLowerCase(),
      taxId: `${TEST_PREFIX}-TAX-A`.toLowerCase(),
      email: 'CONTACTO.A@PRUEBA.TEST',
      website: 'empresa-a.ej',
    });
    const { status, body } = await api('POST', '/api/companies', { body: payload });
    assert.equal(status, 201);
    assert.ok(body.company.id > 0);
    assert.equal(body.company.name, 'Empresa Prueba A');
    assert.equal(body.company.reference, `${TEST_PREFIX}-A`, 'La referencia se normaliza en mayúsculas');
    assert.equal(body.company.taxId, `${TEST_PREFIX}-TAX-A`, 'La identificación fiscal se normaliza en mayúsculas');
    assert.equal(body.company.email, 'contacto.a@prueba.test', 'El correo se normaliza en minúsculas');
    assert.equal(body.company.address, 'Calle de Prueba 1');
    assert.equal(body.company.country, 'España');
    assert.equal(body.company.region, 'Comunidad de Madrid');
    assert.equal(body.company.city, 'Madrid');
    assert.equal(body.company.website, 'https://empresa-a.ej/', 'La dirección web se normaliza con https');
    assert.equal(body.company.phone, '+34 600 111 222');
    assert.equal(body.company.generalInfo, 'Empresa creada por las pruebas de integración.');
    assert.equal(body.company.active, true);
    assert.equal(body.company.userCount, 1);
    assert.equal(body.company.adminCount, 1);

    const admin = body.admin;
    assert.equal(admin.username, payload.adminUsername);
    assert.equal(admin.displayName, payload.adminDisplayName);
    assert.equal(admin.isAdmin, true);
    assert.equal(admin.active, true);
    assert.equal(admin.isPlatformAdmin, false);
    assert.equal(admin.companyId, body.company.id);
    assert.equal(admin.companyName, 'Empresa Prueba A');
    assert.equal(admin.companyReference, `${TEST_PREFIX}-A`);
    assert.equal(admin.email, '');
    assert.equal(admin.phone, '');

    const catalog = (await api('GET', '/api/permissions')).body.permissions.map((p) => p.id);
    assert.deepEqual([...admin.permissions].sort(), [...catalog].sort());

    const pool = await getPool();
    const rows = await pool
      .request()
      .input('id', sql.Int, admin.id)
      .query('SELECT permission FROM dbo.user_permissions WHERE user_id = @id;');
    assert.deepEqual(rows.recordset.map((row) => row.permission).sort(), [...catalog].sort());

    state.companyA = body.company;
    state.adminA = admin;
  });

  it('registra una segunda empresa con los campos opcionales vacíos', async () => {
    const { status, body } = await api('POST', '/api/companies', {
      body: {
        name: 'Empresa Prueba B',
        reference: `${TEST_PREFIX}-B`,
        taxId: `${TEST_PREFIX}-TAX-B`,
        adminUsername: `adm.${TEST_PREFIX}.b`.toLowerCase(),
        adminPassword: TEST_PASSWORD,
      },
    });
    assert.equal(status, 201);
    assert.equal(body.company.reference, `${TEST_PREFIX}-B`);
    assert.equal(body.company.address, '');
    assert.equal(body.company.country, '');
    assert.equal(body.company.region, '');
    assert.equal(body.company.city, '');
    assert.equal(body.company.website, '');
    assert.equal(body.company.phone, '');
    assert.equal(body.company.email, '');
    assert.equal(body.company.generalInfo, '');
    assert.equal(body.admin.isAdmin, true);
    assert.equal(body.admin.companyId, body.company.id);
    state.companyB = body.company;
    state.adminB = body.admin;
  });

  it('rechaza referencias, identificaciones fiscales y usuarios administradores duplicados', async () => {
    const before = (await api('GET', '/api/companies')).body.companies.length;

    const dupRef = await api('POST', '/api/companies', {
      body: testCompanyPayload('DUP', {
        reference: `${TEST_PREFIX}-A`,
        taxId: `${TEST_PREFIX}-TAX-DUP1`,
        adminUsername: `adm.${TEST_PREFIX}.dup1`.toLowerCase(),
      }),
    });
    assert.equal(dupRef.status, 409);
    assert.equal(dupRef.body.error.code, 'COMPANY_REFERENCE_TAKEN');

    const dupTax = await api('POST', '/api/companies', {
      body: testCompanyPayload('DUP', {
        reference: `${TEST_PREFIX}-DUP2`,
        taxId: `${TEST_PREFIX}-TAX-A`,
        adminUsername: `adm.${TEST_PREFIX}.dup2`.toLowerCase(),
      }),
    });
    assert.equal(dupTax.status, 409);
    assert.equal(dupTax.body.error.code, 'COMPANY_TAX_ID_TAKEN');

    const dupUser = await api('POST', '/api/companies', {
      body: testCompanyPayload('DUP', {
        reference: `${TEST_PREFIX}-DUP3`,
        taxId: `${TEST_PREFIX}-TAX-DUP3`,
        adminUsername: state.adminA.username,
      }),
    });
    assert.equal(dupUser.status, 409);
    assert.equal(dupUser.body.error.code, 'USERNAME_TAKEN');

    const afterCount = (await api('GET', '/api/companies')).body.companies.length;
    assert.equal(afterCount, before, 'Si falla la creación del administrador no debe quedar una empresa huérfana');
  });

  it('el listado de empresas incluye los datos y el recuento de usuarios', async () => {
    const { status, body } = await api('GET', '/api/companies');
    assert.equal(status, 200);
    const companyA = body.companies.find((company) => company.id === state.companyA.id);
    assert.ok(companyA);
    assert.equal(companyA.name, 'Empresa Prueba A');
    assert.equal(companyA.taxId, `${TEST_PREFIX}-TAX-A`);
    assert.equal(companyA.region, 'Comunidad de Madrid');
    assert.equal(companyA.city, 'Madrid');
    assert.equal(companyA.website, 'https://empresa-a.ej/');
    assert.equal(companyA.userCount, 1);
    assert.equal(companyA.adminCount, 1);
    assert.ok(Array.isArray(body.permissions));
    assert.equal(body.permissions[0].id, 'sistema.access');
  });

  it('el administrador de empresa inicia sesión y solo ve los datos de su empresa', async () => {
    const login = await loginAs(state.adminA.username, TEST_PASSWORD);
    assert.equal(login.status, 200);
    assert.equal(login.body.user.companyId, state.companyA.id);
    assert.equal(login.body.user.companyName, 'Empresa Prueba A');
    assert.equal(login.body.user.isPlatformAdmin, false);
    assert.equal(login.body.user.isAdmin, true);
    state.adminAToken = login.body.token;

    const users = await api('GET', '/api/users', { token: state.adminAToken });
    assert.equal(users.status, 200);
    assert.deepEqual(
      users.body.users.map((user) => user.id),
      [state.adminA.id],
    );
    assert.deepEqual(users.body.companies, []);
    assert.ok(users.body.permissions.length >= PERMISSIONS.length);

    const bootstrap = await api('GET', '/api/bootstrap', { token: state.adminAToken });
    assert.equal(bootstrap.status, 200);
    assert.equal(bootstrap.body.user.companyId, state.companyA.id);
    assert.ok(bootstrap.body.apps.some((app) => app.id === 'sistema'));
  });

  it('solo la administración de plataforma puede gestionar empresas', async () => {
    const list = await api('GET', '/api/companies', { token: state.adminAToken });
    assert.equal(list.status, 403);
    assert.equal(list.body.error.code, 'FORBIDDEN');

    const create = await api('POST', '/api/companies', {
      token: state.adminAToken,
      body: testCompanyPayload('C', {
        adminUsername: `adm.${TEST_PREFIX}.c`.toLowerCase(),
      }),
    });
    assert.equal(create.status, 403);
    assert.equal(create.body.error.code, 'FORBIDDEN');
  });

  it('el administrador de empresa crea usuarios dentro de su empresa con accesos asignables', async () => {
    const badUserEmail = await api('POST', '/api/users', {
      token: state.adminAToken,
      body: {
        username: `usr.${TEST_PREFIX}.bad1`.toLowerCase(),
        displayName: 'Correo inválido',
        email: 'no-es-un-correo',
        password: TEST_PASSWORD,
      },
    });
    assert.equal(badUserEmail.status, 422);
    assert.match(badUserEmail.body.error.message, /correo electrónico/i);

    const badUserPhone = await api('POST', '/api/users', {
      token: state.adminAToken,
      body: {
        username: `usr.${TEST_PREFIX}.bad2`.toLowerCase(),
        displayName: 'Teléfono inválido',
        phone: 'llámame',
        password: TEST_PASSWORD,
      },
    });
    assert.equal(badUserPhone.status, 422);
    assert.match(badUserPhone.body.error.message, /teléfono/i);

    const payload = {
      username: `usr.${TEST_PREFIX}.a1`.toLowerCase(),
      displayName: 'Usuario A Uno',
      email: 'USUARIO.A1@PRUEBA.TEST',
      phone: '+34 610 000 111',
      password: TEST_PASSWORD,
      permissions: ['sistema.apps'],
    };
    const { status, body } = await api('POST', '/api/users', {
      token: state.adminAToken,
      body: { ...payload, companyId: state.companyB.id },
    });
    assert.equal(status, 201);
    assert.equal(body.username, payload.username);
    assert.equal(body.companyId, state.companyA.id, 'El administrador de empresa no puede asignar otra empresa');
    assert.equal(body.isAdmin, false);
    assert.equal(body.active, true);
    assert.equal(body.email, 'usuario.a1@prueba.test', 'El correo del usuario se normaliza en minúsculas');
    assert.equal(body.phone, '+34 610 000 111');
    assert.deepEqual(body.permissions, ['sistema.access', 'sistema.apps']);
    state.userA1 = body;

    const tooMany = await api('POST', '/api/users', {
      token: state.adminAToken,
      body: {
        username: `usr.${TEST_PREFIX}.a2`.toLowerCase(),
        displayName: 'Usuario A Dos',
        password: TEST_PASSWORD,
        permissions: ['sistema.users'],
        companyId: state.companyA.id,
      },
    });
    assert.equal(tooMany.status, 201);
    assert.deepEqual(tooMany.body.permissions, ['sistema.access', 'sistema.users']);
    state.userA2 = tooMany.body;

    const adminByAdmin = await api('POST', '/api/users', {
      token: state.adminAToken,
      body: {
        username: `adm.${TEST_PREFIX}.a2`.toLowerCase(),
        displayName: 'Administrador A Dos',
        password: TEST_PASSWORD,
        isAdmin: true,
      },
    });
    assert.equal(adminByAdmin.status, 201);
    assert.equal(adminByAdmin.body.isAdmin, true);
    assert.equal(adminByAdmin.body.companyId, state.companyA.id);
    assert.deepEqual([...adminByAdmin.body.permissions].sort(), [...(await api('GET', '/api/permissions', { token: state.adminAToken })).body.permissions.map((p) => p.id)].sort());
    state.adminA2 = adminByAdmin.body;

    const missingCompany = await api('POST', '/api/users', {
      token: adminToken,
      body: {
        username: `usr.${TEST_PREFIX}.x`.toLowerCase(),
        displayName: 'Sin empresa',
        password: TEST_PASSWORD,
        permissions: ['sistema.access'],
      },
    });
    assert.equal(missingCompany.status, 422);
    assert.match(missingCompany.body.error.message, /empresa/i);

    const unknownCompany = await api('POST', '/api/users', {
      token: adminToken,
      body: {
        username: `usr.${TEST_PREFIX}.y`.toLowerCase(),
        displayName: 'Empresa inexistente',
        password: TEST_PASSWORD,
        permissions: ['sistema.access'],
        companyId: 99999999,
      },
    });
    assert.equal(unknownCompany.status, 422);
    assert.match(unknownCompany.body.error.message, /empresa seleccionada no existe/i);
  });

  it('la administración de plataforma crea usuarios eligiendo empresa', async () => {
    const { status, body } = await api('POST', '/api/users', {
      body: {
        username: `usr.${TEST_PREFIX}.b1`.toLowerCase(),
        displayName: 'Usuario B Uno',
        email: 'usuario.b1@prueba.test',
        phone: '+34 620 000 222',
        password: TEST_PASSWORD,
        companyId: state.companyB.id,
        permissions: ['sistema.access', 'sistema.preferences'],
      },
    });
    assert.equal(status, 201);
    assert.equal(body.companyId, state.companyB.id);
    assert.equal(body.companyName, 'Empresa Prueba B');
    assert.equal(body.isAdmin, false);
    assert.equal(body.email, 'usuario.b1@prueba.test');
    assert.equal(body.phone, '+34 620 000 222');
    state.userB1 = body;

    const allUsers = await api('GET', '/api/users');
    assert.equal(allUsers.status, 200);
    const ids = allUsers.body.users.map((user) => user.id);
    for (const expected of [state.adminA.id, state.adminA2.id, state.adminB.id, state.userA1.id, state.userB1.id]) {
      assert.ok(ids.includes(expected), `El listado global debe incluir el usuario ${expected}`);
    }
    assert.ok(allUsers.body.companies.some((company) => company.id === state.companyA.id));
  });

  it('aísla las empresas: un administrador no puede ver ni tocar usuarios de otra empresa', async () => {
    const patch = await api('PATCH', `/api/users/${state.userB1.id}`, {
      token: state.adminAToken,
      body: { displayName: 'Secuestrado' },
    });
    assert.equal(patch.status, 403);
    assert.equal(patch.body.error.code, 'FORBIDDEN');

    const remove = await api('DELETE', `/api/users/${state.userB1.id}`, { token: state.adminAToken });
    assert.equal(remove.status, 403);
    assert.equal(remove.body.error.code, 'FORBIDDEN');

    const untouched = (await api('GET', '/api/users')).body.users.find((user) => user.id === state.userB1.id);
    assert.equal(untouched.displayName, 'Usuario B Uno');
  });

  it('un usuario estándar solo puede usar lo que tiene permitido', async () => {
    const login = await loginAs(state.userB1.username, TEST_PASSWORD);
    assert.equal(login.status, 200);
    assert.equal(login.body.user.isAdmin, false);
    const token = login.body.token;
    state.userB1Token = token;

    const bootstrap = await api('GET', '/api/bootstrap', { token });
    assert.equal(bootstrap.status, 200);
    assert.ok(bootstrap.body.apps.some((app) => app.id === 'sistema'));

    const prefs = await api('PATCH', '/api/preferences', { token, body: { appearance: 'dark' } });
    assert.equal(prefs.status, 200, 'Tiene el acceso sistema.preferences');

    const apps = await api('PATCH', '/api/apps/sistema', { token, body: { notifications: false } });
    assert.equal(apps.status, 403, 'No tiene el acceso sistema.apps');

    const users = await api('GET', '/api/users', { token });
    assert.equal(users.status, 403);
    assert.equal(users.body.error.code, 'FORBIDDEN');

    const companies = await api('GET', '/api/companies', { token });
    assert.equal(companies.status, 403, 'Tampoco puede gestionar empresas');

    const reset = await api('POST', '/api/apps/sistema/reset', { token: adminToken, body: {} });
    assert.equal(reset.status, 200);
  });

  it('un gestor de usuarios no administrador no puede crear administradores ni conceder accesos que no tiene', async () => {
    const login = await loginAs(state.userA2.username, TEST_PASSWORD);
    assert.equal(login.status, 200);
    const token = login.body.token;

    const createAdmin = await api('POST', '/api/users', {
      token,
      body: {
        username: `adm.${TEST_PREFIX}.x`.toLowerCase(),
        displayName: 'No permitido',
        password: TEST_PASSWORD,
        isAdmin: true,
      },
    });
    assert.equal(createAdmin.status, 403);
    assert.equal(createAdmin.body.error.code, 'FORBIDDEN');

    const extraPermission = await api('POST', '/api/users', {
      token,
      body: {
        username: `usr.${TEST_PREFIX}.x`.toLowerCase(),
        displayName: 'No permitido',
        password: TEST_PASSWORD,
        permissions: ['sistema.preferences'],
      },
    });
    assert.equal(extraPermission.status, 403);
    assert.equal(extraPermission.body.error.code, 'FORBIDDEN');

    const allowed = await api('POST', '/api/users', {
      token,
      body: {
        username: `usr.${TEST_PREFIX}.a3`.toLowerCase(),
        displayName: 'Usuario A Tres',
        password: TEST_PASSWORD,
        permissions: ['sistema.access'],
      },
    });
    assert.equal(allowed.status, 201);
    assert.equal(allowed.body.companyId, state.companyA.id);
    state.userA3 = allowed.body;

    const selfEdit = await api('PATCH', `/api/users/${state.userA2.id}`, {
      token,
      body: { displayName: 'Yo mismo' },
    });
    assert.equal(selfEdit.status, 403);
    assert.match(selfEdit.body.error.message, /tu propia cuenta/i);
  });

  it('actualizar accesos, desactivar y reactivar una cuenta aplica los cambios y revoca sesiones', async () => {
    const loginA1 = await loginAs(state.userA1.username, TEST_PASSWORD);
    assert.equal(loginA1.status, 200);
    const tokenA1 = loginA1.body.token;

    const updated = await api('PATCH', `/api/users/${state.userA1.id}`, {
      token: state.adminAToken,
      body: {
        displayName: 'Usuario A Uno (editado)',
        email: 'Nuevo.A1@Prueba.Test',
        phone: '+34 610 999 888',
        permissions: ['sistema.users'],
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.displayName, 'Usuario A Uno (editado)');
    assert.equal(updated.body.email, 'nuevo.a1@prueba.test');
    assert.equal(updated.body.phone, '+34 610 999 888');
    assert.deepEqual(updated.body.permissions, ['sistema.access', 'sistema.users']);

    // La sesión abierta sigue siendo válida y ve los accesos nuevos al instante.
    const me = await api('GET', '/api/auth/me', { token: tokenA1 });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'nuevo.a1@prueba.test');
    assert.equal(me.body.user.phone, '+34 610 999 888');
    assert.deepEqual(me.body.user.permissions, ['sistema.access', 'sistema.users']);

    const off = await api('PATCH', `/api/users/${state.userA1.id}`, {
      token: state.adminAToken,
      body: { active: false },
    });
    assert.equal(off.status, 200);
    assert.equal(off.body.active, false);

    const revoked = await api('GET', '/api/auth/me', { token: tokenA1 });
    assert.equal(revoked.status, 401);
    assert.equal(revoked.body.error.code, 'SESSION_EXPIRED');

    const disabledLogin = await loginAs(state.userA1.username, TEST_PASSWORD);
    assert.equal(disabledLogin.status, 403);
    assert.equal(disabledLogin.body.error.code, 'USER_DISABLED');

    const on = await api('PATCH', `/api/users/${state.userA1.id}`, {
      token: state.adminAToken,
      body: { active: true },
    });
    assert.equal(on.status, 200);
    assert.equal(on.body.active, true);

    const enabledLogin = await loginAs(state.userA1.username, TEST_PASSWORD);
    assert.equal(enabledLogin.status, 200);
    state.userA1Token = enabledLogin.body.token;
  });

  it('cambiar la clave propia exige la actual, invalida las demás sesiones y permite entrar con la nueva', async () => {
    const login1 = await loginAs(state.userB1.username, TEST_PASSWORD);
    const login2 = await loginAs(state.userB1.username, TEST_PASSWORD);
    assert.equal(login1.status, 200);
    assert.equal(login2.status, 200);
    const token1 = login1.body.token;
    const token2 = login2.body.token;

    const wrong = await api('POST', '/api/auth/password', {
      token: token1,
      body: { currentPassword: 'Incorrecta123', newPassword: 'NuevaClave456' },
    });
    assert.equal(wrong.status, 422);
    assert.equal(wrong.body.error.message, 'La clave actual no es correcta.');

    const weak = await api('POST', '/api/auth/password', {
      token: token1,
      body: { currentPassword: TEST_PASSWORD, newPassword: 'corta' },
    });
    assert.equal(weak.status, 422);
    assert.match(weak.body.error.message, /clave/i);

    const changed = await api('POST', '/api/auth/password', {
      token: token1,
      body: { currentPassword: TEST_PASSWORD, newPassword: 'NuevaClave456' },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.ok, true);

    const kept = await api('GET', '/api/auth/me', { token: token1 });
    assert.equal(kept.status, 200, 'La sesión desde la que se cambia la clave sigue activa');
    const other = await api('GET', '/api/auth/me', { token: token2 });
    assert.equal(other.status, 401, 'Las demás sesiones de la cuenta se cierran');

    const oldPassword = await loginAs(state.userB1.username, TEST_PASSWORD);
    assert.equal(oldPassword.status, 401);
    const newPassword = await loginAs(state.userB1.username, 'NuevaClave456');
    assert.equal(newPassword.status, 200);
    state.userB1Password = 'NuevaClave456';
  });

  it('protege al último administrador activo de cada empresa', async () => {
    // adminA2 intenta quitarse su propio rol: no puede editar su propia cuenta.
    const loginA2 = await loginAs(state.adminA2.username, TEST_PASSWORD);
    assert.equal(loginA2.status, 200);
    const tokenA2 = loginA2.body.token;
    state.adminA2Token = tokenA2;

    const selfDemote = await api('PATCH', `/api/users/${state.adminA2.id}`, {
      token: tokenA2,
      body: { isAdmin: false },
    });
    assert.equal(selfDemote.status, 403);
    assert.match(selfDemote.body.error.message, /tu propia cuenta/i);
    assert.match(selfDemote.body.error.message, /Cambia tu clave desde tu cuenta/);

    // El administrador A2 degrada al administrador A original.
    const demoteA = await api('PATCH', `/api/users/${state.adminA.id}`, {
      token: tokenA2,
      body: { isAdmin: false },
    });
    assert.equal(demoteA.status, 200);
    assert.equal(demoteA.body.isAdmin, false);
    assert.deepEqual(demoteA.body.permissions, [], 'Al retirar el rol sin indicar accesos, queda sin accesos');

    // Ahora A2 es la última persona administradora activa de la empresa A:
    // ni la administración de plataforma puede degradarla o desactivarla.
    const demoteLast = await api('PATCH', `/api/users/${state.adminA2.id}`, {
      token: adminToken,
      body: { isAdmin: false },
    });
    assert.equal(demoteLast.status, 422);
    assert.match(demoteLast.body.error.message, /al menos un administrador activo en la empresa/i);

    const deactivateLast = await api('PATCH', `/api/users/${state.adminA2.id}`, {
      token: adminToken,
      body: { active: false },
    });
    assert.equal(deactivateLast.status, 422);
    assert.match(deactivateLast.body.error.message, /al menos un administrador activo en la empresa/i);

    const deleteLast = await api('DELETE', `/api/users/${state.adminA2.id}`, { token: adminToken });
    assert.equal(deleteLast.status, 422);
    assert.match(deleteLast.body.error.message, /al menos un administrador activo en la empresa/i);

    // El administrador original perdió sus accesos: las rutas protegidas responden 403.
    const demotedUsers = await api('GET', '/api/users', { token: state.adminAToken });
    assert.equal(demotedUsers.status, 403);
    assert.equal(demotedUsers.body.error.code, 'FORBIDDEN');

    // Un administrador puede volver a conceder el rol y recuperar todos los accesos.
    const restored = await api('PATCH', `/api/users/${state.adminA.id}`, {
      token: tokenA2,
      body: { isAdmin: true },
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.isAdmin, true);
    assert.ok(restored.body.permissions.includes('sistema.users'));
  });

  it('elimina usuarios y cierra sus sesiones', async () => {
    const deleted = await api('DELETE', `/api/users/${state.userA3.id}`, { token: state.adminAToken });
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body, { ok: true, id: state.userA3.id });

    const again = await api('DELETE', `/api/users/${state.userA3.id}`, { token: state.adminAToken });
    assert.equal(again.status, 404);
    assert.equal(again.body.error.code, 'NOT_FOUND');

    const login = await loginAs(state.userA3.username, TEST_PASSWORD);
    assert.equal(login.status, 401);
    assert.equal(login.body.error.code, 'INVALID_CREDENTIALS');
  });

  it('un administrador de empresa no puede eliminarse a sí mismo', async () => {
    const selfDelete = await api('DELETE', `/api/users/${state.adminA2.id}`, { token: state.adminA2Token });
    assert.equal(selfDelete.status, 422);
    assert.equal(selfDelete.body.error.message, 'No puedes eliminar tu propia cuenta.');
  });
});

/* ───────────────────────────── Charlas ───────────────────────────── */

describe('Charlas (mensajería interna)', () => {
  const st = {};
  const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  // PNG mínimo de 1×1 pixel (válido por sus bytes mágicos).
  const PNG_1PX =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  async function imageRequest(path, token) {
    const init = { method: 'GET' };
    if (token) init.headers = { Authorization: `Bearer ${token}` };
    const response = await fetch(baseUrl + path, init);
    const buffer = Buffer.from(await response.arrayBuffer());
    return { status: response.status, type: response.headers.get('content-type'), buffer };
  }

  async function createCompany(suffix) {
    const payload = testCompanyPayload(suffix, {
      reference: `${TEST_PREFIX}-CH${suffix}`.toLowerCase(),
      taxId: `${TEST_PREFIX}-TAX-CH${suffix}`.toLowerCase(),
      adminUsername: `adm.${TEST_PREFIX}.ch${suffix}`.toLowerCase(),
      adminDisplayName: `Admin Charlas ${suffix}`,
    });
    const { status, body } = await api('POST', '/api/companies', { body: payload });
    assert.equal(status, 201, `La empresa de pruebas ${suffix} debe crearse`);
    return body;
  }

  async function createUser(username, displayName, companyId) {
    const { status, body } = await api('POST', '/api/users', {
      body: { username, displayName, password: TEST_PASSWORD, companyId },
    });
    assert.equal(status, 201, `El usuario ${username} debe crearse`);
    return body;
  }

  async function login(username) {
    const { status, body } = await loginAs(username, TEST_PASSWORD);
    assert.equal(status, 200, `La cuenta ${username} debe poder iniciar sesión`);
    return body.token;
  }

  async function sendMessage(token, recipientId, payload) {
    return api('POST', '/api/charlas/messages', { token, body: { recipientId, ...payload } });
  }

  before(async () => {
    const companyX = await createCompany('X');
    st.companyX = companyX.company;
    st.adminX = companyX.admin;
    st.adminXToken = await login(st.adminX.username);

    const companyY = await createCompany('Y');
    st.companyY = companyY.company;
    st.adminY = companyY.admin;
    st.adminYToken = await login(st.adminY.username);

    st.userX = await createUser(
      `usr.${TEST_PREFIX}.chx`.toLowerCase(),
      'Usuario Charlas X',
      st.companyX.id,
    );
    st.userXToken = await login(st.userX.username);

    st.userY = await createUser(
      `usr.${TEST_PREFIX}.chy`.toLowerCase(),
      'Usuario Charlas Y',
      st.companyY.id,
    );
    st.userYToken = await login(st.userY.username);

    st.userX2 = await createUser(
      `usr.${TEST_PREFIX}.chx2`.toLowerCase(),
      'Usuario Charlas X Dos',
      st.companyX.id,
    );
  });

  it('la aplicación Charlas viene sembrada, activa y anclada al Dock', async () => {
    const { status, body } = await api('GET', '/api/apps');
    assert.equal(status, 200);
    const app = body.find((item) => item.id === 'charlas');
    assert.ok(app, 'La app «charlas» debe estar sembrada en dbo.apps');
    assert.equal(app.name, 'Charlas');
    assert.equal(app.icon, 'charlas');
    assert.equal(app.enabled, true);
    assert.equal(app.pinnedToDock, true);
    assert.equal(app.notifications, true);
    assert.equal(app.rememberWindow, true);
    assert.equal(app.defaultWidth, 980);
    assert.equal(app.defaultHeight, 660);
    assert.equal(app.minWidth, 700);
    assert.equal(app.minHeight, 480);
  });

  it('un usuario ve su empresa y la administración, nunca otras empresas', async () => {
    const { status, body } = await api('GET', '/api/charlas/conversations', { token: st.userXToken });
    assert.equal(status, 200);
    const ids = body.conversations.map((item) => item.user.id);

    assert.ok(ids.includes(st.adminX.id), 'Debe ver al administrador de su empresa');
    assert.ok(ids.includes(adminUserId), 'Debe ver a la administración de la plataforma');
    assert.ok(!ids.includes(st.userY.id), 'No debe ver usuarios de otra empresa');
    assert.ok(!ids.includes(st.adminY.id), 'No debe ver al administrador de otra empresa');

    const platform = body.conversations.find((item) => item.user.id === adminUserId);
    assert.equal(platform.user.isPlatformAdmin, true);
    assert.equal(platform.user.canSend, true);
    assert.equal(platform.unreadCount, 0);
    assert.equal(body.totalUnread, 0);
    assert.equal(body.limits.maxBodyLength, 2000);
    assert.equal(body.limits.maxImageBytes, 2 * 1024 * 1024);
    assert.deepEqual([...body.limits.imageMimeTypes], ['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

    // La administración de plataforma ve a todos los usuarios activos.
    const adminsView = await api('GET', '/api/charlas/conversations');
    const adminIds = adminsView.body.conversations.map((item) => item.user.id);
    assert.ok(adminIds.includes(st.userX.id));
    assert.ok(adminIds.includes(st.userY.id));
    assert.ok(adminIds.includes(st.userX2.id));
  });

  it('permite mensajes de texto en la misma empresa y marcarlos como leídos', async () => {
    const send = await sendMessage(st.userXToken, st.adminX.id, {
      body: 'Hola, ¿recibes este mensaje?',
    });
    assert.equal(send.status, 201);
    assert.ok(send.body.message.id > 0);
    assert.equal(send.body.message.mine, true);
    assert.equal(send.body.message.senderId, st.userX.id);
    assert.equal(send.body.message.recipientId, st.adminX.id);
    assert.equal(send.body.message.senderName, 'Usuario Charlas X');
    assert.equal(send.body.message.readAt, null);
    assert.equal(send.body.message.image, null);
    st.firstMessageId = send.body.message.id;

    const convs = await api('GET', '/api/charlas/conversations', { token: st.adminXToken });
    const entry = convs.body.conversations.find((item) => item.user.id === st.userX.id);
    assert.ok(entry, 'La conversación debe aparecer en el listado');
    assert.equal(entry.unreadCount, 1);
    assert.equal(entry.lastMessage.body, 'Hola, ¿recibes este mensaje?');
    assert.equal(entry.lastMessage.mine, false);

    const unread = await api('GET', '/api/charlas/unread', { token: st.adminXToken });
    assert.equal(unread.status, 200);
    assert.equal(unread.body.totalUnread, 1);
    assert.equal(unread.body.items[0].userId, st.userX.id);
    assert.equal(unread.body.items[0].senderName, 'Usuario Charlas X');

    const thread = await api('GET', `/api/charlas/conversations/${st.userX.id}/messages`, {
      token: st.adminXToken,
    });
    assert.equal(thread.status, 200);
    assert.equal(thread.body.counterpart.id, st.userX.id);
    assert.equal(thread.body.counterpart.canSend, true);
    assert.ok(thread.body.messages.some((item) => item.id === st.firstMessageId && !item.mine));

    const read = await api('POST', `/api/charlas/conversations/${st.userX.id}/read`, {
      token: st.adminXToken,
    });
    assert.equal(read.status, 200);
    assert.equal(read.body.read, 1);
    assert.equal(read.body.totalUnread, 0);

    const after = await api('GET', '/api/charlas/unread', { token: st.adminXToken });
    assert.equal(after.body.totalUnread, 0);

    const repeat = await api('POST', `/api/charlas/conversations/${st.userX.id}/read`, {
      token: st.adminXToken,
    });
    assert.equal(repeat.body.read, 0, 'Marcar de nuevo no debe contar mensajes ya leídos');
  });

  it('impide escribirse a uno mismo, a otra empresa y a cuentas inexistentes', async () => {
    const self = await sendMessage(st.userXToken, st.userX.id, { body: 'Nota para mí mismo' });
    assert.equal(self.status, 422);
    assert.equal(self.body.error.code, 'VALIDATION_ERROR');
    assert.match(self.body.error.message, /ti mismo/);

    const other = await sendMessage(st.userXToken, st.userY.id, { body: 'Hola, ¿me oyes?' });
    assert.equal(other.status, 403);
    assert.equal(other.body.error.code, 'CHARLA_FORBIDDEN');
    assert.match(other.body.error.message, /otra empresa/);

    const missing = await sendMessage(st.userXToken, 999999999, { body: '¿Hay alguien?' });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, 'NOT_FOUND');
  });

  it('la administración de plataforma escribe a cualquier empresa y recibe mensajes de todos', async () => {
    const cross = await sendMessage(adminToken, st.userY.id, {
      body: 'Mensaje desde la administración de la plataforma.',
    });
    assert.equal(cross.status, 201, 'La plataforma puede escribir a otra empresa');
    assert.equal(cross.body.message.senderId, adminUserId);
    assert.equal(cross.body.message.senderName, 'Administrador');

    const back = await sendMessage(st.userYToken, adminUserId, { body: 'Recibido, gracias.' });
    assert.equal(back.status, 201, 'Cualquier usuario puede escribir a la plataforma');

    const unread = await api('GET', '/api/charlas/unread');
    assert.equal(unread.body.totalUnread, 1);
    const item = unread.body.items.find((entry) => entry.userId === st.userY.id);
    assert.ok(item, 'El mensaje de la empresa Y debe contabilizarse');
    assert.equal(item.senderName, 'Usuario Charlas Y');
    assert.equal(item.unreadCount, 1);

    // Una empresa no puede leer ni escribir a la otra.
    const blocked = await sendMessage(st.adminYToken, st.userX.id, { body: 'Intento cruzado' });
    assert.equal(blocked.status, 403);

    const read = await api('POST', `/api/charlas/conversations/${st.userY.id}/read`);
    assert.equal(read.body.read, 1);
    assert.equal(read.body.totalUnread, 0);
  });

  it('valida el contenido: vacío, límite de caracteres y campos desconocidos', async () => {
    const empty = await sendMessage(st.userXToken, st.adminX.id, { body: '     ' });
    assert.equal(empty.status, 422);
    assert.match(empty.body.error.message, /Escribe un mensaje o adjunta una imagen/);

    const tooLong = await sendMessage(st.userXToken, st.adminX.id, { body: 'x'.repeat(2001) });
    assert.equal(tooLong.status, 422);
    assert.match(tooLong.body.error.message, /2000 caracteres/);

    const unknown = await api('POST', '/api/charlas/messages', {
      token: st.userXToken,
      body: { recipientId: st.adminX.id, body: 'Hola', deleted: true },
    });
    assert.equal(unknown.status, 422);
    assert.match(unknown.body.error.message, /Campo desconocido/);

    const notObject = await api('POST', '/api/charlas/messages', { token: st.userXToken, raw: '[]' });
    assert.equal(notObject.status, 422);

    const valid = await sendMessage(st.userXToken, st.adminX.id, { body: 'x'.repeat(2000) });
    assert.equal(valid.status, 201, 'Un mensaje de 2000 caracteres debe aceptarse');
    await api('POST', `/api/charlas/conversations/${st.userX.id}/read`, { token: st.adminXToken });
  });

  it('envía imágenes dentro del límite y las sirve solo a los participantes', async () => {
    const send = await sendMessage(st.userXToken, st.adminX.id, {
      image: { data: `data:image/png;base64,${PNG_1PX}`, fileName: 'captura.png' },
    });
    assert.equal(send.status, 201);
    assert.equal(send.body.message.body, '');
    assert.equal(send.body.message.image.mimeType, 'image/png');
    assert.equal(send.body.message.image.fileName, 'captura.png');
    assert.ok(send.body.message.image.size > 0);
    assert.match(send.body.message.image.url, /^\/api\/charlas\/messages\/\d+\/image$/);
    st.imageMessageId = send.body.message.id;

    const asRecipient = await imageRequest(
      `/api/charlas/messages/${st.imageMessageId}/image`,
      st.adminXToken,
    );
    assert.equal(asRecipient.status, 200);
    assert.match(asRecipient.type, /image\/png/);
    assert.ok(asRecipient.buffer.subarray(0, 8).equals(PNG_MAGIC), 'Debe devolver los bytes PNG');

    const asSender = await imageRequest(
      `/api/charlas/messages/${st.imageMessageId}/image`,
      st.userXToken,
    );
    assert.equal(asSender.status, 200);

    const asStranger = await imageRequest(
      `/api/charlas/messages/${st.imageMessageId}/image`,
      st.userYToken,
    );
    assert.equal(asStranger.status, 404, 'Un tercero no debe acceder a la imagen');

    const noSession = await imageRequest(`/api/charlas/messages/${st.imageMessageId}/image`, null);
    assert.equal(noSession.status, 401);

    await api('POST', `/api/charlas/conversations/${st.userX.id}/read`, { token: st.adminXToken });
  });

  it('rechaza imágenes de más de 2 MB, formatos no admitidos y datos inválidos', async () => {
    const tooBig = Buffer.concat([PNG_MAGIC, Buffer.alloc(2 * 1024 * 1024 + 64)]);
    const big = await sendMessage(st.userXToken, st.adminX.id, {
      image: { data: tooBig.toString('base64'), fileName: 'grande.png' },
    });
    assert.equal(big.status, 422);
    assert.match(big.body.error.message, /2 MB/);

    const notImage = await sendMessage(st.userXToken, st.adminX.id, {
      image: { data: Buffer.from('esto no es una imagen').toString('base64'), fileName: 'nota.txt' },
    });
    assert.equal(notImage.status, 422);
    assert.match(notImage.body.error.message, /Formato de imagen no admitido/);

    const broken = await sendMessage(st.userXToken, st.adminX.id, {
      image: { data: '%%%esto-no-es-base64%%%', fileName: 'rota.png' },
    });
    assert.equal(broken.status, 422);
    assert.match(broken.body.error.message, /formato válido/);

    const nothing = await sendMessage(st.userXToken, st.adminX.id, { body: '' });
    assert.equal(nothing.status, 422);
  });

  it('pagina el historial con afterId', async () => {
    const first = await sendMessage(adminToken, st.userX.id, { body: 'Primer mensaje' });
    assert.equal(first.status, 201);
    const second = await sendMessage(adminToken, st.userX.id, { body: 'Segundo mensaje' });
    assert.equal(second.status, 201);

    const page = await api(
      'GET',
      `/api/charlas/conversations/${adminUserId}/messages?afterId=${first.body.message.id}`,
      { token: st.userXToken },
    );
    assert.equal(page.status, 200);
    assert.deepEqual(
      page.body.messages.map((item) => item.id),
      [second.body.message.id],
      'afterId debe devolver solo los mensajes posteriores',
    );

    const full = await api('GET', `/api/charlas/conversations/${adminUserId}/messages`, {
      token: st.userXToken,
    });
    assert.ok(full.body.messages.length >= 2);
    assert.equal(full.body.totalUnread, 2);

    const read = await api('POST', `/api/charlas/conversations/${adminUserId}/read`, {
      token: st.userXToken,
    });
    assert.equal(read.body.read, 2);
    assert.equal(read.body.totalUnread, 0);
  });

  it('no existe borrado de mensajes ni bloqueo de usuarios', async () => {
    const message = await sendMessage(st.userXToken, st.adminX.id, { body: 'Mensaje permanente' });
    assert.equal(message.status, 201);
    const id = message.body.message.id;

    const remove = await api('DELETE', `/api/charlas/messages/${id}`);
    assert.equal(remove.status, 404);
    assert.equal(remove.body.error.code, 'NOT_FOUND');

    const removeBody = await api('POST', `/api/charlas/messages/${id}/delete`, { body: {} });
    assert.equal(removeBody.status, 404);

    const block = await api('POST', '/api/charlas/block', { body: { userId: st.adminX.id } });
    assert.equal(block.status, 404);

    const blockedList = await api('GET', '/api/charlas/blocked');
    assert.equal(blockedList.status, 404);

    const removeConversation = await api('DELETE', `/api/charlas/conversations/${st.userX.id}`);
    assert.equal(removeConversation.status, 404);

    const thread = await api('GET', `/api/charlas/conversations/${st.userX.id}/messages`, {
      token: st.adminXToken,
    });
    assert.ok(
      thread.body.messages.some((item) => item.id === id),
      'El mensaje debe seguir existiendo: no hay borrado',
    );

    await api('POST', `/api/charlas/conversations/${st.userX.id}/read`, { token: st.adminXToken });
  });

  it('una conversación ajena responde 403 si no hay historial en común', async () => {
    const peek = await api('GET', `/api/charlas/conversations/${st.userX.id}/messages`, {
      token: st.adminYToken,
    });
    assert.equal(peek.status, 403);
    assert.equal(peek.body.error.code, 'CHARLA_FORBIDDEN');

    const read = await api('POST', `/api/charlas/conversations/${st.userX.id}/read`, {
      token: st.adminYToken,
    });
    assert.equal(read.status, 200);
    assert.equal(read.body.read, 0);

    const stranger = await api('GET', '/api/charlas/conversations', { token: st.adminYToken });
    const ids = stranger.body.conversations.map((item) => item.user.id);
    assert.ok(!ids.includes(st.userX.id), 'No debe aparecer en sus conversaciones');
    assert.ok(ids.includes(st.userY.id));
  });

  it('una cuenta inactiva deja de recibir mensajes', async () => {
    const patch = await api('PATCH', `/api/users/${st.userX2.id}`, { body: { active: false } });
    assert.equal(patch.status, 200);

    const send = await sendMessage(st.userXToken, st.userX2.id, { body: '¿Sigues ahí?' });
    assert.equal(send.status, 422);
    assert.match(send.body.error.message, /no está activa/);

    const convs = await api('GET', '/api/charlas/conversations', { token: st.userXToken });
    const ids = convs.body.conversations.map((item) => item.user.id);
    assert.ok(!ids.includes(st.userX2.id), 'Una cuenta inactiva sin historial no es contacto');

    const restore = await api('PATCH', `/api/users/${st.userX2.id}`, { body: { active: true } });
    assert.equal(restore.status, 200);
  });

  it('conserva el historial de una cuenta eliminada como solo lectura', async () => {
    const temp = await createUser(
      `usr.${TEST_PREFIX}.chtemp`.toLowerCase(),
      'Usuario Charlas Temporal',
      st.companyX.id,
    );
    st.tempUser = temp;

    const send = await sendMessage(st.userXToken, temp.id, {
      body: 'Este historial debe conservarse.',
    });
    assert.equal(send.status, 201);

    const remove = await api('DELETE', `/api/users/${temp.id}`);
    assert.equal(remove.status, 200);

    const convs = await api('GET', '/api/charlas/conversations', { token: st.userXToken });
    const entry = convs.body.conversations.find((item) => item.user.id === temp.id);
    assert.ok(entry, 'La conversación debe conservarse tras eliminar la cuenta');
    assert.equal(entry.user.exists, false);
    assert.equal(entry.user.canSend, false);
    assert.equal(entry.user.displayName, 'Usuario Charlas Temporal');
    assert.equal(entry.lastMessage.body, 'Este historial debe conservarse.');

    const thread = await api('GET', `/api/charlas/conversations/${temp.id}/messages`, {
      token: st.userXToken,
    });
    assert.equal(thread.status, 200);
    assert.equal(thread.body.counterpart.exists, false);
    assert.equal(thread.body.counterpart.canSend, false);
    assert.equal(thread.body.counterpart.displayName, 'Usuario Charlas Temporal');
    assert.equal(thread.body.messages.length, 1);

    const again = await sendMessage(st.userXToken, temp.id, { body: '¿Sigues?' });
    assert.equal(again.status, 404);

    await api('POST', `/api/charlas/conversations/${temp.id}/read`, { token: st.userXToken });
  });

  it('lista los mensajes del día del usuario para el widget de Charlas', async () => {
    const mine = await sendMessage(st.userXToken, st.adminX.id, {
      body: `${TEST_PREFIX}-HOY-1`,
    });
    assert.equal(mine.status, 201);
    const reply = await sendMessage(st.adminXToken, st.userX.id, {
      body: `${TEST_PREFIX}-HOY-2`,
    });
    assert.equal(reply.status, 201);
    const outsider = await sendMessage(st.userYToken, st.adminY.id, {
      body: `${TEST_PREFIX}-HOY-AJENO`,
    });
    assert.equal(outsider.status, 201);

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const range = `from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`;

    const today = await api('GET', `/api/charlas/today?${range}`, { token: st.userXToken });
    assert.equal(today.status, 200);
    assert.ok(Array.isArray(today.body.items));
    assert.ok(today.body.items.length >= 2);
    assert.equal(today.body.total, today.body.items.length);
    const ids = today.body.items.map((item) => item.id);
    assert.ok(ids.includes(mine.body.message.id), 'Incluye los mensajes enviados por el usuario');
    assert.ok(ids.includes(reply.body.message.id), 'Incluye los mensajes recibidos por el usuario');
    assert.ok(
      !ids.includes(outsider.body.message.id),
      'No incluye mensajes de conversaciones ajenas',
    );
    assert.ok(
      ids.indexOf(reply.body.message.id) < ids.indexOf(mine.body.message.id),
      'Los mensajes más recientes aparecen primero',
    );

    const sent = today.body.items.find((item) => item.id === mine.body.message.id);
    assert.equal(sent.mine, true);
    assert.equal(sent.counterpartId, st.adminX.id);
    assert.equal(sent.counterpartName, 'Admin Charlas X');
    assert.equal(sent.body, `${TEST_PREFIX}-HOY-1`);
    assert.equal(sent.hasImage, false);

    const received = today.body.items.find((item) => item.id === reply.body.message.id);
    assert.equal(received.mine, false);
    assert.equal(received.counterpartId, st.adminX.id);
    assert.equal(received.counterpartName, 'Admin Charlas X');
    assert.equal(received.body, `${TEST_PREFIX}-HOY-2`);

    const futureStart = new Date(end);
    const futureEnd = new Date(end);
    futureEnd.setDate(futureEnd.getDate() + 1);
    const future = await api(
      'GET',
      `/api/charlas/today?from=${encodeURIComponent(futureStart.toISOString())}&to=${encodeURIComponent(futureEnd.toISOString())}`,
      { token: st.userXToken },
    );
    assert.equal(future.status, 200);
    assert.equal(future.body.total, 0);
    assert.deepEqual(future.body.items, []);

    const invalid = await api('GET', '/api/charlas/today?from=no-es-fecha', {
      token: st.userXToken,
    });
    assert.equal(invalid.status, 422);
    assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');

    const reversed = await api(
      'GET',
      `/api/charlas/today?from=${encodeURIComponent(end.toISOString())}&to=${encodeURIComponent(start.toISOString())}`,
      { token: st.userXToken },
    );
    assert.equal(reversed.status, 422);
  });

  it('la API de Charlas exige sesión iniciada', async () => {
    const conversations = await api('GET', '/api/charlas/conversations', { token: null });
    assert.equal(conversations.status, 401);
    assert.equal(conversations.body.error.code, 'UNAUTHENTICATED');

    const unread = await api('GET', '/api/charlas/unread', { token: null });
    assert.equal(unread.status, 401);

    const today = await api('GET', '/api/charlas/today', { token: null });
    assert.equal(today.status, 401);

    const send = await api('POST', '/api/charlas/messages', {
      token: null,
      body: { recipientId: 1, body: 'Hola' },
    });
    assert.equal(send.status, 401);
  });
});

describe('Noticias (publicaciones de la plataforma)', () => {
  const st = {};
  const PNG_1PX =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const NEWS_TITLE = `${TEST_PREFIX}-NOTICIA-1`;

  async function imageRequest(path, token) {
    const init = { method: 'GET' };
    if (token) init.headers = { Authorization: `Bearer ${token}` };
    const response = await fetch(baseUrl + path, init);
    const buffer = Buffer.from(await response.arrayBuffer());
    return { status: response.status, type: response.headers.get('content-type'), buffer };
  }

  before(async () => {
    const payload = testCompanyPayload('NW', {
      reference: `${TEST_PREFIX}-NW`.toLowerCase(),
      taxId: `${TEST_PREFIX}-TAX-NW`.toLowerCase(),
      adminUsername: `adm.${TEST_PREFIX}.nw`.toLowerCase(),
      adminDisplayName: 'Admin Noticias',
    });
    const created = await api('POST', '/api/companies', { body: payload });
    assert.equal(created.status, 201, 'La empresa de pruebas de Noticias debe crearse');
    st.company = created.body.company;
    st.companyAdmin = created.body.admin;

    const user = await api('POST', '/api/users', {
      body: {
        username: `usr.${TEST_PREFIX}.nw`.toLowerCase(),
        displayName: 'Usuario Noticias',
        password: TEST_PASSWORD,
        companyId: st.company.id,
      },
    });
    assert.equal(user.status, 201, 'El usuario de pruebas de Noticias debe crearse');
    st.user = user.body;
    const login = await loginAs(st.user.username, TEST_PASSWORD);
    assert.equal(login.status, 200, 'El usuario de Noticias debe poder iniciar sesión');
    st.userToken = login.body.token;
  });

  it('la app Noticias viene sembrada y el Dock ordena Charlas, Noticias, Tareas y Sistema', async () => {
    const { status, body } = await api('GET', '/api/apps');
    assert.equal(status, 200);
    const ids = body.map((item) => item.id);
    assert.deepEqual(ids.slice(0, 4), ['charlas', 'noticias', 'tareas', 'sistema']);
    const app = body.find((item) => item.id === 'noticias');
    assert.ok(app, 'La app «noticias» debe estar sembrada en dbo.apps');
    assert.equal(app.name, 'Noticias');
    assert.equal(app.icon, 'noticias');
    assert.equal(app.enabled, true);
    assert.equal(app.pinnedToDock, true);
    assert.equal(app.defaultWidth, 900);
    assert.equal(app.defaultHeight, 680);
    assert.equal(app.minWidth, 640);
    assert.equal(app.minHeight, 460);
  });

  it('cualquier sesión lista las noticias y canPublish distingue a la administración', async () => {
    const anon = await api('GET', '/api/noticias', { token: null });
    assert.equal(anon.status, 401);

    const regular = await api('GET', '/api/noticias', { token: st.userToken });
    assert.equal(regular.status, 200);
    assert.equal(regular.body.canPublish, false);
    assert.ok(Array.isArray(regular.body.items));
    assert.equal(regular.body.limits.maxTitleLength, 140);
    assert.equal(regular.body.limits.maxBodyLength, 4000);
    assert.equal(regular.body.limits.maxImageBytes, 2 * 1024 * 1024);
    assert.deepEqual([...regular.body.limits.imageMimeTypes], [
      'image/jpeg',
      'image/png',
      'image/gif',
      'image/webp',
    ]);

    const admin = await api('GET', '/api/noticias');
    assert.equal(admin.status, 200);
    assert.equal(admin.body.canPublish, true);
  });

  it('solo la administración de plataforma publica y se valida el contenido', async () => {
    const forbidden = await api('POST', '/api/noticias', {
      token: st.userToken,
      body: { title: 'No permitido', body: 'Texto' },
    });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.error.code, 'FORBIDDEN');

    const noTitle = await api('POST', '/api/noticias', { body: { title: '   ', body: 'Texto' } });
    assert.equal(noTitle.status, 422);
    const empty = await api('POST', '/api/noticias', { body: { title: 'Solo título' } });
    assert.equal(empty.status, 422);
    const longTitle = await api('POST', '/api/noticias', {
      body: { title: 'x'.repeat(141), body: 'Texto' },
    });
    assert.equal(longTitle.status, 422);
    const unknown = await api('POST', '/api/noticias', {
      body: { title: 'Título', body: 'Texto', extra: 1 },
    });
    assert.equal(unknown.status, 422);
    const badImage = await api('POST', '/api/noticias', {
      body: {
        title: 'Imagen inválida',
        body: 'Texto',
        image: { data: Buffer.from('no-es-imagen').toString('base64'), fileName: 'x.png' },
      },
    });
    assert.equal(badImage.status, 422);
  });

  it('publica una noticia con imagen y avisa automáticamente por Charlas', async () => {
    const before = await api('GET', '/api/charlas/unread', { token: st.userToken });
    assert.equal(before.status, 200);
    const baseUnread = before.body.totalUnread;

    const publish = await api('POST', '/api/noticias', {
      body: {
        title: NEWS_TITLE,
        body: 'Contenido de la noticia de pruebas.',
        image: { data: PNG_1PX, fileName: 'aviso.png' },
      },
    });
    assert.equal(publish.status, 201);
    const news = publish.body.news;
    assert.ok(news.id > 0);
    assert.equal(news.title, NEWS_TITLE);
    assert.equal(news.body, 'Contenido de la noticia de pruebas.');
    assert.equal(news.authorId, adminUserId);
    assert.equal(news.authorName, DEFAULT_ADMIN.displayName);
    assert.equal(news.image.mimeType, 'image/png');
    assert.equal(news.image.fileName, 'aviso.png');
    assert.match(news.image.url, /^\/api\/noticias\/\d+\/image$/);
    assert.ok(publish.body.notified >= 1);

    const list = await api('GET', '/api/noticias', { token: st.userToken });
    assert.equal(list.status, 200);
    assert.equal(list.body.items[0].id, news.id);
    assert.equal(list.body.items[0].title, NEWS_TITLE);

    // La imagen es visible para cualquier usuario autenticado.
    const image = await imageRequest(news.image.url, st.userToken);
    assert.equal(image.status, 200);
    assert.equal(image.type, 'image/png');
    assert.ok(image.buffer.equals(Buffer.from(PNG_1PX, 'base64')));
    const anonImage = await imageRequest(news.image.url, null);
    assert.equal(anonImage.status, 401);

    // Aviso automático en Charlas enviado por la administración.
    const unread = await api('GET', '/api/charlas/unread', { token: st.userToken });
    assert.equal(unread.status, 200);
    assert.equal(unread.body.totalUnread, baseUnread + 1);
    const fromAdmin = unread.body.items.find((item) => item.userId === adminUserId);
    assert.ok(fromAdmin, 'Debe aparecer un mensaje sin leer de la administración');
    assert.match(fromAdmin.latestMessage.body, /Nueva noticia publicada/);
    assert.ok(fromAdmin.latestMessage.body.includes(NEWS_TITLE));

    const thread = await api('GET', `/api/charlas/conversations/${adminUserId}/messages`, {
      token: st.userToken,
    });
    assert.equal(thread.status, 200);
    const last = thread.body.messages[thread.body.messages.length - 1];
    assert.equal(last.senderId, adminUserId);
    assert.equal(last.recipientId, st.user.id);
    assert.equal(last.mine, false);
    assert.ok(last.body.includes(NEWS_TITLE));

    // La administración no se envía el aviso a sí misma.
    const adminUnread = await api('GET', '/api/charlas/unread');
    assert.ok(!adminUnread.body.items.some((item) => item.userId === adminUserId));

    await api('POST', `/api/charlas/conversations/${adminUserId}/read`, { token: st.userToken });
  });

  it('permite publicar solo texto y rechaza imágenes inexistentes o mayores de 2 MB', async () => {
    const publish = await api('POST', '/api/noticias', {
      body: { title: `${TEST_PREFIX}-SOLO-TEXTO`, body: 'Noticia sin imagen.' },
    });
    assert.equal(publish.status, 201);
    assert.equal(publish.body.news.image, null);

    const imageMissing = await imageRequest(
      `/api/noticias/${publish.body.news.id}/image`,
      st.userToken,
    );
    assert.equal(imageMissing.status, 404);
    const notFound = await imageRequest('/api/noticias/999999999/image', st.userToken);
    assert.equal(notFound.status, 404);

    const big = Buffer.alloc(2 * 1024 * 1024 + 1);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(big);
    const tooBig = await api('POST', '/api/noticias', {
      body: {
        title: `${TEST_PREFIX}-GRANDE`,
        body: 'Demasiado grande',
        image: { data: big.toString('base64'), fileName: 'grande.png' },
      },
    });
    assert.equal(tooBig.status, 422);
    assert.match(tooBig.body.error.message, /2 MB/);
  });
});

describe('Tareas (lista personal por usuario)', () => {
  const st = {};

  before(async () => {
    const payload = testCompanyPayload('TA', {
      reference: `${TEST_PREFIX}-TA`.toLowerCase(),
      taxId: `${TEST_PREFIX}-TAX-TA`.toLowerCase(),
      adminUsername: `adm.${TEST_PREFIX}.ta`.toLowerCase(),
      adminDisplayName: 'Admin Tareas',
    });
    const created = await api('POST', '/api/companies', { body: payload });
    assert.equal(created.status, 201, 'La empresa de pruebas de Tareas debe crearse');
    st.company = created.body.company;
    st.companyAdmin = created.body.admin;

    const user = await api('POST', '/api/users', {
      body: {
        username: `usr.${TEST_PREFIX}.ta`.toLowerCase(),
        displayName: 'Usuario Tareas',
        password: TEST_PASSWORD,
        companyId: st.company.id,
      },
    });
    assert.equal(user.status, 201, 'El usuario de pruebas de Tareas debe crearse');
    st.user = user.body;
    const login = await loginAs(st.user.username, TEST_PASSWORD);
    assert.equal(login.status, 200, 'El usuario de Tareas debe poder iniciar sesión');
    st.userToken = login.body.token;
  });

  it('la app Tareas viene sembrada y el Dock ordena Charlas, Noticias, Tareas y Sistema', async () => {
    const { status, body } = await api('GET', '/api/apps');
    assert.equal(status, 200);
    const ids = body.map((item) => item.id);
    assert.deepEqual(ids.slice(0, 4), ['charlas', 'noticias', 'tareas', 'sistema']);
    const app = body.find((item) => item.id === 'tareas');
    assert.ok(app, 'La app «tareas» debe estar sembrada en dbo.apps');
    assert.equal(app.name, 'Tareas');
    assert.equal(app.icon, 'tareas');
    assert.equal(app.enabled, true);
    assert.equal(app.pinnedToDock, true);
    assert.equal(app.defaultWidth, 860);
    assert.equal(app.defaultHeight, 640);
    assert.equal(app.minWidth, 540);
    assert.equal(app.minHeight, 420);
    assert.equal(app.autoStart, false);
  });

  it('exige sesión para listar, crear o actualizar tareas', async () => {
    assert.equal((await api('GET', '/api/tareas', { token: null })).status, 401);
    assert.equal(
      (
        await api('POST', '/api/tareas', {
          token: null,
          body: { title: `${TEST_PREFIX}-TAR-ANON`, dueDate: '2026-12-31' },
        })
      ).status,
      401,
    );
    assert.equal(
      (await api('PATCH', '/api/tareas/1', { token: null, body: { completed: true } })).status,
      401,
    );
  });

  it('valida nombre, fecha, descripción y el ajuste de estado', async () => {
    const noTitle = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: '   ', dueDate: '2026-12-31' },
    });
    assert.equal(noTitle.status, 422);
    const longTitle = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: 'x'.repeat(141), dueDate: '2026-12-31' },
    });
    assert.equal(longTitle.status, 422);
    const noDate = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: `${TEST_PREFIX}-TAR-SIN-FECHA` },
    });
    assert.equal(noDate.status, 422);
    const badDate = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: `${TEST_PREFIX}-TAR-MALA-FECHA`, dueDate: '2026-02-30' },
    });
    assert.equal(badDate.status, 422);
    const longDescription = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: `${TEST_PREFIX}-TAR-DESCRIPCION`, dueDate: '2026-12-31', description: 'x'.repeat(1001) },
    });
    assert.equal(longDescription.status, 422);
    const unknown = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: `${TEST_PREFIX}-TAR-EXTRA`, dueDate: '2026-12-31', priority: 'alta' },
    });
    assert.equal(unknown.status, 422);

    const badPatch = await api('PATCH', '/api/tareas/1', {
      token: st.userToken,
      body: { title: 'No permitido' },
    });
    assert.equal(badPatch.status, 422);
    const notBoolean = await api('PATCH', '/api/tareas/1', {
      token: st.userToken,
      body: { completed: 'sí' },
    });
    assert.equal(notBoolean.status, 422);
    const emptyPatch = await api('PATCH', '/api/tareas/1', {
      token: st.userToken,
      body: {},
    });
    assert.equal(emptyPatch.status, 422);
  });

  it('cada usuario gestiona sus propias tareas y las concluidas quedan al final', async () => {
    const titleA = `${TEST_PREFIX}-TAR-A`;
    const titleB = `${TEST_PREFIX}-TAR-B`;
    const titleC = `${TEST_PREFIX}-TAR-C`;

    const createB = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: {
        title: `  ${titleB}   con espacios  `,
        description: 'Revisar el informe\nmensual.',
        dueDate: '2027-01-15',
      },
    });
    assert.equal(createB.status, 201);
    assert.equal(createB.body.task.title, `${titleB} con espacios`);
    assert.equal(createB.body.task.description, 'Revisar el informe\nmensual.');
    assert.equal(createB.body.task.dueDate, '2027-01-15');
    assert.equal(createB.body.task.completed, false);
    assert.equal(createB.body.task.completedAt, null);
    assert.equal(createB.body.task.userId, st.user.id);

    const createA = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: titleA, description: '', dueDate: '2026-12-01' },
    });
    assert.equal(createA.status, 201);
    assert.equal(createA.body.task.description, '');

    const createC = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: titleC, dueDate: '2027-02-01' },
    });
    assert.equal(createC.status, 201);

    // La administración también puede usar Tareas y tiene su propia lista.
    const adminTask = await api('POST', '/api/tareas', {
      body: { title: `${TEST_PREFIX}-TAR-ADMIN`, dueDate: '2026-12-20' },
    });
    assert.equal(adminTask.status, 201);

    const list = await api('GET', '/api/tareas', { token: st.userToken });
    assert.equal(list.status, 200);
    assert.deepEqual(
      list.body.items.map((item) => item.title),
      [titleA, `${titleB} con espacios`, titleC],
      'Las pendientes se ordenan por fecha ascendente',
    );
    assert.equal(list.body.items.some((item) => item.title === `${TEST_PREFIX}-TAR-ADMIN`), false);
    assert.deepEqual(list.body.counts, { total: 3, pending: 3, completed: 0 });

    const adminList = await api('GET', '/api/tareas');
    assert.equal(adminList.status, 200);
    assert.ok(adminList.body.items.some((item) => item.id === adminTask.body.task.id));
    assert.equal(adminList.body.items.some((item) => item.id === createA.body.task.id), false);

    // Ajenas o inexistentes: 404.
    const foreign = await api('PATCH', `/api/tareas/${createA.body.task.id}`, {
      body: { completed: true },
    });
    assert.equal(foreign.status, 404);
    const foreignFromUser = await api('PATCH', `/api/tareas/${adminTask.body.task.id}`, {
      token: st.userToken,
      body: { completed: true },
    });
    assert.equal(foreignFromUser.status, 404);
    const missing = await api('PATCH', '/api/tareas/999999999', {
      token: st.userToken,
      body: { completed: true },
    });
    assert.equal(missing.status, 404);
    const badId = await api('PATCH', '/api/tareas/abc', {
      token: st.userToken,
      body: { completed: true },
    });
    assert.equal(badId.status, 404);

    // Concluir una tarea temprana la manda al final de la lista.
    const done = await api('PATCH', `/api/tareas/${createA.body.task.id}`, {
      token: st.userToken,
      body: { completed: true },
    });
    assert.equal(done.status, 200);
    assert.equal(done.body.task.completed, true);
    assert.ok(done.body.task.completedAt, 'Debe registrar la fecha de conclusión');

    const ordered = await api('GET', '/api/tareas', { token: st.userToken });
    assert.equal(ordered.status, 200);
    assert.deepEqual(
      ordered.body.items.map((item) => item.title),
      [`${titleB} con espacios`, titleC, titleA],
      'La concluida queda al final aunque su fecha sea anterior',
    );
    assert.equal(ordered.body.items[2].completed, true);
    assert.deepEqual(ordered.body.counts, { total: 3, pending: 2, completed: 1 });

    // Volver a pendiente la reinserta según su fecha y limpia completedAt.
    const reopen = await api('PATCH', `/api/tareas/${createA.body.task.id}`, {
      token: st.userToken,
      body: { completed: false },
    });
    assert.equal(reopen.status, 200);
    assert.equal(reopen.body.task.completed, false);
    assert.equal(reopen.body.task.completedAt, null);
    const afterReopen = await api('GET', '/api/tareas', { token: st.userToken });
    assert.deepEqual(
      afterReopen.body.items.map((item) => item.title),
      [titleA, `${titleB} con espacios`, titleC],
    );
    assert.deepEqual(afterReopen.body.counts, { total: 3, pending: 3, completed: 0 });
  });

  it('el resumen para el indicador del Dock controla pendientes y fechas', async () => {
    const isoDate = (offsetDays) => {
      const date = new Date();
      date.setDate(date.getDate() + offsetDays);
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    assert.equal((await api('GET', '/api/tareas/summary', { token: null })).status, 401);

    const before = await api('GET', '/api/tareas/summary', { token: st.userToken });
    assert.equal(before.status, 200);
    for (const key of ['total', 'pending', 'completed', 'overdue', 'dueToday']) {
      assert.equal(typeof before.body[key], 'number', `El resumen debe incluir "${key}"`);
    }
    assert.equal(before.body.pending + before.body.completed, before.body.total);

    const overdueTask = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: `${TEST_PREFIX}-TAR-VENCIDA`, dueDate: isoDate(-1) },
    });
    assert.equal(overdueTask.status, 201);
    const todayTask = await api('POST', '/api/tareas', {
      token: st.userToken,
      body: { title: `${TEST_PREFIX}-TAR-HOY`, dueDate: isoDate(0) },
    });
    assert.equal(todayTask.status, 201);

    const during = await api('GET', '/api/tareas/summary', { token: st.userToken });
    assert.equal(during.status, 200);
    assert.equal(during.body.pending, before.body.pending + 2);
    assert.equal(during.body.overdue, before.body.overdue + 1);
    assert.equal(during.body.dueToday, before.body.dueToday + 1);
    assert.equal(during.body.completed, before.body.completed);
    assert.ok(Array.isArray(during.body.today), 'El resumen debe incluir la lista de tareas de hoy');
    assert.ok(
      during.body.today.some((item) => item.id === todayTask.body.task.id && item.title === `${TEST_PREFIX}-TAR-HOY`),
      'La tarea con fecha de hoy aparece en la lista del widget',
    );
    assert.ok(
      !during.body.today.some((item) => item.id === overdueTask.body.task.id),
      'La tarea vencida no aparece como tarea de hoy',
    );

    const list = await api('GET', '/api/tareas', { token: st.userToken });
    assert.equal(list.body.counts.pending, during.body.pending);

    const completed = await api('PATCH', `/api/tareas/${overdueTask.body.task.id}`, {
      token: st.userToken,
      body: { completed: true },
    });
    assert.equal(completed.status, 200);

    const after = await api('GET', '/api/tareas/summary', { token: st.userToken });
    assert.equal(after.status, 200);
    assert.equal(after.body.pending, before.body.pending + 1);
    assert.equal(after.body.overdue, before.body.overdue);
    assert.equal(after.body.dueToday, before.body.dueToday + 1);
    assert.equal(after.body.completed, before.body.completed + 1);
    assert.ok(
      after.body.today.some((item) => item.id === todayTask.body.task.id),
      'Concluir una vencida no quita la tarea de hoy del widget',
    );

    const completedToday = await api('PATCH', `/api/tareas/${todayTask.body.task.id}`, {
      token: st.userToken,
      body: { completed: true },
    });
    assert.equal(completedToday.status, 200);
    const last = await api('GET', '/api/tareas/summary', { token: st.userToken });
    assert.equal(last.status, 200);
    assert.equal(last.body.pending, before.body.pending);
    assert.equal(last.body.dueToday, before.body.dueToday);
    assert.equal(last.body.completed, before.body.completed + 2);
    assert.ok(
      !last.body.today.some((item) => item.id === todayTask.body.task.id),
      'Al concluir la tarea de hoy desaparece de la lista del widget',
    );

    // El resumen es personal: la administración no ve estas tareas.
    const adminSummary = await api('GET', '/api/tareas/summary');
    assert.equal(adminSummary.status, 200);
    assert.equal(typeof adminSummary.body.pending, 'number');
  });
});
