/**
 * Registro de aplicaciones del cliente.
 * Cada app instalada en SQL Server debe tener aquí su definición de interfaz.
 * Añadir una app = insertar su fila en dbo.apps + registrar su definición.
 */

const registry = new Map();

/**
 * @param {{id:string, iconUrl?:string, mount:(ctx:object)=>(void|Function|{destroy:Function})}} definition
 */
export function registerApp(definition) {
  if (!definition?.id) throw new Error('Una aplicación debe tener un id.');
  if (typeof definition.mount !== 'function') {
    throw new Error(`La aplicación "${definition.id}" debe implementar mount(ctx).`);
  }
  registry.set(definition.id, definition);
}

export function getAppDefinition(id) {
  return registry.get(id) || null;
}

export function listRegisteredApps() {
  return [...registry.values()];
}
