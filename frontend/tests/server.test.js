/**
 * Pruebas del módulo frontend de Dinamic OS.
 *
 * No necesitan SQL Server: arrancan el servidor del escritorio en un puerto
 * libre (HTTP y HTTPS) y verifican los archivos estáticos, la PWA, la
 * configuración de runtime (/config.js), la CSP y la derivación de la URL del
 * backend.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp, startServer } from '../server/index.js';
import { ensureCertificates } from '../server/tls.js';
import { readProductVersion, VERSION_PATTERN } from '../server/version.js';

let baseUrl = '';
let server;
let serverPort = 0;

function request(url, { method = 'GET', headers = {}, rejectUnauthorized = false } = {}) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? https : http;
    const req = client.request(url, { method, headers, rejectUnauthorized }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(data);
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode, headers: res.headers, body: json, text: data });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function parseConfig(code) {
  const fakeWindow = {};
  // eslint-disable-next-line no-new-func
  const win = new Function('window', `${code}\nreturn window.__DINAMIC_CONFIG__;`)(fakeWindow);
  return win;
}

before(async () => {
  const started = await startServer({ port: 0, host: '127.0.0.1', https: false, silent: true });
  server = started.server;
  baseUrl = started.url;
  serverPort = started.port;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

describe('Escritorio y recursos estáticos', () => {
  it('sirve el escritorio en / e /index.html con /config.js antes del módulo principal', async () => {
    for (const route of ['/', '/index.html']) {
      const res = await request(baseUrl + route, { headers: { Accept: 'text/html' } });
      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'], /text\/html/);
      assert.equal(res.headers['cache-control'], 'no-cache');
      assert.match(res.text, /<div id="shell"/);
      assert.match(res.text, /<div id="boot-screen"/);
      const configPos = res.text.indexOf('<script src="/config.js"></script>');
      const mainPos = res.text.indexOf('<script type="module" src="/js/main.js"></script>');
      assert.ok(configPos > 0, 'Debe cargar /config.js');
      assert.ok(mainPos > configPos, '/config.js debe cargarse antes que /js/main.js');
    }
  });

  it('incluye cabeceras de seguridad y CSP con el origen de la API en connect-src', async () => {
    const res = await request(baseUrl + '/');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(res.headers['x-powered-by'], undefined);
    const csp = res.headers['content-security-policy'];
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /connect-src 'self' http:\/\/127\.0\.0\.1:3000/);
  });

  it('sirve los recursos estáticos con cache-control adecuado', async () => {
    const css = await request(baseUrl + '/css/base.css');
    assert.equal(css.status, 200);
    assert.match(css.headers['content-type'], /text\/css/);
    assert.equal(css.headers['cache-control'], 'no-cache');

    const img = await request(baseUrl + '/assets/icons/icon-192.png');
    assert.equal(img.status, 200);
    assert.match(img.headers['cache-control'], /max-age=86400/);
  });

  it('una ruta de interfaz desconocida devuelve el escritorio si el cliente acepta HTML', async () => {
    const html = await request(baseUrl + '/ajustes/inexistente', { headers: { Accept: 'text/html' } });
    assert.equal(html.status, 200);
    assert.match(html.headers['content-type'], /text\/html/);

    const json = await request(baseUrl + '/ajustes/inexistente', { headers: { Accept: 'application/json' } });
    assert.equal(json.status, 404);
    assert.equal(json.body.error.code, 'NOT_FOUND');
  });

  it('el frontend no expone la API: /api/health es 404 JSON', async () => {
    const res = await request(baseUrl + '/api/health', { headers: { Accept: 'application/json' } });
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });
});

describe('Configuración de runtime (/config.js)', () => {
  it('deriva la URL del backend desde el host de la petición', async () => {
    const res = await request(`${baseUrl}/config.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/javascript/);
    assert.equal(res.headers['cache-control'], 'no-store');
    const config = parseConfig(res.text);
    assert.equal(config.apiBase, 'http://127.0.0.1:3000/api');
    assert.match(config.version, VERSION_PATTERN);
    assert.equal(config.version, readProductVersion());
  });

  it('respeta el encabezado Host y el puerto de backend configurado', async () => {
    const app = createApp({ backendPort: 3100, apiUrl: null });
    const testServer = http.createServer(app);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = testServer.address();
      const res = await request(`http://127.0.0.1:${port}/config.js`, {
        headers: { Host: 'localhost:8080' },
      });
      assert.equal(res.status, 200);
      assert.equal(parseConfig(res.text).apiBase, 'http://localhost:3100/api');
      const csp = (
        await request(`http://127.0.0.1:${port}/`, { headers: { Host: 'localhost:8080' } })
      ).headers['content-security-policy'];
      assert.match(csp, /connect-src 'self' http:\/\/localhost:3100/);
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
    }
  });

  it('usa API_URL fija cuando está definida', async () => {
    const app = createApp({ apiUrl: 'https://api.dinamic.test/api/', version: 'Alpha 99.0101.0000' });
    const testServer = http.createServer(app);
    await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = testServer.address();
      const res = await request(`http://127.0.0.1:${port}/config.js`);
      const config = parseConfig(res.text);
      assert.equal(config.apiBase, 'https://api.dinamic.test/api');
      assert.equal(config.version, 'Alpha 99.0101.0000');
      const csp = (await request(`http://127.0.0.1:${port}/`)).headers['content-security-policy'];
      assert.match(csp, /connect-src 'self' https:\/\/api\.dinamic\.test/);
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
    }
  });
});

describe('PWA: manifest y service worker', () => {
  it('sirve el manifest y el service worker con sus cabeceras', async () => {
    const manifest = await request(baseUrl + '/manifest.webmanifest');
    assert.equal(manifest.status, 200);
    assert.match(manifest.headers['content-type'], /application\/manifest\+json/);
    assert.equal(manifest.body.name, 'Dinamic OS');
    assert.equal(manifest.body.display, 'standalone');
    assert.ok(manifest.body.icons.some((icon) => icon.sizes === '512x512'));

    const sw = await request(baseUrl + '/sw.js');
    assert.equal(sw.status, 200);
    assert.match(sw.headers['content-type'], /javascript/);
    assert.equal(sw.headers['service-worker-allowed'], '/');
    assert.match(sw.headers['cache-control'], /no-store/);
    assert.match(sw.text, /const PRECACHE = \[/);
    assert.match(sw.text, /'\/config\.js'/);
  });

  it('la versión de la caché del service worker usa el esquema Alpha', async () => {
    const sw = await request(baseUrl + '/sw.js');
    const match = sw.text.match(/const VERSION = '([^']+)';/);
    assert.ok(match, 'Debe existir const VERSION en sw.js');
    assert.match(match[1], /^dinamic-os-alpha-\d{2}\.\d{4}\.\d{4}$/);
    assert.ok(!/dinamic-os-v\d/.test(sw.text), 'No deben quedar restos del esquema de versión anterior');
  });

  it('todos los recursos precacheados por el service worker existen', async () => {
    const sw = await request(baseUrl + '/sw.js');
    const code = sw.text;
    const start = code.indexOf('const PRECACHE = [');
    const end = code.indexOf('];', start);
    const block = code.slice(start, end);
    const literals = [...block.matchAll(/'(\/[^']*)'/g)].map((m) => m[1]);
    // INDEX_KEY y CONFIG_KEY se declaran como constantes y se usan en la lista.
    assert.match(code, /const INDEX_KEY = '\/index\.html';/);
    assert.match(code, /const CONFIG_KEY = '\/config\.js';/);
    const unique = [...new Set([...literals, '/index.html', '/config.js'])];
    assert.ok(unique.length >= 42, `Se esperaban al menos 42 recursos precacheados, hay ${unique.length}`);
    assert.ok(unique.includes('/config.js'));
    for (const url of unique) {
      const res = await request(baseUrl + url);
      assert.equal(res.status, 200, `El recurso precacheado ${url} debe existir`);
      assert.ok(res.text.length > 0, `${url} no debe estar vacío`);
    }
  });
});

describe('HTTPS local del frontend', () => {
  it('arranca un servidor HTTPS con certificado autofirmado y sirve el escritorio y config.js', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'dinamic-os-frontend-tls-'));
    let httpsServer;
    try {
      const tls = await ensureCertificates({
        certPath: path.join(tmpDir, 'server.crt'),
        keyPath: path.join(tmpDir, 'server.key'),
        caCertPath: path.join(tmpDir, 'ca.crt'),
        caKeyPath: path.join(tmpDir, 'ca.key'),
      });
      const started = await startServer({
        port: 0,
        host: '127.0.0.1',
        https: true,
        silent: true,
        tls: {
          certPath: tls.certPath,
          keyPath: tls.keyPath,
          caCertPath: tls.caCertPath,
          caKeyPath: tls.caKeyPath,
        },
        apiUrl: 'https://127.0.0.1:3000/api',
      });
      httpsServer = started.server;
      assert.equal(started.protocol, 'https');
      assert.equal(started.https, true);
      assert.match(started.url, /^https:\/\/127\.0\.0\.1:\d+$/);

      const index = await request(`${started.url}/`);
      assert.equal(index.status, 200);
      assert.match(index.text, /<script src="\/config\.js"><\/script>/);
      assert.match(
        index.headers['content-security-policy'],
        /connect-src 'self' https:\/\/127\.0\.0\.1:3000/,
      );

      const config = parseConfig((await request(`${started.url}/config.js`)).text);
      assert.equal(config.apiBase, 'https://127.0.0.1:3000/api');
      assert.match(config.version, VERSION_PATTERN);

      const sw = await request(`${started.url}/sw.js`);
      assert.equal(sw.status, 200);
      assert.match(sw.text, /const VERSION = 'dinamic-os-alpha-/);
    } finally {
      if (httpsServer) await new Promise((resolve) => httpsServer.close(resolve));
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('el puerto del frontend por defecto es 8080', async () => {
    const { config } = await import('../server/config.js');
    // Sin frontend/.env, el valor por defecto debe ser 8080 (el .env local puede sobrescribirlo).
    assert.ok(Number.isInteger(config.port));
    if (!process.env.PORT) assert.equal(config.port, 8080);
  });
});
