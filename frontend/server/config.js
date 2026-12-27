import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { readProductVersion } from './version.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/** Raíz del módulo frontend (donde viven .env, certs/, public/…). */
const moduleRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(moduleRoot, '.env'), quiet: true });

function toInt(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

const https = toBool(process.env.HTTPS, false);

export const config = Object.freeze({
  env: process.env.NODE_ENV || 'development',
  moduleRoot,
  host: process.env.HOST || '127.0.0.1',
  port: toInt(process.env.PORT, 8080),
  https,
  /** Puerto del backend para derivar la URL de la API si API_URL no está definido. */
  backendPort: toInt(process.env.BACKEND_PORT, 3000),
  /** URL fija de la API (p. ej. https://api.ejemplo.com/api). Si es null se deriva por petición. */
  apiUrl: process.env.API_URL ? process.env.API_URL.trim().replace(/\/+$/, '') : null,
  appName: 'Dinamic OS',
  version: readProductVersion(),
  publicDir: path.join(moduleRoot, 'public'),
  tls: Object.freeze({
    certPath: path.resolve(moduleRoot, process.env.TLS_CERT || 'certs/server.crt'),
    keyPath: path.resolve(moduleRoot, process.env.TLS_KEY || 'certs/server.key'),
    // CA local compartida en la raíz del repositorio (certs/ca.crt y certs/ca.key).
    caCertPath: path.resolve(moduleRoot, process.env.TLS_CA_CERT || '../certs/ca.crt'),
    caKeyPath: path.resolve(moduleRoot, process.env.TLS_CA_KEY || '../certs/ca.key'),
  }),
});
