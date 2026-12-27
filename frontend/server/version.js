/**
 * Versión de producto de Dinamic OS (misma fuente que el backend).
 *
 * Formato: «Alpha YY.DDMM.HHMM»
 *   YY   → año con dos dígitos
 *   DDMM → día y mes (dos dígitos cada uno)
 *   HHMM → hora y minuto en formato de 24 horas
 *
 * Se lee el archivo VERSION de la raíz del repositorio; si falta o no es
 * válido se calcula con la fecha y hora actuales.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const VERSION_FILE = path.resolve(__dirname, '..', '..', 'VERSION');
export const VERSION_PATTERN = /^Alpha \d{2}\.\d{4}\.\d{4}$/;

function pad(value) {
  return String(value).padStart(2, '0');
}

/** Construye una versión «Alpha YY.DDMM.HHMM» a partir de una fecha (hora local). */
export function formatVersion(date = new Date()) {
  const yy = pad(date.getFullYear() % 100);
  const ddmm = `${pad(date.getDate())}${pad(date.getMonth() + 1)}`;
  const hhmm = `${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `Alpha ${yy}.${ddmm}.${hhmm}`;
}

/** Lee la versión del archivo VERSION; si no es válido, usa la fecha actual. */
export function readProductVersion() {
  try {
    const raw = readFileSync(VERSION_FILE, 'utf8').trim();
    if (VERSION_PATTERN.test(raw)) return raw;
  } catch {
    /* archivo ausente: se usa la fecha actual */
  }
  return formatVersion();
}
