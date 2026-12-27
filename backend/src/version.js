/**
 * Versión de producto de Dinamic OS.
 *
 * Formato: «Alpha YY.MMDD.HHSS»
 *   YY   → año con dos dígitos
 *   MMDD → mes y día (dos dígitos cada uno, de enero a diciembre)
 *   HHSS → hora (formato 24 h) y segundos
 *
 * La fuente de verdad es el archivo VERSION en la raíz del repositorio
 * (se regenera con `npm run version`). Si no existe o no es válido se calcula
 * la versión con la fecha y hora actuales para no romper el arranque.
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

/** Construye una versión «Alpha YY.MMDD.HHSS» a partir de una fecha (hora local). */
export function formatVersion(date = new Date()) {
  const yy = pad(date.getFullYear() % 100);
  const mmdd = `${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const hhss = `${pad(date.getHours())}${pad(date.getSeconds())}`;
  return `Alpha ${yy}.${mmdd}.${hhss}`;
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
