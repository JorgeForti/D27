import {
  APP_DEFAULTS,
  APP_SETTING_RULES,
  PREFERENCE_RULES,
  PROTECTED_APPS,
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

export { APP_DEFAULTS };
