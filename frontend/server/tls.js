/**
 * TLS local para el servidor del frontend.
 *
 * Estructura de certificados (todo generado en local, nada de material secreto
 * en el repositorio):
 *
 *   certs/ca.crt, certs/ca.key        → Autoridad Certificadora local de Dinamic OS
 *                                        (compartida por backend y frontend)
 *   certs/server.crt, server.key      → Certificado del servidor, firmado por la CA
 *                                        (válido para localhost, 127.0.0.1 y ::1)
 *
 * Si los archivos no existen se generan automáticamente. Los navegadores
 * mostrarán un aviso hasta que se confíe en `certs/ca.crt` (ver README:
 * `npm run certs:trust` en macOS). Con la CA confiada, HTTPS local es válido
 * también para la PWA y su service worker.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { X509Certificate } from 'node:crypto';
import path from 'node:path';
import selfsigned from 'selfsigned';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const CA_DAYS = 3650;
const LEAF_DAYS = 365;

async function readPair(certPath, keyPath) {
  const [cert, key] = await Promise.all([readFile(certPath, 'utf8'), readFile(keyPath, 'utf8')]);
  if (cert.includes('BEGIN CERTIFICATE') && key.includes('PRIVATE KEY')) return { cert, key };
  throw new Error('Certificado TLS incompleto o no válido.');
}

async function readCa(caCertPath, caKeyPath) {
  try {
    return await readPair(caCertPath, caKeyPath);
  } catch (error) {
    if (error?.code === 'ENOENT' || String(error?.message || '').includes('incompleto')) return null;
    throw error;
  }
}

function issuedBy(cert, caCert) {
  try {
    const leaf = new X509Certificate(cert);
    const ca = new X509Certificate(caCert);
    return leaf.checkIssued(ca) && leaf.verify(ca.publicKey);
  } catch {
    return false;
  }
}

async function writeSecure(filePath, content, mode) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content, { mode });
}

async function createCa(caCertPath, caKeyPath, log) {
  const now = Date.now();
  const pems = await selfsigned.generate(
    [
      { name: 'commonName', value: 'Dinamic OS Local CA' },
      { name: 'organizationName', value: 'Dinamic OS' },
    ],
    {
      keySize: 2048,
      algorithm: 'sha256',
      notBeforeDate: new Date(now - ONE_DAY_MS),
      notAfterDate: new Date(now + CA_DAYS * ONE_DAY_MS),
      extensions: [
        { name: 'basicConstraints', cA: true, pathLenConstraint: 0, critical: true },
        { name: 'keyUsage', keyCertSign: true, cRLSign: true, digitalSignature: true, critical: true },
      ],
    },
  );
  await writeSecure(caCertPath, pems.cert, 0o644);
  await writeSecure(caKeyPath, pems.private, 0o600);
  log(`[tls] CA local generada en ${caCertPath}`);
  return { cert: pems.cert, key: pems.private };
}

async function createLeaf({ certPath, keyPath, ca, log }) {
  const now = Date.now();
  const pems = await selfsigned.generate(
    [
      { name: 'commonName', value: 'localhost' },
      { name: 'organizationName', value: 'Dinamic OS' },
    ],
    {
      keySize: 2048,
      algorithm: 'sha256',
      notBeforeDate: new Date(now - ONE_DAY_MS),
      notAfterDate: new Date(now + LEAF_DAYS * ONE_DAY_MS),
      ca: { key: ca.key, cert: ca.cert },
      extensions: [
        { name: 'basicConstraints', cA: false },
        { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
        { name: 'extKeyUsage', serverAuth: true },
        {
          name: 'subjectAltName',
          altNames: [
            { type: 2, value: 'localhost' },
            { type: 7, value: '127.0.0.1' },
            { type: 7, value: '::1' },
          ],
        },
      ],
    },
  );
  await writeSecure(certPath, pems.cert, 0o644);
  await writeSecure(keyPath, pems.private, 0o600);
  log(`[tls] Certificado del servidor firmado por la CA local: ${certPath}`);
  return { cert: pems.cert, key: pems.private };
}

/**
 * Devuelve { cert, key, caCert, caKey, certPath, keyPath, caCertPath, caKeyPath,
 * generated, caGenerated }.
 *
 * - Si faltan la CA o el certificado, se generan (solo lo que haga falta).
 * - Si el certificado existe pero no está firmado por la CA, se regenera.
 * - Con `force: true` se regenera la CA y el certificado del servidor.
 */
export async function ensureCertificates({
  certPath,
  keyPath,
  caCertPath,
  caKeyPath,
  force = false,
  log = () => {},
} = {}) {
  if (!certPath || !keyPath) throw new Error('Faltan las rutas del certificado y la clave TLS.');
  if (!caCertPath || !caKeyPath) throw new Error('Faltan las rutas de la CA local (caCertPath / caKeyPath).');

  let ca = force ? null : await readCa(caCertPath, caKeyPath);
  let caGenerated = false;

  if (!force) {
    try {
      const existing = await readPair(certPath, keyPath);
      // Un certificado válido debe estar firmado por la CA local actual.
      if (ca && issuedBy(existing.cert, ca.cert)) {
        return {
          ...existing,
          caCert: ca.cert,
          caKey: ca.key,
          certPath,
          keyPath,
          caCertPath,
          caKeyPath,
          generated: false,
          caGenerated: false,
        };
      }
    } catch (error) {
      if (error?.code !== 'ENOENT' && !String(error?.message || '').includes('incompleto')) throw error;
    }
  }

  if (!ca) {
    ca = await createCa(caCertPath, caKeyPath, log);
    caGenerated = true;
  }

  const leaf = await createLeaf({ certPath, keyPath, ca, log });
  return {
    ...leaf,
    caCert: ca.cert,
    caKey: ca.key,
    certPath,
    keyPath,
    caCertPath,
    caKeyPath,
    generated: true,
    caGenerated,
  };
}
