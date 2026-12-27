/**
 * Repositorio de usuarios, accesos (permisos) y sesiones sobre SQL Server.
 *
 * - Las claves nunca se guardan en claro: solo el hash scrypt (security.js).
 * - Los tokens de sesión tampoco se guardan en claro: solo su hash SHA-256.
 * - Los administradores tienen siempre todos los accesos del catálogo; los
 *   usuarios estándar tienen los que se les asignen en dbo.user_permissions.
 */
import { getPool, sql } from './db.js';
import {
  DEFAULT_ADMIN,
  PERMISSION_IDS,
  SESSION_TTL_HOURS,
} from './defaults.js';
import { HttpError, NotFoundError, ValidationError } from './errors.js';
import {
  DUMMY_PASSWORD_HASH,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from './security.js';

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** Convierte el id de ruta en entero positivo; si no, el usuario no existe. */
function toUserId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new NotFoundError('El usuario indicado no existe.');
  return id;
}

function decorateUser(row, storedPermissions = []) {
  const isAdmin = Boolean(row.is_admin);
  const stored = new Set(storedPermissions);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    isAdmin,
    active: Boolean(row.active),
    permissions: isAdmin ? [...PERMISSION_IDS] : PERMISSION_IDS.filter((id) => stored.has(id)),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    lastLoginAt: toIso(row.last_login_at),
  };
}

function translateUserSqlError(error) {
  if (error?.name === 'HttpError' || typeof error?.status === 'number') return error;
  if (error?.number === 2627 || error?.number === 2601) {
    return new HttpError(409, 'Ya existe un usuario con ese nombre de usuario.', 'USERNAME_TAKEN');
  }
  return error;
}

/** Crea la cuenta administradora inicial si la tabla de usuarios está vacía. */
export async function ensureDefaultAdmin(pool) {
  const result = await pool.request().query('SELECT COUNT(*) AS total FROM dbo.users;');
  if (Number(result.recordset[0]?.total) > 0) return false;

  const passwordHash = await hashPassword(DEFAULT_ADMIN.password);
  await pool
    .request()
    .input('username', DEFAULT_ADMIN.username)
    .input('displayName', DEFAULT_ADMIN.displayName)
    .input('passwordHash', passwordHash)
    .query(`
      INSERT INTO dbo.users (username, display_name, password_hash, is_admin, active)
      VALUES (@username, @displayName, @passwordHash, 1, 1);
    `);
  return true;
}

