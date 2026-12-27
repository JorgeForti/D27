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
  dockMagnify: true,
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
  autoStart: true,
  rememberWindow: true,
  defaultWidth: 980,
  defaultHeight: 650,
  allowMultiple: false,
  alwaysOnTop: false,
  notifications: true,
});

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
