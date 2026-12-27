import {
  APP_DEFAULTS,
  APP_SETTING_RULES,
  PREFERENCE_RULES,
  PERMISSION_IDS,
  PROTECTED_APPS,
  SISTEMA_PERMISSION_PREFIX,
} from './defaults.js';
import { ValidationError } from './errors.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertPatchObject(patch) {
  if (!isPlainObject(patch)) {
    throw new ValidationError('El cuerpo de la petición debe ser un objeto JSON.');
  }
  const keys = Object.keys(patch);
  if (keys.length === 0) {
    throw new ValidationError('No se recibió ningún ajuste para actualizar.');
  }
  return keys;
}

export function validatePreferencesPatch(patch) {
  const keys = assertPatchObject(patch);
  const clean = {};

  for (const key of keys) {
    const rule = PREFERENCE_RULES[key];
    if (!rule) throw new ValidationError(`Ajuste desconocido: "${key}".`);
    const value = patch[key];

    if (rule.type === 'enum') {
      if (typeof value !== 'string' || !rule.values.includes(value)) {
        throw new ValidationError(`Valor no válido para "${key}".`);
      }
      clean[key] = value;
    } else if (rule.type === 'boolean') {
      if (typeof value !== 'boolean') {
        throw new ValidationError(`"${key}" debe ser verdadero o falso.`);
      }
      clean[key] = value;
    } else if (rule.type === 'string') {
      if (typeof value !== 'string') {
        throw new ValidationError(`"${key}" debe ser texto.`);
      }
      // Sin caracteres de control; espacios colapsados en los extremos.
      const normalized = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, rule.max);
      clean[key] = normalized.length >= rule.min ? normalized : rule.fallback;
    }
  }

  return clean;
}

/**
 * @param {object} patch Cambios parciales
 * @param {object} app Fila de la app ya mapeada a camelCase (incluye minWidth/minHeight)
 */
export function validateAppPatch(patch, app) {
  const keys = assertPatchObject(patch);
  const clean = {};

  for (const key of keys) {
    const rule = APP_SETTING_RULES[key];
    if (!rule) throw new ValidationError(`Ajuste de aplicación desconocido: "${key}".`);
    const value = patch[key];

    if (PROTECTED_APPS[app.id]?.includes(key) && value === false) {
      throw new ValidationError(
        `"${app.name}" es una aplicación del sistema y no se puede desactivar ni ocultar del Dock.`,
      );
    }

    if (rule.type === 'boolean') {
      if (typeof value !== 'boolean') {
        throw new ValidationError(`"${key}" debe ser verdadero o falso.`);
      }
      clean[key] = value;
    } else if (rule.type === 'integer') {
      if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
        throw new ValidationError(`"${key}" debe ser un número entero.`);
      }
      const min = app[rule.minFromApp];
      if (value < min || value > rule.max) {
        throw new ValidationError(`"${key}" debe estar entre ${min} y ${rule.max} píxeles.`);
      }
      clean[key] = value;
    }
  }

  return clean;
}

/* ───────────────────────────── Usuarios, accesos y sesión ───────────────────────────── */

export const USERNAME_PATTERN = /^[a-z0-9._-]{3,24}$/;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
const DISPLAY_NAME_MAX_LENGTH = 60;
const USER_FIELDS = new Set(['username', 'displayName', 'password', 'isAdmin', 'active', 'permissions']);

function assertUserFields(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError('El cuerpo de la petición debe ser un objeto JSON.');
  }
  for (const key of Object.keys(body)) {
    if (!USER_FIELDS.has(key)) throw new ValidationError(`Campo desconocido: "${key}".`);
  }
  return Object.keys(body);
}

function cleanUsername(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('El nombre de usuario debe ser texto.', { field: 'username' });
  }
  const normalized = value.trim().toLowerCase();
  if (!USERNAME_PATTERN.test(normalized)) {
    throw new ValidationError(
      'El nombre de usuario debe tener entre 3 y 24 caracteres y usar solo letras, números, punto, guion o guion bajo.',
      { field: 'username' },
    );
  }
  return normalized;
}

function cleanDisplayName(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('El nombre visible debe ser texto.', { field: 'displayName' });
  }
  const normalized = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalized.length === 0 || normalized.length > DISPLAY_NAME_MAX_LENGTH) {
    throw new ValidationError('El nombre visible es obligatorio y no puede superar los 60 caracteres.', {
      field: 'displayName',
    });
  }
  return normalized;
}

