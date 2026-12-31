/**
 * Contrato de configuración compartido entre backend y frontend.
 * Cualquier ajuste nuevo debe añadirse aquí, en el esquema SQL y en SISTEMA.
 */

export const DEFAULT_PREFERENCES = Object.freeze({
  appearance: 'auto',
  accent: 'blue',
  wallpaper: 'sonoma',
  dockSize: 'medium',
  dockPosition: 'bottom',
  dockMagnify: false,
  dockAutoHide: false,
  reduceMotion: false,
  reduceTransparency: false,
  clock24: true,
  showSeconds: false,
  userName: 'Invitado',
});

export const PREFERENCE_RULES = Object.freeze({
  appearance: { type: 'enum', values: ['auto', 'light', 'dark'] },
  accent: { type: 'enum', values: ['blue', 'purple', 'pink', 'orange', 'green', 'graphite'] },
  wallpaper: { type: 'enum', values: ['sonoma', 'amanecer', 'bosque', 'oceano', 'grafito'] },
  dockSize: { type: 'enum', values: ['small', 'medium', 'large'] },
  dockPosition: { type: 'enum', values: ['bottom', 'left', 'right'] },
  dockMagnify: { type: 'boolean' },
  dockAutoHide: { type: 'boolean' },
  reduceMotion: { type: 'boolean' },
  reduceTransparency: { type: 'boolean' },
  clock24: { type: 'boolean' },
  showSeconds: { type: 'boolean' },
  userName: { type: 'string', min: 1, max: 40, fallback: 'Invitado' },
});

/** Ajustes de funcionamiento que SISTEMA puede cambiar para cada aplicación. */
export const APP_DEFAULTS = Object.freeze({
  enabled: true,
  pinnedToDock: true,
  autoStart: false,
  rememberWindow: true,
  defaultWidth: 980,
  defaultHeight: 650,
  allowMultiple: false,
  alwaysOnTop: false,
  notifications: true,
});

/**
 * Valores de fábrica propios de cada aplicación. Ninguna aplicación arranca
 * automáticamente por defecto; el inicio automático se activa a mano desde
 * SISTEMA › Aplicaciones.
 */
export const APP_FACTORY_OVERRIDES = Object.freeze({
  charlas: Object.freeze({ autoStart: false, defaultHeight: 660, defaultWidth: 980 }),
  noticias: Object.freeze({ autoStart: false, defaultHeight: 680, defaultWidth: 900 }),
  tareas: Object.freeze({ autoStart: false, defaultHeight: 640, defaultWidth: 860 }),
});

/** Valores de fábrica efectivos de una aplicación (base + propios de su id). */
export function appFactoryDefaults(id) {
  return { ...APP_DEFAULTS, ...(APP_FACTORY_OVERRIDES[id] || {}) };
}

export const APP_SETTING_RULES = Object.freeze({
  enabled: { type: 'boolean' },
  pinnedToDock: { type: 'boolean' },
  autoStart: { type: 'boolean' },
  rememberWindow: { type: 'boolean' },
  defaultWidth: { type: 'integer', max: 1600, minFromApp: 'minWidth' },
  defaultHeight: { type: 'integer', max: 1000, minFromApp: 'minHeight' },
  allowMultiple: { type: 'boolean' },
  alwaysOnTop: { type: 'boolean' },
  notifications: { type: 'boolean' },
});

/** Aplicaciones que el sistema nunca permite desactivar ni quitar del Dock. */
export const PROTECTED_APPS = Object.freeze({
  sistema: Object.freeze(['enabled', 'pinnedToDock']),
});

export const APP_SETTING_LABELS = Object.freeze({
  enabled: 'Activa',
  pinnedToDock: 'Mostrar en el Dock',
  autoStart: 'Iniciar automáticamente',
  rememberWindow: 'Recordar tamaño y posición',
  defaultWidth: 'Ancho predeterminado',
  defaultHeight: 'Alto predeterminado',
  allowMultiple: 'Permitir varias ventanas',
  alwaysOnTop: 'Siempre por encima',
  notifications: 'Notificaciones',
});

/* ───────────────────────────── Usuarios y accesos ───────────────────────────── */

/**
 * Catálogo de accesos (permisos) que se pueden asignar a los usuarios.
 * Es extensible: para añadir un acceso nuevo basta con agregar una entrada aquí
 * (y, si protege una ruta, exigirla con `requirePermission('id')` en app.js).
 * Los administradores reciben siempre todos los accesos, incluidos los nuevos.
 */
export const PERMISSIONS = Object.freeze([
  Object.freeze({
    id: 'sistema.access',
    label: 'Acceder a Sistema',
    description: 'Abrir la aplicación SISTEMA y consultar sus secciones.',
    group: 'Aplicaciones',
  }),
  Object.freeze({
    id: 'sistema.preferences',
    label: 'Cambiar apariencia y escritorio',
    description: 'Modificar apariencia, fondo de pantalla, Dock, reloj y efectos del escritorio.',
    group: 'Sistema',
  }),
  Object.freeze({
    id: 'sistema.apps',
    label: 'Configurar aplicaciones',
    description: 'Activar, desactivar o restablecer los ajustes de las aplicaciones instaladas.',
    group: 'Sistema',
  }),
  Object.freeze({
    id: 'sistema.users',
    label: 'Gestionar usuarios y accesos',
    description: 'Crear, modificar y eliminar usuarios y decidir qué accesos tiene cada uno.',
    group: 'Usuarios',
  }),
]);

export const PERMISSION_IDS = Object.freeze(PERMISSIONS.map((permission) => permission.id));

/**
 * Acceso mínimo necesario para abrir cada aplicación. Las apps que no aparecen
 * aquí están disponibles para cualquier usuario autenticado.
 */
export const APP_ACCESS_PERMISSIONS = Object.freeze({
  sistema: 'sistema.access',
});

/** Accesos que dependen de poder abrir SISTEMA: implican también `sistema.access`. */
export const SISTEMA_PERMISSION_PREFIX = 'sistema.';

/** Cuenta inicial que se crea la primera vez que se prepara la base de datos. */
export const DEFAULT_ADMIN = Object.freeze({
  username: 'admin',
  displayName: 'Administrador',
  password: 'DinamicOS!2025',
});

/** Duración de una sesión iniciada (en horas). */
export const SESSION_TTL_HOURS = 12;

/** true si el usuario tiene el acceso indicado (los administradores tienen todos). */
export function hasPermission(user, permission) {
  if (!user) return false;
  return user.isAdmin === true || (Array.isArray(user.permissions) && user.permissions.includes(permission));
}

/** true si el usuario puede abrir la aplicación indicada. */
export function canAccessApp(user, appId) {
  const required = APP_ACCESS_PERMISSIONS[appId];
  return !required || hasPermission(user, required);
}
