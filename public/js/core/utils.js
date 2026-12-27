/** Utilidades compartidas (sin dependencias). */

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]);
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function isMac() {
  const platform = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/**
 * Los atajos usan Alt/Option en lugar de ⌘/Ctrl para no chocar con los atajos
 * reservados del navegador (⌘W, ⌘N, ⌘T…), que no se pueden interceptar.
 */
export function altShortcut(key) {
  return isMac() ? `⌥${key}` : `Alt+${key}`;
}

export function shortcutKeys(key) {
  return isMac() ? ['⌥', key] : ['Alt', key];
}

export function qs(selector, root = document) {
  return root.querySelector(selector);
}

export function qsa(selector, root = document) {
  return [...root.querySelectorAll(selector)];
}

export function debounce(fn, wait = 100) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function createElementFromHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild;
}

export function iconUrl(app) {
  const name = app?.icon || 'brand';
  return `/assets/icons/app-${name}.svg`;
}

export function safeJsonParse(text, fallback = null) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

export function friendlyError(error) {
  if (!error) return 'Ocurrió un error inesperado.';
  return error.message || 'Ocurrió un error inesperado.';
}

export function pluralize(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}
