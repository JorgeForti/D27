/**
 * Pruebas de TLS local del backend: generación del certificado autofirmado y
 * arranque real del servidor HTTPS (sin depender de SQL Server).
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { X509Certificate } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { ensureCertificates } from '../src/tls.js';
import { formatVersion, VERSION_PATTERN } from '../src/version.js';

let tmpDir;
let server;
let baseUrl;
let tls;
let caCertPath;
let caKeyPath;

function httpsGet(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { rejectUnauthorized: false }, (res) => {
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
  });
}

before(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), 'dinamic-os-tls-'));
  const certPath = path.join(tmpDir, 'server.crt');
  const keyPath = path.join(tmpDir, 'server.key');
  caCertPath = path.join(tmpDir, 'ca.crt');
  caKeyPath = path.join(tmpDir, 'ca.key');
  tls = await ensureCertificates({ certPath, keyPath, caCertPath, caKeyPath });
  server = https.createServer({ cert: tls.cert, key: tls.key }, createApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `https://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

describe('HTTPS local del backend', () => {
  it('genera una CA local y un certificado del servidor firmado por ella, y los reutiliza', async () => {
    assert.equal(tls.generated, true);
    assert.equal(tls.caGenerated, true);
    assert.match(tls.cert, /^-----BEGIN CERTIFICATE-----/);
    assert.match(tls.key, /PRIVATE KEY-----/);
    assert.equal(await readFile(tls.certPath, 'utf8'), tls.cert);
    assert.equal(await readFile(tls.keyPath, 'utf8'), tls.key);
    assert.equal(await readFile(tls.caCertPath, 'utf8'), tls.caCert);

    const leaf = new X509Certificate(tls.cert);
    const ca = new X509Certificate(tls.caCert);
    assert.equal(leaf.checkIssued(ca), true, 'El certificado del servidor debe estar emitido por la CA local');
    assert.equal(leaf.verify(ca.publicKey), true, 'La firma del certificado debe verificar con la clave pública de la CA');
    assert.equal(ca.ca, true, 'La CA debe estar marcada como CA');
    assert.match(leaf.subjectAltName, /localhost/);
    assert.match(leaf.subjectAltName, /127\.0\.0\.1/);

    const again = await ensureCertificates({ certPath: tls.certPath, keyPath: tls.keyPath, caCertPath, caKeyPath });
    assert.equal(again.generated, false);
    assert.equal(again.caGenerated, false);
    assert.equal(again.cert, tls.cert);
    assert.equal(again.caCert, tls.caCert);

    // Si el certificado del servidor falta pero la CA existe, se reutiliza la CA.
    const regeneratedLeaf = await ensureCertificates({
      certPath: path.join(tmpDir, 'otro.crt'),
      keyPath: path.join(tmpDir, 'otro.key'),
      caCertPath,
      caKeyPath,
    });
    assert.equal(regeneratedLeaf.generated, true);
    assert.equal(regeneratedLeaf.caGenerated, false);
    assert.equal(regeneratedLeaf.caCert, tls.caCert);
    assert.equal(new X509Certificate(regeneratedLeaf.cert).checkIssued(ca), true);

    // Con force se renueva todo (CA y certificado).
    const renewed = await ensureCertificates({ certPath: tls.certPath, keyPath: tls.keyPath, caCertPath, caKeyPath, force: true });
    assert.equal(renewed.generated, true);
    assert.equal(renewed.caGenerated, true);
    assert.notEqual(renewed.key, tls.key);
    assert.notEqual(renewed.caCert, tls.caCert);
    assert.equal(new X509Certificate(renewed.cert).checkIssued(new X509Certificate(renewed.caCert)), true);
  });

  it('sirve la API por HTTPS en un puerto libre', async () => {
    assert.match(baseUrl, /^https:\/\/127\.0\.0\.1:\d+$/);
    const res = await httpsGet(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /application\/json/);
    assert.equal(res.body.service, 'dinamic-os-backend');
    assert.match(res.body.version, VERSION_PATTERN);

    const notFound = await httpsGet(`${baseUrl}/index.html`);
    assert.equal(notFound.status, 404);
    assert.equal(notFound.body.error.code, 'NOT_FOUND');
  });

  it('formatea la versión como «Alpha YY.MMDD.HHSS»', () => {
    const version = formatVersion(new Date(2026, 11, 27, 9, 5, 42));
    assert.equal(version, 'Alpha 26.1227.0942');
    assert.match(version, VERSION_PATTERN);
    // MMDD: el mes va antes que el día (3 de enero → 0103) y HHSS usa hora y segundos.
    assert.equal(formatVersion(new Date(2027, 0, 3, 23, 59, 7)), 'Alpha 27.0103.2307');
  });
});
