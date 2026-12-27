/**
 * Utilidades criptográficas para las cuentas de usuario:
 * - Claves de acceso con scrypt (sal aleatoria por usuario) y comparación en
 *   tiempo constante.
 * - Tokens de sesión aleatorios (solo se guarda su hash SHA-256 en SQL Server).
 */
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** Devuelve «scrypt$<sal hex>$<clave derivada hex>». */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(String(password), salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return `scrypt$${salt.toString('hex')}$${Buffer.from(derived).toString('hex')}`;
}

/** Compara una clave en claro con el hash almacenado. */
export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (salt.length === 0 || expected.length === 0) return false;
  const derived = Buffer.from(await scrypt(String(password), salt, expected.length, SCRYPT_OPTIONS));
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/** Hash ficticio para gastar el mismo tiempo cuando el usuario no existe. */
export const DUMMY_PASSWORD_HASH = `scrypt$${'00'.repeat(16)}$${'00'.repeat(32)}`;

/** Token opaco de sesión (se entrega una sola vez al cliente). */
export function generateSessionToken() {
  return randomBytes(32).toString('base64url');
}

/** Hash SHA-256 del token: es lo único que se persiste en SQL Server. */
export function hashSessionToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}
