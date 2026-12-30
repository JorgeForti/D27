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
const USER_FIELDS = new Set([
  'username',
  'displayName',
  'email',
  'phone',
  'password',
  'isAdmin',
  'active',
  'permissions',
  'companyId',
]);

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
export function cleanPermissions(value, validIds = PERMISSION_IDS) {
  if (!Array.isArray(value)) {
    throw new ValidationError('Los accesos deben ser una lista.', { field: 'permissions' });
  }
  const requested = new Set();
  for (const item of value) {
    if (typeof item !== 'string' || !validIds.includes(item)) {
      throw new ValidationError(`Permiso desconocido: "${String(item)}".`, { field: 'permissions' });
    }
    requested.add(item);
  }
  const needsSistema = [...requested].some((id) => id.startsWith(SISTEMA_PERMISSION_PREFIX));
  if (needsSistema) requested.add('sistema.access');
  const ordered = validIds.filter((id) => requested.has(id));
  // Si el catálogo de la base de datos no incluyera «sistema.access», se conserva
  // igualmente para que los accesos de SISTEMA sigan siendo utilizables.
  if (requested.has('sistema.access') && !ordered.includes('sistema.access')) {
    ordered.unshift('sistema.access');
  }
  return ordered;
}

function cleanCompanyId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError('Selecciona una empresa válida para el usuario.', { field: 'companyId' });
  }
  return id;
}

export function validateNewUser(body, { validPermissions = PERMISSION_IDS } = {}) {
  const keys = assertUserFields(body);
  if (!keys.includes('username')) throw new ValidationError('El nombre de usuario es obligatorio.', { field: 'username' });
  if (!keys.includes('displayName')) throw new ValidationError('El nombre visible es obligatorio.', { field: 'displayName' });
  if (!keys.includes('password')) throw new ValidationError('La clave de acceso es obligatoria.', { field: 'password' });

  const clean = {
    username: cleanUsername(body.username),
    displayName: cleanDisplayName(body.displayName),
    email: cleanEmail(body.email),
    phone: cleanPhone(body.phone),
    password: cleanPassword(body.password),
    isAdmin: keys.includes('isAdmin') ? cleanBoolean(body.isAdmin, 'isAdmin') : false,
    active: keys.includes('active') ? cleanBoolean(body.active, 'active') : true,
    permissions: keys.includes('permissions') ? cleanPermissions(body.permissions, validPermissions) : [],
  };
  if (keys.includes('companyId') && body.companyId !== null && body.companyId !== undefined) {
    clean.companyId = cleanCompanyId(body.companyId);
  }
  if (clean.isAdmin) clean.permissions = [...validPermissions];
  return clean;
}

export function validateUserPatch(body, { validPermissions = PERMISSION_IDS } = {}) {
  const keys = assertUserFields(body);
  if (keys.length === 0) throw new ValidationError('No se recibió ningún cambio para actualizar.');
  if (keys.includes('companyId')) {
    throw new ValidationError('La empresa de un usuario no se puede cambiar después de crearlo.', {
      field: 'companyId',
    });
  }
  const clean = {};
  if (keys.includes('username')) clean.username = cleanUsername(body.username);
  if (keys.includes('displayName')) clean.displayName = cleanDisplayName(body.displayName);
  if (keys.includes('email')) clean.email = cleanEmail(body.email);
  if (keys.includes('phone')) clean.phone = cleanPhone(body.phone);
  if (keys.includes('password')) clean.password = cleanPassword(body.password);
  if (keys.includes('isAdmin')) clean.isAdmin = cleanBoolean(body.isAdmin, 'isAdmin');
  if (keys.includes('active')) clean.active = cleanBoolean(body.active, 'active');
  if (keys.includes('permissions')) clean.permissions = cleanPermissions(body.permissions, validPermissions);
  return clean;
}

/* ───────────────────────────── Charlas ───────────────────────────── */

export const CHARLA_BODY_MAX_LENGTH = 2000;
export const CHARLA_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const CHARLA_FIELDS = new Set(['recipientId', 'body', 'image']);

function cleanMessageBody(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new ValidationError('El mensaje debe ser texto.', { field: 'body' });
  }
  const normalized = value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (normalized.length > CHARLA_BODY_MAX_LENGTH) {
    throw new ValidationError(
      `El mensaje no puede superar los ${CHARLA_BODY_MAX_LENGTH} caracteres.`,
      { field: 'body' },
    );
  }
  return normalized;
}

