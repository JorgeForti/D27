/**
 * Lanzador raíz de Dinamic OS: arranca a la vez el backend (puerto 3000) y el
 * frontend (puerto 8080), cada uno como proceso independiente.
 *
 * Uso:
 *   npm start                 → HTTP  (backend :3000 · frontend :8080)
 *   npm start -- --https      → HTTPS (certificados autofirmados locales)
 *   npm run dev               → igual que start, con recarga del servidor
 *   npm run dev:https         → dev + HTTPS
 *
 * Variables de entorno (PORT, HOST, HTTPS, DB_*, API_URL…) se heredan en ambos
 * procesos; cada módulo lee además su propio .env (backend/.env, frontend/.env).
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const flags = new Set(process.argv.slice(2));
const useHttps = flags.has('--https') || flags.has('--ssl');
const watch = flags.has('--watch');

const env = { ...process.env };
if (useHttps) env.HTTPS = 'true';

const targets = [
  { name: 'backend', entry: path.join(root, 'backend', 'src', 'index.js') },
  { name: 'frontend', entry: path.join(root, 'frontend', 'server', 'index.js') },
];

let shuttingDown = false;
let exitCode = 0;
const children = [];

function shutdown(code = 0, signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;
  exitCode = code ?? 0;
  if (children.length === 0) process.exit(exitCode);
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      try {
        child.kill(signal);
      } catch {
        /* el proceso ya no existe */
      }
    }
  }
  // Red de seguridad: si algún hijo no termina a tiempo, salimos igualmente.
  const timer = setTimeout(() => process.exit(exitCode || 1), 4000);
  timer.unref();
}

function maybeFinish() {
  if (!shuttingDown) return;
  const allDone = children.every((child) => child.exitCode !== null || child.signalCode !== null);
  if (allDone) process.exit(exitCode);
}

for (const target of targets) {
  const nodeArgs = [...(watch ? ['--watch'] : []), target.entry];
  const child = spawn(process.execPath, nodeArgs, {
    cwd: root,
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
  });

  child.on('exit', (code, signal) => {
    if (shuttingDown) {
      maybeFinish();
      return;
    }
    console.error(
      `[start] El proceso ${target.name} terminó (${signal || `código ${code}`}). Cerrando el resto…`,
    );
    shutdown(code || 1, 'SIGTERM');
  });
  child.on('error', (error) => {
    console.error(`[start] No se pudo iniciar ${target.name}:`, error);
    shutdown(1, 'SIGTERM');
  });

  children.push(child);
}

process.on('SIGINT', () => shutdown(0, 'SIGINT'));
process.on('SIGTERM', () => shutdown(0, 'SIGTERM'));