export async function listUsers() {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT * FROM dbo.users ORDER BY is_admin DESC, display_name ASC, id ASC;
    SELECT user_id, permission FROM dbo.user_permissions;
  `);
  const [users = [], permissions = []] = result.recordsets;
  const byUser = new Map();
  for (const row of permissions) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, []);
    byUser.get(row.user_id).push(row.permission);
  }
  return users.map((row) => decorateUser(row, byUser.get(row.id) || []));
}

export async function getUser(id) {
  const userId = toUserId(id);
  const pool = await getPool();
  const result = await pool.request().input('id', userId).query(`
    SELECT * FROM dbo.users WHERE id = @id;
    SELECT permission FROM dbo.user_permissions WHERE user_id = @id;
  `);
  const [users = [], permissions = []] = result.recordsets;
  const row = users[0];
  if (!row) throw new NotFoundError('El usuario indicado no existe.');
  return decorateUser(row, permissions.map((item) => item.permission));
}

export async function createUser(data) {
  const pool = await getPool();
  const passwordHash = await hashPassword(data.password);
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  let newId;
  try {
    const result = await new sql.Request(transaction)
      .input('username', data.username)
      .input('displayName', data.displayName)
      .input('passwordHash', passwordHash)
      .input('isAdmin', data.isAdmin ? 1 : 0)
      .input('active', data.active ? 1 : 0)
      .query(`
        INSERT INTO dbo.users (username, display_name, password_hash, is_admin, active)
        OUTPUT INSERTED.id
        VALUES (@username, @displayName, @passwordHash, @isAdmin, @active);
      `);
    newId = result.recordset[0].id;
    for (const permission of data.permissions || []) {
      await new sql.Request(transaction)
        .input('userId', newId)
        .input('permission', permission)
        .query('INSERT INTO dbo.user_permissions (user_id, permission) VALUES (@userId, @permission);');
    }
    await transaction.commit();
  } catch (error) {
    await transaction.rollback().catch(() => {});
    throw translateUserSqlError(error);
  }
  return getUser(newId);
}

export async function updateUser(id, patch) {
  const userId = toUserId(id);
  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const currentResult = await new sql.Request(transaction)
      .input('id', userId)
      .query('SELECT * FROM dbo.users WHERE id = @id;');
    const current = currentResult.recordset[0];
    if (!current) throw new NotFoundError('El usuario indicado no existe.');

    const nextIsAdmin = patch.isAdmin !== undefined ? patch.isAdmin : Boolean(current.is_admin);
    const nextActive = patch.active !== undefined ? patch.active : Boolean(current.active);
    const wasActiveAdmin = Boolean(current.is_admin) && Boolean(current.active);
    const stopsBeingActiveAdmin = wasActiveAdmin && (!nextIsAdmin || !nextActive);

    if (stopsBeingActiveAdmin) {
      const others = await new sql.Request(transaction)
        .input('id', userId)
        .query('SELECT COUNT(*) AS total FROM dbo.users WHERE is_admin = 1 AND active = 1 AND id <> @id;');
      if (Number(others.recordset[0]?.total) === 0) {
        throw new ValidationError(
          'Debe existir al menos un administrador activo. No puedes quitar ese rol ni desactivar a la última cuenta administradora.',
        );
      }
    }

    if (patch.active === false) {
      // Al desactivar una cuenta se cierran todas sus sesiones abiertas.
      await new sql.Request(transaction)
        .input('id', userId)
        .query('DELETE FROM dbo.user_sessions WHERE user_id = @id;');
    }

    const assignments = [];
    const request = new sql.Request(transaction);
    request.input('id', userId);
    if (patch.username !== undefined) {
      request.input('username', patch.username);
      assignments.push('[username] = @username');
    }
    if (patch.displayName !== undefined) {
      request.input('displayName', patch.displayName);
      assignments.push('[display_name] = @displayName');
    }
    if (patch.isAdmin !== undefined) {
      request.input('isAdmin', patch.isAdmin ? 1 : 0);
      assignments.push('[is_admin] = @isAdmin');
    }
    if (patch.active !== undefined) {
      request.input('active', patch.active ? 1 : 0);
      assignments.push('[active] = @active');
    }
    if (patch.password !== undefined) {
      request.input('passwordHash', await hashPassword(patch.password));
      assignments.push('[password_hash] = @passwordHash');
    }
    if (assignments.length > 0) {
      assignments.push('updated_at = SYSUTCDATETIME()');
      await request.query(`UPDATE dbo.users SET ${assignments.join(', ')} WHERE id = @id;`);
    }

    if (patch.permissions !== undefined) {
      await new sql.Request(transaction)
        .input('id', userId)
        .query('DELETE FROM dbo.user_permissions WHERE user_id = @id;');
      for (const permission of patch.permissions) {
        await new sql.Request(transaction)
          .input('userId', userId)
          .input('permission', permission)
          .query('INSERT INTO dbo.user_permissions (user_id, permission) VALUES (@userId, @permission);');
      }
    }

    await transaction.commit();
  } catch (error) {
    await transaction.rollback().catch(() => {});
    throw translateUserSqlError(error);
  }
  return getUser(userId);
}

export async function deleteUser(id) {
  const userId = toUserId(id);
  const pool = await getPool();
  const request = pool.request();
  request.input('id', userId);
  request.input('count', sql.Int, 0);
  const result = await request.query(`
    DELETE FROM dbo.users WHERE id = @id;
    SET @count = @@ROWCOUNT;
    SELECT @count AS deleted;
  `);
  if (Number(result.recordset[0]?.deleted) === 0) {
    throw new NotFoundError('El usuario indicado no existe.');
  }
  return { ok: true, id: userId };
}

/** Comprueba usuario y clave. Lanza HttpError 401/403 si no puede iniciar sesión. */
export async function authenticate(username, password) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('username', username)
    .query('SELECT * FROM dbo.users WHERE username = @username;');
  const row = result.recordset[0];
  if (!row) {
    // Mismo coste de scrypt que con un usuario real para no filtrar su existencia.
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    throw new HttpError(401, 'Usuario o clave incorrectos.', 'INVALID_CREDENTIALS');
  }
  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) throw new HttpError(401, 'Usuario o clave incorrectos.', 'INVALID_CREDENTIALS');
  if (!row.active) {
    throw new HttpError(403, 'Tu cuenta está desactivada. Contacta con una persona administradora.', 'USER_DISABLED');
  }
  const permissions = await pool
    .request()
    .input('id', row.id)
    .query('SELECT permission FROM dbo.user_permissions WHERE user_id = @id;');
  return decorateUser(row, permissions.recordset.map((item) => item.permission));
}

/** Crea una sesión nueva, registra el último acceso y limpia sesiones caducadas. */
export async function createSession(userId) {
  const pool = await getPool();
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000);
  await pool
    .request()
    .input('userId', userId)
    .input('tokenHash', tokenHash)
    .input('expiresAt', expiresAt)
    .query(`
      INSERT INTO dbo.user_sessions (user_id, token_hash, expires_at)
      VALUES (@userId, @tokenHash, @expiresAt);
      UPDATE dbo.users SET last_login_at = SYSUTCDATETIME() WHERE id = @userId;
      DELETE FROM dbo.user_sessions WHERE expires_at < SYSUTCDATETIME();
    `);
  return { token, expiresAt: expiresAt.toISOString() };
}

/**
 * Devuelve { user, session } para un token válido, o null si el token no
 * existe, caducó o la cuenta está desactivada.
 */
export async function getSessionUser(token) {
  const tokenHash = hashSessionToken(token);
  const pool = await getPool();
  const result = await pool.request().input('tokenHash', tokenHash).query(`
    SELECT u.*, s.id AS session_id, s.expires_at AS session_expires_at
    FROM dbo.user_sessions s
    INNER JOIN dbo.users u ON u.id = s.user_id
    WHERE s.token_hash = @tokenHash AND s.expires_at > SYSUTCDATETIME();

    SELECT p.permission
    FROM dbo.user_permissions p
    INNER JOIN dbo.user_sessions s ON s.user_id = p.user_id
    WHERE s.token_hash = @tokenHash;
  `);
  const [users = [], permissions = []] = result.recordsets;
  const row = users[0];
  if (!row || !row.active) return null;

  await pool
    .request()
    .input('id', row.session_id)
    .query('UPDATE dbo.user_sessions SET last_seen_at = SYSUTCDATETIME() WHERE id = @id;')
    .catch(() => {});

  return {
    user: decorateUser(row, permissions.map((item) => item.permission)),
    session: { id: row.session_id, expiresAt: toIso(row.session_expires_at) },
  };
}

export async function revokeSession(token) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('tokenHash', hashSessionToken(token))
    .query('DELETE FROM dbo.user_sessions WHERE token_hash = @tokenHash; SELECT @@ROWCOUNT AS revoked;');
  return { ok: true, revoked: Number(result.recordset[0]?.revoked || 0) > 0 };
}

/** Cambia la clave del propio usuario; exige la clave actual y cierra otras sesiones. */
export async function changeOwnPassword(userId, currentPassword, newPassword, keepToken = null) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', userId)
    .query('SELECT id, password_hash FROM dbo.users WHERE id = @id;');
  const row = result.recordset[0];
  if (!row) throw new NotFoundError('El usuario indicado no existe.');
  const valid = await verifyPassword(currentPassword, row.password_hash);
  if (!valid) throw new ValidationError('La clave actual no es correcta.', { field: 'currentPassword' });

  const passwordHash = await hashPassword(newPassword);
  const request = pool.request();
  request.input('id', userId);
  request.input('passwordHash', passwordHash);
  let revokeOthers = '';
  if (keepToken) {
    request.input('keepHash', hashSessionToken(keepToken));
    revokeOthers = 'DELETE FROM dbo.user_sessions WHERE user_id = @id AND token_hash <> @keepHash;';
  }
  await request.query(`
    UPDATE dbo.users SET password_hash = @passwordHash, updated_at = SYSUTCDATETIME() WHERE id = @id;
    ${revokeOthers}
  `);
  return { ok: true };
}