function detectImageMime(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer.length >= 6) {
    const signature = buffer.subarray(0, 6).toString('ascii');
    if (signature === 'GIF87a' || signature === 'GIF89a') {
      return { mimeType: 'image/gif', extension: 'gif' };
    }
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  return null;
}

function cleanMessageImage(image) {
  if (image === undefined || image === null) return null;
  if (!isPlainObject(image)) {
    throw new ValidationError('La imagen adjunta no es válida.', { field: 'image' });
  }
  for (const key of Object.keys(image)) {
    if (!['data', 'fileName'].includes(key)) {
      throw new ValidationError(`Campo desconocido en la imagen: "${key}".`, { field: 'image' });
    }
  }
  if (typeof image.data !== 'string' || image.data.trim() === '') {
    throw new ValidationError('La imagen adjunta no es válida.', { field: 'image' });
  }
  let raw = image.data.trim();
  if (raw.startsWith('data:')) {
    const comma = raw.indexOf(',');
    raw = comma >= 0 ? raw.slice(comma + 1) : '';
  }
  raw = raw.replace(/\s+/g, '');
  if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    throw new ValidationError('La imagen adjunta no tiene un formato válido.', { field: 'image' });
  }
  const buffer = Buffer.from(raw, 'base64');
  if (buffer.length === 0) {
    throw new ValidationError('La imagen adjunta no es válida.', { field: 'image' });
  }
  if (buffer.length > CHARLA_IMAGE_MAX_BYTES) {
    throw new ValidationError('La imagen no puede superar los 2 MB.', { field: 'image' });
  }
  const detected = detectImageMime(buffer);
  if (!detected) {
    throw new ValidationError('Formato de imagen no admitido. Usa JPEG, PNG, GIF o WebP.', { field: 'image' });
  }
  const originalName = typeof image.fileName === 'string' ? image.fileName : '';
  const cleanedName = originalName
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 140);
  return {
    data: buffer,
    size: buffer.length,
    mimeType: detected.mimeType,
    fileName: cleanedName || `imagen.${detected.extension}`,
  };
}

/** Valida un mensaje nuevo de Charlas: destinatario, texto e imagen opcional. */
export function validateNewMessage(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError('El cuerpo de la petición debe ser un objeto JSON.');
  }
  for (const key of Object.keys(body)) {
    if (!CHARLA_FIELDS.has(key)) throw new ValidationError(`Campo desconocido: "${key}".`);
  }
  const recipientId = Number(body.recipientId);
  if (!Number.isInteger(recipientId) || recipientId <= 0) {
    throw new ValidationError('Selecciona una persona válida para enviar el mensaje.', {
      field: 'recipientId',
    });
  }
  const text = cleanMessageBody(body.body);
  const image = cleanMessageImage(body.image);
  if (!text && !image) {
    throw new ValidationError('Escribe un mensaje o adjunta una imagen.', { field: 'body' });
  }
  return { recipientId, body: text, image };
}

/* ───────────────────────────── Noticias ───────────────────────────── */

export const NEWS_TITLE_MAX_LENGTH = 140;
export const NEWS_BODY_MAX_LENGTH = 4000;
export const NEWS_IMAGE_MAX_BYTES = CHARLA_IMAGE_MAX_BYTES;
const NEWS_FIELDS = new Set(['title', 'body', 'image']);

/** Valida una publicación de Noticias: título obligatorio, texto o imagen. */
export function validateNewsPublication(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError('El cuerpo de la petición debe ser un objeto JSON.');
  }
  for (const key of Object.keys(body)) {
    if (!NEWS_FIELDS.has(key)) throw new ValidationError(`Campo desconocido: "${key}".`);
  }
  if (typeof body.title !== 'string') {
    throw new ValidationError('Escribe un título para la noticia.', { field: 'title' });
  }
  const title = body.title
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!title) {
    throw new ValidationError('Escribe un título para la noticia.', { field: 'title' });
  }
  if (title.length > NEWS_TITLE_MAX_LENGTH) {
    throw new ValidationError(
      `El título no puede superar los ${NEWS_TITLE_MAX_LENGTH} caracteres.`,
      { field: 'title' },
    );
  }

  if (body.body !== undefined && body.body !== null && typeof body.body !== 'string') {
    throw new ValidationError('El mensaje de la noticia debe ser texto.', { field: 'body' });
  }
  const text = cleanMessageBody(body.body ?? '');
  if (text.length > NEWS_BODY_MAX_LENGTH) {
    throw new ValidationError(
      `El mensaje no puede superar los ${NEWS_BODY_MAX_LENGTH} caracteres.`,
      { field: 'body' },
    );
  }
  const image = cleanMessageImage(body.image);
  if (!text && !image) {
    throw new ValidationError('Escribe el mensaje de la noticia o adjunta una imagen.', {
      field: 'body',
    });
  }
  return { title, body: text, image };
}

