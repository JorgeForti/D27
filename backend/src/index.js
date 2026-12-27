/**
 * Punto de entrada del backend de Dinamic OS.
 * Arranca la API (puerto 3000 por defecto), mantiene reintentos de conexión
 * con SQL Server y cierra de forma ordenada ante SIGINT/SIGTERM.
 */
import { config } from './config.js';
import { startServer } from './app.js';
import { closeDatabase, getDbState, getPool } from './db.js';

async function runStandalone() {
  const { server, url, https } = await startServer();

  // Reintento periódico de conexión con SQL Server (no bloquea el arranque).
  const reconnectTimer = setInterval(() => {
    if (!getDbState().connected) getPool().catch(() => {});
  }, 5000);
  reconnectTimer.unref();

  console.log(
    `[backend] API escuchando en ${url} (${https ? 'HTTPS' : 'HTTP'}). ` +
      `El escritorio está en ${config.frontendUrl} (módulo frontend).`,
  );

  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    clearInterval(reconnectTimer);
    console.log(`\n[backend] ${signal} recibido, cerrando…`);
    await new Promise((resolve) => server.close(resolve));
    await closeDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    console.error('[backend] Promesa rechazada sin manejar:', reason);
  });
  return url;
}

runStandalone().catch((error) => {
  if (error?.code === 'EADDRINUSE') {
    console.error(`[backend] El puerto ${config.port} ya está en uso. Cambia PORT en backend/.env.`);
  } else {
    console.error('[backend] No se pudo iniciar Dinamic OS:', error);
  }
  process.exit(1);
});
