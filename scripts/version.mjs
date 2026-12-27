/**
 * Genera la versión de producto de Dinamic OS con el formato
 * «Alpha YY.MMDD.HHSS» a partir de la fecha y hora local actuales y la
 * sincroniza en todos los sitios donde vive:
 *
 *   - VERSION (archivo raíz; fuente de verdad que leen backend y frontend)
 *   - package.json de la raíz, backend y frontend + package-lock.json
 *     (proyecto privado: npm admite aquí la versión de producto tal cual)
 *   - frontend/public/sw.js (nombre de la caché del service worker)
 *
 * Uso:
 *   npm run version                              → usa la fecha y hora actuales
 *   npm run version -- "Alpha 26.1227.1135"      → fija una versión concreta
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatVersion, VERSION_PATTERN } from '../backend/src/version.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const requested = process.argv.slice(2).join(' ').trim();
if (requested && !VERSION_PATTERN.test(requested)) {
  console.error(`✗ Versión no válida: «${requested}». Usa el formato «Alpha YY.MMDD.HHSS».`);
  process.exit(1);
}
const version = requested || formatVersion(new Date());
// Misma versión en minúsculas y sin espacios para el nombre de la caché PWA:
//   Alpha 26.1227.1036  →  dinamic-os-alpha-26.1227.1036
const cacheVersion = `dinamic-os-${version.toLowerCase().replace(/\s+/g, '-')}`;

await writeFile(path.join(root, 'VERSION'), `${version}\n`, 'utf8');

// package.json (raíz y módulos) y package-lock.json
for (const relative of ['package.json', 'backend/package.json', 'frontend/package.json']) {
  const file = path.join(root, relative);
  const pkg = JSON.parse(await readFile(file, 'utf8'));
  pkg.version = version;
  await writeFile(file, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

const lockPath = path.join(root, 'package-lock.json');
try {
  const lock = JSON.parse(await readFile(lockPath, 'utf8'));
  lock.version = version;
  if (lock.packages) {
    for (const key of ['', 'backend', 'frontend']) {
      if (lock.packages[key]) lock.packages[key].version = version;
    }
  }
  await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
} catch {
  /* sin package-lock.json: no es imprescindible para arrancar */
}

// Caché del service worker
const swPath = path.join(root, 'frontend', 'public', 'sw.js');
const sw = await readFile(swPath, 'utf8');
const pattern = /const VERSION = '[^']*';/;
if (!pattern.test(sw)) {
  throw new Error('No se encontró «const VERSION» en frontend/public/sw.js');
}
await writeFile(swPath, sw.replace(pattern, `const VERSION = '${cacheVersion}';`), 'utf8');

console.log(`✓ Versión de producto:      ${version}`);
console.log(`✓ Caché del service worker: ${cacheVersion}`);