/* ───────────────────────────── Tareas ───────────────────────────── */

export const TASK_TITLE_MAX_LENGTH = 140;
export const TASK_DESCRIPTION_MAX_LENGTH = 1000;
const TASK_FIELDS = new Set(['title', 'description', 'dueDate']);
const TASK_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function cleanTaskDate(value) {
  if (typeof value !== 'string' || !TASK_DATE_PATTERN.test(value.trim())) {
    throw new ValidationError('Selecciona una fecha válida (AAAA-MM-DD).', { field: 'dueDate' });
  }
  const date = value.trim();
  const [, rawYear, rawMonth, rawDay] = TASK_DATE_PATTERN.exec(date);
  const year = Number(rawYear);
  const month = Number(rawMonth);
  const day = Number(rawDay);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1900 ||
    year > 2999 ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new ValidationError('Selecciona una fecha válida (AAAA-MM-DD).', { field: 'dueDate' });
  }
  return date;
}

function cleanTaskTitle(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('Escribe un nombre para la tarea.', { field: 'title' });
  }
  const title = value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!title) {
    throw new ValidationError('Escribe un nombre para la tarea.', { field: 'title' });
  }
  if (title.length > TASK_TITLE_MAX_LENGTH) {
    throw new ValidationError(
      `El nombre no puede superar los ${TASK_TITLE_MAX_LENGTH} caracteres.`,
      { field: 'title' },
    );
  }
  return title;
}

function cleanTaskDescription(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    throw new ValidationError('La descripción de la tarea debe ser texto.', { field: 'description' });
  }
  const description = value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (description.length > TASK_DESCRIPTION_MAX_LENGTH) {
    throw new ValidationError(
      `La descripción no puede superar los ${TASK_DESCRIPTION_MAX_LENGTH} caracteres.`,
      { field: 'description' },
    );
  }
  return description;
}

/** Valida una tarea nueva: nombre y fecha obligatorios, descripción opcional. */
export function validateNewTask(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError('El cuerpo de la petición debe ser un objeto JSON.');
  }
  for (const key of Object.keys(body)) {
    if (!TASK_FIELDS.has(key)) throw new ValidationError(`Campo desconocido: "${key}".`);
  }
  const title = cleanTaskTitle(body.title);
  const description = cleanTaskDescription(body.description);
  const dueDate = cleanTaskDate(body.dueDate);
  return { title, description, dueDate };
}

/** Valida la actualización de una tarea: por ahora solo el estado concluida. */
export function validateTaskPatch(body) {
  const keys = assertPatchObject(body);
  const clean = {};
  for (const key of keys) {
    if (key !== 'completed') {
      throw new ValidationError(`Ajuste de tarea desconocido: "${key}".`);
    }
    if (typeof body.completed !== 'boolean') {
      throw new ValidationError('"completed" debe ser verdadero o falso.');
    }
    clean.completed = body.completed;
  }
  return clean;
}

/* ───────────────────────────── Empresas ───────────────────────────── */

export const COMPANY_REFERENCE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;
const COMPANY_FIELDS = new Set([
  'name',
  'reference',
  'address',
  'city',
  'region',
  'country',
  'website',
  'phone',
  'email',
  'taxId',
  'generalInfo',
  'adminUsername',
  'adminDisplayName',
  'adminPassword',
]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[0-9+().\-\s]{5,40}$/;
const URL_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;

function cleanText(value, { field, label, required = false, max = 120, uppercase = false }) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') {
    throw new ValidationError(`${label} debe ser texto.`, { field });
  }
  let normalized = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (uppercase) normalized = normalized.toUpperCase();
  if (required && normalized.length === 0) {
    throw new ValidationError(`${label} es un campo obligatorio.`, { field });
  }
  if (normalized.length > max) {
    throw new ValidationError(`${label} no puede superar los ${max} caracteres.`, { field });
  }
  return normalized;
}

