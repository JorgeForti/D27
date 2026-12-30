/**
 * Registro de aplicaciones de Dinamic OS.
 * Para añadir una aplicación nueva: crea su módulo en public/js/apps/<id>/,
 * impórtalo aquí y regístralo con registerApp({ id, iconUrl, mount(ctx) }).
 * Después inserta (o actualiza) su fila en dbo.apps de SQL Server.
 */
import { registerApp } from '../core/appRegistry.js';
import { systemApp } from './system/index.js';
import { charlasApp } from './charlas/index.js';
import { noticiasApp } from './noticias/index.js';
import { tareasApp } from './tareas/index.js';

export function registerApps() {
  registerApp(systemApp);
  registerApp(charlasApp);
  registerApp(noticiasApp);
  registerApp(tareasApp);
}
