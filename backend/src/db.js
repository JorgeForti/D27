import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sql from 'mssql';
import { config } from './config.js';
import { DatabaseUnavailableError } from './errors.js';
import { ensurePermissions } from './permissions.js';
import { ensureDefaultAdmin } from './users.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(__dirname, '..', 'sql', 'schema.sql');

const DB_NAME_PATTERN = /^[A-Za-z0-9_]{1,64}$/;

/** @type {sql.ConnectionPool | null} */
let pool = null;
/** @type {Promise<sql.ConnectionPool> | null} */
let connecting = null;

const state = {
  connected: false,
  error: null,
  lastAttemptAt: null,
  connectedAt: null,
  serverVersion: null,
  serverEdition: null,
};

function baseConfig(database) {
  return {
    server: config.db.server,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database,
    connectionTimeout: config.db.connectTimeoutMs,
    requestTimeout: 15000,
    options: {
      encrypt: config.db.encrypt,
      trustServerCertificate: config.db.trustServerCertificate,
      enableArithAbort: true,
    },
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30000,
    },
  };
}

function describeError(error) {
  if (!error) return 'Error desconocido';
  const code = error.code ? ` (${error.code})` : '';
  // Los mensajes de mssql incluyen detalle útil (p. ej. ECONNREFUSED / Login failed).
  return `${error.message || String(error)}${code}`;
}

async function initialize() {
  if (config.env !== 'test') {
    console.log(`[db] Conectando con SQL Server en ${config.db.server}:${config.db.port}…`);
  }

  // 1) Crear la base de datos si todavía no existe (conexión a master).
  const master = new sql.ConnectionPool(baseConfig('master'));
  await master.connect();
  try {
    if (!DB_NAME_PATTERN.test(config.db.name)) {
      throw new Error('DB_NAME solo puede contener letras, números y guiones bajos.');
    }
    await master
      .request()
      .query(`IF DB_ID(N'${config.db.name}') IS NULL CREATE DATABASE [${config.db.name}];`);
  } finally {
    await master.close().catch(() => {});
  }

  // 2) Conexión a la base de datos de la aplicación y aplicación del esquema.
  const nextPool = new sql.ConnectionPool(baseConfig(config.db.name));
  nextPool.on('error', (error) => {
    // El pool puede emitir errores de conexión en caliente; forzamos reconexión.
    console.error('[db] Error en el pool de conexiones:', error.message);
    if (pool === nextPool) {
      pool = null;
      state.connected = false;
      state.error = describeError(error);
    }
  });

  await nextPool.connect();

  const schema = await readFile(schemaPath, 'utf8');
  const batches = schema
    .split(/^\s*GO\s*$/gim)
    .map((batch) => batch.trim())
    .filter(Boolean);
  for (const batch of batches) {
    await nextPool.request().batch(batch);
  }

  // 2.b) Catálogo de accesos en base de datos y cuenta administradora inicial
  // (solo se crea si aún no hay usuarios).
  const seededPermissions = await ensurePermissions(nextPool);
  if (seededPermissions > 0 && config.env !== 'test') {
    console.log(`[db] Sembrados ${seededPermissions} accesos en dbo.permissions.`);
  }
  const seededAdmin = await ensureDefaultAdmin(nextPool);
  if (seededAdmin && config.env !== 'test') {
    console.log('[db] Creada la cuenta administradora inicial (usuario: admin).');
  }

  // 3) Metadatos del motor para mostrarlos en SISTEMA › Acerca de.
  const meta = await nextPool.request().query(`
    SELECT
      CAST(SERVERPROPERTY('ProductVersion') AS NVARCHAR(128)) AS version,
      CAST(SERVERPROPERTY('Edition') AS NVARCHAR(128)) AS edition,
      DB_NAME() AS [database]
  `);
  const row = meta.recordset[0] || {};

  pool = nextPool;
  state.connected = true;
  state.error = null;
  state.connectedAt = new Date().toISOString();
  state.serverVersion = row.version || null;
  state.serverEdition = row.edition || null;

  if (config.env !== 'test') {
    console.log(`[db] Conectado a «${config.db.name}» (SQL Server ${row.version || 'desconocido'}).`);
  }
  return nextPool;
}

/**
 * Devuelve un pool listo para usar. Si la base de datos no está disponible
 * lanza DatabaseUnavailableError; las llamadas concurrentes comparten el intento.
 */
export async function getPool() {
  if (pool && pool.connected) return pool;

  if (!connecting) {
    state.lastAttemptAt = new Date().toISOString();
    connecting = initialize()
      .catch((error) => {
        state.connected = false;
        state.error = describeError(error);
        if (config.env !== 'test') {
          console.error(`[db] Sin conexión: ${state.error}`);
        }
        throw new DatabaseUnavailableError();
      })
      .finally(() => {
        connecting = null;
      });
  }

  return connecting;
}

export function getDbState() {
  return {
    connected: state.connected,
    error: state.error,
    lastAttemptAt: state.lastAttemptAt,
    connectedAt: state.connectedAt,
    server: `${config.db.server}:${config.db.port}`,
    database: config.db.name,
    version: state.serverVersion,
    edition: state.serverEdition,
  };
}

export async function closeDatabase() {
  const current = pool;
  pool = null;
  state.connected = false;
  if (current) {
    await current.close().catch(() => {});
  }
}

export { sql };
