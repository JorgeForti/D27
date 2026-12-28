/**
 * Catálogo de accesos (permisos) persistido en SQL Server (`dbo.permissions`).
 *
 * `defaults.js` define el catálogo inicial que se siembra la primera vez. A
 * partir de ahí, la base de datos es la fuente de verdad: las APIs leen la
 * lista de `dbo.permissions` y la validación de accesos asignables usa esos
 * identificadores. Así se pueden añadir o desactivar accesos sin tocar la API.
 */
import { PERMISSIONS } from './defaults.js';
import { getPool, sql } from './db.js';

function mapPermission(row) {
  return {
    id: row.id,
    label: row.label,
    description: row.description,
    group: row.group_name,
    order: row.sort_order,
    active: Boolean(row.active),
  };
}

/**
 * Inserta en `dbo.permissions` los accesos del catálogo inicial que aún no
 * existan. No sobrescribe filas existentes para respetar cambios hechos en BD.
 */
export async function ensurePermissions(pool) {
  let inserted = 0;
  for (const [index, permission] of PERMISSIONS.entries()) {
    const result = await pool
      .request()
      .input('id', permission.id)
      .input('label', permission.label)
      .input('description', permission.description)
      .input('groupName', permission.group)
      .input('sortOrder', (index + 1) * 10)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.permissions WHERE id = @id)
        BEGIN
          INSERT INTO dbo.permissions (id, label, description, group_name, sort_order, active)
          VALUES (@id, @label, @description, @groupName, @sortOrder, 1);
          SELECT 1 AS inserted;
        END
        ELSE
          SELECT 0 AS inserted;
      `);
    inserted += Number(result.recordset[0]?.inserted || 0);
  }
  return inserted;
}

/** Lista los accesos del catálogo guardado en SQL Server. */
export async function listPermissions({ includeInactive = false } = {}) {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT id, label, description, group_name, sort_order, active
    FROM dbo.permissions
    ${includeInactive ? '' : 'WHERE active = 1'}
    ORDER BY sort_order ASC, id ASC;
  `);
  return result.recordset.map(mapPermission);
}

/** Identificadores de los accesos activos (los que se pueden asignar). */
export async function listPermissionIds() {
  const permissions = await listPermissions();
  return permissions.map((permission) => permission.id);
}

export { sql };
