/** Constantes de interfaz compartidas por el shell y las aplicaciones. */

/** Versión de producto con formato «Alpha YY.MMDD.HHSS» (la publica el servidor). */
export const APP_VERSION = window.__DINAMIC_CONFIG__?.version || 'Alpha';

export const WALLPAPERS = Object.freeze([
  { id: 'sonoma', label: 'Sonoma' },
  { id: 'amanecer', label: 'Amanecer' },
  { id: 'bosque', label: 'Bosque' },
  { id: 'oceano', label: 'Océano' },
  { id: 'grafito', label: 'Grafito' },
]);

export const ACCENTS = Object.freeze([
  { id: 'blue', label: 'Azul', color: '#0a84ff' },
  { id: 'purple', label: 'Púrpura', color: '#9b6cf6' },
  { id: 'pink', label: 'Rosa', color: '#ff375f' },
  { id: 'orange', label: 'Naranja', color: '#ff9f0a' },
  { id: 'green', label: 'Verde', color: '#30d158' },
  { id: 'graphite', label: 'Grafito', color: '#8e8e93' },
]);

export const APPEARANCE_OPTIONS = Object.freeze([
  { id: 'auto', label: 'Automático' },
  { id: 'light', label: 'Claro' },
  { id: 'dark', label: 'Oscuro' },
]);

export const DOCK_SIZES = Object.freeze([
  { id: 'small', label: 'Pequeño' },
  { id: 'medium', label: 'Mediano' },
  { id: 'large', label: 'Grande' },
]);

export const DOCK_POSITIONS = Object.freeze([
  { id: 'bottom', label: 'Inferior', icon: 'dockBottom' },
  { id: 'left', label: 'Izquierda', icon: 'dockLeft' },
  { id: 'right', label: 'Derecha', icon: 'dockRight' },
]);

/** Límites de tamaño para los valores predeterminados de una app. */
export const APP_SIZE_MAX = Object.freeze({ width: 1600, height: 1000 });
