/**
 * Genera (o renueva) los certificados TLS locales del frontend: la CA local
 * compartida y el certificado del servidor firmado por ella.
 * Uso: npm run certs --workspace frontend
 */
import { config } from './config.js';
import { ensureCertificates } from './tls.js';

const result = await ensureCertificates({
  certPath: config.tls.certPath,
  keyPath: config.tls.keyPath,
  caCertPath: config.tls.caCertPath,
  caKeyPath: config.tls.caKeyPath,
  force: true,
});

console.log('✓ Certificados TLS generados:');
console.log(`  CA:   ${result.caCertPath}`);
console.log(`  cert: ${result.certPath}`);
console.log(`  key:  ${result.keyPath}`);