/** Devuelve el mensaje de error de la clave, o null si cumple los requisitos. */
export function passwordIssue(value) {
  if (typeof value !== 'string') return 'La clave de acceso debe ser texto.';
  if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) {
    return `La clave debe tener entre ${PASSWORD_MIN_LENGTH} y ${PASSWORD_MAX_LENGTH} caracteres.`;
  }
  if (!/[A-Za-zÀ-ÿ]/.test(value) || !/\d/.test(value)) {
    return 'La clave debe combinar al menos una letra y un número.';
  }
  if (/\s/.test(value)) return 'La clave no puede contener espacios.';
  return null;
}

function cleanPassword(value) {
  const issue = passwordIssue(value);
  if (issue) throw new ValidationError(issue, { field: 'password' });
  return value;
}

function cleanBoolean(value, key) {
  if (typeof value !== 'boolean') {
    throw new ValidationError(`"${key}" debe ser verdadero o falso.`, { field: key });
  }
  return value;
}

/**
 * Valida la lista de accesos. Los accesos de SISTEMA implican también
 * «sistema.access» para que el usuario pueda abrir la aplicación donde se usan.
 */
export function cleanPermissions(value) {
  if (!Array.isArray(value)) {
    throw new ValidationError('Los accesos deben ser una lista.', { field: 'permissions' });
  }
  const requested = new Set();
  for (const item of value) {
    if (typeof item !== 'string' || !PERMISSION_IDS.includes(item)) {
      throw new ValidationError(`Permiso desconocido: "${String(item)}".`, { field: 'permissions' });
    }
    requested.add(item);
  }
  const needsSistema = [...requested].some((id) => id.startsWith(SISTEMA_PERMISSION_PREFIX));
  if (needsSistema) requested.add('sistema.access');
  return PERMISSION_IDS.filter((id) => requested.has(id));
}

export function validateNewUser(body) {
  const keys = assertUserFields(body);
  if (!keys.includes('username')) throw new ValidationError('El nombre de usuario es obligatorio.', { field: 'username' });
  if (!keys.includes('displayName')) throw new ValidationError('El nombre visible es obligatorio.', { field: 'displayName' });
  if (!keys.includes('password')) throw new ValidationError('La clave de acceso es obligatoria.', { field: 'password' });

  const clean = {
    username: cleanUsername(body.username),
    displayName: cleanDisplayName(body.displayName),
    password: cleanPassword(body.password),
    isAdmin: keys.includes('isAdmin') ? cleanBoolean(body.isAdmin, 'isAdmin') : false,
    active: keys.includes('active') ? cleanBoolean(body.active, 'active') : true,
    permissions: keys.includes('permissions') ? cleanPermissions(body.permissions) : [],
  };
  if (clean.isAdmin) clean.permissions = [...PERMISSION_IDS];
  return clean;
}

export function validateUserPatch(body) {
  const keys = assertUserFields(body);
  if (keys.length === 0) throw new ValidationError('No se recibió ningún cambio para actualizar.');
  const clean = {};
  if (keys.includes('username')) clean.username = cleanUsername(body.username);
  if (keys.includes('displayName')) clean.displayName = cleanDisplayName(body.displayName);
  if (keys.includes('password')) clean.password = cleanPassword(body.password);
  if (keys.includes('isAdmin')) clean.isAdmin = cleanBoolean(body.isAdmin, 'isAdmin');
  if (keys.includes('active')) clean.active = cleanBoolean(body.active, 'active');
  if (keys.includes('permissions')) clean.permissions = cleanPermissions(body.permissions);
  return clean;
}

export function validateLogin(body) {
  if (!isPlainObject(body)) throw new ValidationError('El cuerpo de la petición debe ser un objeto JSON.');
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || !password) {
    throw new ValidationError('Indica tu usuario y tu clave de acceso.');
  }
  return { username: username.slice(0, 64), password: password.slice(0, PASSWORD_MAX_LENGTH + 1) };
}

export function validatePasswordChange(body) {
  if (!isPlainObject(body)) throw new ValidationError('El cuerpo de la petición debe ser un objeto JSON.');
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  if (!currentPassword) {
    throw new ValidationError('Escribe tu clave actual.', { field: 'currentPassword' });
  }
  const issue = passwordIssue(body.newPassword);
  if (issue) throw new ValidationError(issue, { field: 'newPassword' });
  if (body.newPassword === currentPassword) {
    throw new ValidationError('La clave nueva debe ser distinta de la actual.', { field: 'newPassword' });
  }
  return { currentPassword, newPassword: body.newPassword };
}

export { APP_DEFAULTS };
