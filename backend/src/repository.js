import { appFactoryDefaults } from './defaults.js';
import { getPool } from './db.js';
import { NotFoundError } from './errors.js';

const PREFERENCE_COLUMNS = Object.freeze({
  appearance: 'appearance',
  accent: 'accent',
  wallpaper: 'wallpaper',
  dockSize: 'dock_size',
  dockPosition: 'dock_position',
  dockMagnify: 'dock_magnify',
  dockAutoHide: 'dock_auto_hide',
  reduceMotion: 'reduce_motion',
  reduceTransparency: 'reduce_transparency',
  clock24: 'clock24',
  showSeconds: 'show_seconds',
  userName: 'user_name',
});

const APP_COLUMNS = Object.freeze({
  enabled: 'enabled',
  pinnedToDock: 'pinned_to_dock',
  autoStart: 'auto_start',
  rememberWindow: 'remember_window',
  defaultWidth: 'default_width',
  defaultHeight: 'default_height',
  allowMultiple: 'allow_multiple',
  alwaysOnTop: 'always_on_top',
  notifications: 'notifications',
});

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapPreferences(row) {
  return {
    appearance: row.appearance,
    accent: row.accent,
    wallpaper: row.wallpaper,
    dockSize: row.dock_size,
    dockPosition: row.dock_position,
    dockMagnify: Boolean(row.dock_magnify),
    dockAutoHide: Boolean(row.dock_auto_hide),
    reduceMotion: Boolean(row.reduce_motion),
    reduceTransparency: Boolean(row.reduce_transparency),
    clock24: Boolean(row.clock24),
    showSeconds: Boolean(row.show_seconds),
    userName: row.user_name,
    updatedAt: toIso(row.updated_at),
  };
}

function mapApp(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    version: row.version,
    enabled: Boolean(row.enabled),
    pinnedToDock: Boolean(row.pinned_to_dock),
    autoStart: Boolean(row.auto_start),
    rememberWindow: Boolean(row.remember_window),
    defaultWidth: row.default_width,
    defaultHeight: row.default_height,
    minWidth: row.min_width,
    minHeight: row.min_height,
    allowMultiple: Boolean(row.allow_multiple),
    alwaysOnTop: Boolean(row.always_on_top),
    notifications: Boolean(row.notifications),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

/** Construye la cláusula SET parametrizada para un UPDATE parcial. */
function buildSet(request, patch, columns, prefix) {
  const assignments = [];
  for (const [key, value] of Object.entries(patch)) {
    const column = columns[key];
    if (!column) continue;
    const param = `${prefix}_${column}`;
    request.input(param, value);
    assignments.push(`[${column}] = @${param}`);
  }
  return assignments;
}

export async function getPreferences() {
  const pool = await getPool();
  const result = await pool.request().query('SELECT * FROM dbo.system_settings WHERE id = 1;');
  return mapPreferences(result.recordset[0]);
}

export async function updatePreferences(patch) {
  const pool = await getPool();
  const request = pool.request();
  const assignments = buildSet(request, patch, PREFERENCE_COLUMNS, 'pref');
  if (assignments.length === 0) return getPreferences();
  try {
    const result = await request.query(`
      UPDATE dbo.system_settings
      SET ${assignments.join(', ')}, updated_at = SYSUTCDATETIME()
      OUTPUT INSERTED.*
      WHERE id = 1;
    `);
    return mapPreferences(result.recordset[0]);
  } catch (error) {
    throw translateSqlError(error);
  }
}

export async function listApps() {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT * FROM dbo.apps
    ORDER BY CASE id
      WHEN N'charlas' THEN 0
      WHEN N'noticias' THEN 1
      WHEN N'tareas' THEN 2
      WHEN N'sistema' THEN 3
      ELSE 4
    END, name ASC;
  `);
  return result.recordset.map(mapApp);
}

export async function getApp(id) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', id)
    .query('SELECT * FROM dbo.apps WHERE id = @id;');
  const row = result.recordset[0];
  if (!row) throw new NotFoundError(`La aplicación «${id}» no existe.`);
  return mapApp(row);
}

export async function updateApp(id, patch) {
  const pool = await getPool();
  const request = pool.request();
  request.input('id', id);
  const assignments = buildSet(request, patch, APP_COLUMNS, 'app');
  if (assignments.length === 0) return getApp(id);
  try {
    const result = await request.query(`
      UPDATE dbo.apps
      SET ${assignments.join(', ')}, updated_at = SYSUTCDATETIME()
      OUTPUT INSERTED.*
      WHERE id = @id;
    `);
    const row = result.recordset[0];
    if (!row) throw new NotFoundError(`La aplicación «${id}» no existe.`);
    return mapApp(row);
  } catch (error) {
    throw translateSqlError(error);
  }
}

export async function resetApp(id) {
  return updateApp(id, appFactoryDefaults(id));
}

/** Convierte errores de SQL en errores HTTP legibles sin filtrar detalles internos. */
function translateSqlError(error) {
  if (error?.name === 'HttpError' || typeof error?.status === 'number') return error;
  if (error?.number === 2627 || error?.number === 2601) {
    const conflict = new Error('Ya existe un registro con esos datos.');
    conflict.status = 409;
    return conflict;
  }
  return error;
}
