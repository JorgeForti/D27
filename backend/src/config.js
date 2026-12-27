import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { readProductVersion } from './version.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/** Raíz del módulo backend (donde viven .env, certs/, sql/…). */
const moduleRoot = path.resolve(__dirname, '..');

// El .env se lee siempre junto al módulo backend, sin depender del cwd.
dotenv.config({ path: path.join(moduleRoot, '.env'), quiet: true });

function toInt(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function toList(value) {
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

const https = toBool(process.env.HTTPS, false);
const protocol = https ? 'https' : 'http';

export const config = Object.freeze({
  env: process.env.NODE_ENV || 'development',
  moduleRoot,
  host: process.env.HOST || '127.0.0.1',
  port: toInt(process.env.PORT, 3000),
  https,
  appName: 'Dinamic OS',
  version: readProductVersion(),
  /** URL pública del frontend (solo informativa, para el endpoint raíz y logs). */
  frontendUrl: (process.env.FRONTEND_URL || `${protocol}://localhost:8080`).replace(/\/+$/, ''),
  tls: Object.freeze({
    certPath: path.resolve(moduleRoot, process.env.TLS_CERT || 'certs/server.crt'),
    keyPath: path.resolve(moduleRoot, process.env.TLS_KEY || 'certs/server.key'),
    // CA local compartida en la raíz del repositorio (certs/ca.crt y certs/ca.key).
    caCertPath: path.resolve(moduleRoot, process.env.TLS_CA_CERT || '../certs/ca.crt'),
    caKeyPath: path.resolve(moduleRoot, process.env.TLS_CA_KEY || '../certs/ca.key'),
  }),
  cors: Object.freeze({
    origins: Object.freeze(
      toList(
        process.env.CORS_ORIGINS ||
          'http://localhost:8080,http://127.0.0.1:8080,https://localhost:8080,https://127.0.0.1:8080',
      ),
    ),
    /** Permite cualquier origen http(s) en localhost/127.0.0.1/::1 (cualquier puerto). */
    allowLocalhost: toBool(process.env.CORS_ALLOW_LOCALHOST, true),
  }),
  db: Object.freeze({
    server: process.env.DB_SERVER || '127.0.0.1',
    port: toInt(process.env.DB_PORT, 1433),
    name: process.env.DB_NAME || 'DinamicOS',
    user: process.env.DB_USER || 'sa',
    password: process.env.DB_PASSWORD || 'DinamicOS!2025',
    encrypt: toBool(process.env.DB_ENCRYPT, false),
    trustServerCertificate: toBool(process.env.DB_TRUST_SERVER_CERTIFICATE, true),
    connectTimeoutMs: toInt(process.env.DB_CONNECT_TIMEOUT_MS, 12000),
  }),
});
