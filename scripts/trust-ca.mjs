/**
 * Confía en la CA local de Dinamic OS (certs/ca.crt) para que el navegador
 * acepte HTTPS en local sin avisos y la PWA pueda usar su service worker.
 *
 * Uso: npm run certs:trust
 *
 * En macOS se añade la CA al llavero de inicio de sesión (puede pedir la
 * contraseña del usuario). En Windows y Linux se muestran los comandos
 * equivalentes para ejecutarlos manualmente.
 */
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const caPath = path.join(root, 'certs', 'ca.crt');

if (!existsSync(caPath)) {
  console.error('No existe certs/ca.crt. Genera primero los certificados con: npm run certs');
  process.exit(1);
}

if (process.platform === 'darwin') {
  const keychain = path.join(os.homedir(), 'Library', 'Keychains', 'login.keychain-db');
  console.log(`Confianza de la CA local en el llavero de macOS:\n  ${caPath}`);
  const result = spawnSync('security', ['add-trusted-cert', '-d', '-r', 'trustRoot', '-k', keychain, caPath], {
    stdio: 'inherit',
  });
  if (result.status === 0) {
    console.log('\n✓ CA local confiada. Reinicia el navegador y vuelve a abrir https://localhost:8080');
  } else {
    console.error('\nNo se pudo añadir la CA al llavero. También puedes hacerlo desde Acceso a Llaveros.');
    process.exit(result.status ?? 1);
  }
} else if (process.platform === 'win32') {
  console.log('Ejecuta como administrador (PowerShell o CMD):');
  console.log(`  certutil -user -addstore Root "${caPath}"`);
} else {
  console.log('Para confiar en la CA local en Linux:');
  console.log(`  # Chrome/Chromium (almacén NSS del usuario):`);
  console.log(`  certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n "Dinamic OS Local CA" -i "${caPath}"`);
  console.log(`  # Sistema (Debian/Ubuntu):`);
  console.log(`  sudo cp "${caPath}" /usr/local/share/ca-certificates/dinamic-os-ca.crt && sudo update-ca-certificates`);
}