function cleanEmail(value) {
  const email = cleanText(value, { field: 'email', label: 'El correo electrónico', max: 120 }).toLowerCase();
  if (email && !EMAIL_PATTERN.test(email)) {
    throw new ValidationError('El correo electrónico no tiene un formato válido.', { field: 'email' });
  }
  return email;
}

function cleanPhone(value) {
  const phone = cleanText(value, { field: 'phone', label: 'El teléfono', max: 40 });
  if (phone && !PHONE_PATTERN.test(phone)) {
    throw new ValidationError('El teléfono solo puede contener números, espacios y los signos + ( ) - .', {
      field: 'phone',
    });
  }
  return phone;
}

function cleanWebsite(value) {
  const text = cleanText(value, { field: 'website', label: 'La dirección web', max: 240 });
  if (!text) return '';
  if (/\s/.test(text)) {
    throw new ValidationError('La dirección web no tiene un formato válido.', { field: 'website' });
  }
  const candidate = URL_SCHEME_PATTERN.test(text) ? text : `https://${text}`;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new ValidationError('La dirección web no tiene un formato válido.', { field: 'website' });
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    throw new ValidationError('La dirección web debe usar http o https.', { field: 'website' });
  }
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') {
    throw new ValidationError('La dirección web no tiene un formato válido.', { field: 'website' });
  }
  return url.href;
}

/**
 * Valida el registro de una empresa y las credenciales de su cuenta
 * administradora inicial. Todos los campos de ubicación/comunicación son
 * opcionales, pero si se indican se validan y normalizan.
 */
export function validateNewCompany(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError('El cuerpo de la petición debe ser un objeto JSON.');
  }
  for (const key of Object.keys(body)) {
    if (!COMPANY_FIELDS.has(key)) throw new ValidationError(`Campo desconocido: "${key}".`);
  }

  const reference = cleanText(body.reference, {
    field: 'reference',
    label: 'La referencia',
    required: true,
    max: 40,
    uppercase: true,
  });
  if (!COMPANY_REFERENCE_PATTERN.test(reference)) {
    throw new ValidationError(
      'La referencia debe tener entre 2 y 40 caracteres y usar solo letras, números, punto, guion o guion bajo.',
      { field: 'reference' },
    );
  }

  const taxId = cleanText(body.taxId, {
    field: 'taxId',
    label: 'La identificación fiscal',
    required: true,
    max: 40,
    uppercase: true,
  });
  if (taxId.length < 3) {
    throw new ValidationError('La identificación fiscal debe tener al menos 3 caracteres.', { field: 'taxId' });
  }

  const email = cleanEmail(body.email);
  const phone = cleanPhone(body.phone);
  const company = {
    name: cleanText(body.name, { field: 'name', label: 'El nombre de la empresa', required: true, max: 160 }),
    reference,
    address: cleanText(body.address, { field: 'address', label: 'La dirección', max: 240 }),
    city: cleanText(body.city, { field: 'city', label: 'El poblado (ciudad)', max: 80 }),
    region: cleanText(body.region, { field: 'region', label: 'La región (estado)', max: 80 }),
    country: cleanText(body.country, { field: 'country', label: 'El país', max: 80 }),
    website: cleanWebsite(body.website),
    phone,
    email,
    taxId,
    generalInfo: cleanText(body.generalInfo, { field: 'generalInfo', label: 'La información general', max: 1000 }),
  };

  if (typeof body.adminUsername !== 'string' || body.adminUsername.trim() === '') {
    throw new ValidationError('El usuario administrador es obligatorio.', { field: 'adminUsername' });
  }
  if (typeof body.adminPassword !== 'string' || body.adminPassword === '') {
    throw new ValidationError('La clave del administrador es obligatoria.', { field: 'adminPassword' });
  }

  const admin = {
    username: cleanUsername(body.adminUsername),
    displayName: cleanDisplayName(
      typeof body.adminDisplayName !== 'string' || body.adminDisplayName.trim() === ''
        ? `Administrador de ${company.name}`.slice(0, DISPLAY_NAME_MAX_LENGTH)
        : body.adminDisplayName,
    ),
    password: cleanPassword(body.adminPassword),
  };

  return { company, admin };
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
