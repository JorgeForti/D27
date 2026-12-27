import dotenv from 'dotenv';

dotenv.config({ quiet: true });

function toInt(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

export const config = Object.freeze({
  env: process.env.NODE_ENV || 'development',
  host: process.env.HOST || '127.0.0.1',
  port: toInt(process.env.PORT, 3000),
  appName: 'Dinamic OS',
  version: '0.1.0',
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
