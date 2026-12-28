import { api, ApiError, getSessionToken } from './api.js';
import { emit } from './events.js';

const CACHE_KEY = 'dinamic.os.bootstrap.v2';

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.data?.preferences || !Array.isArray(parsed.data.apps) || !parsed.data.user) return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeData(data) {
  return {
    preferences: { ...data.preferences },
    apps: data.apps.map((app) => ({ ...app })),
    system: data.system ? { ...data.system } : null,
    user: data.user ? { ...data.user, permissions: [...(data.user.permissions || [])] } : null,
    permissions: Array.isArray(data.permissions) ? data.permissions.map((item) => ({ ...item })) : [],
    appPermissions: data.appPermissions ? { ...data.appPermissions } : {},
    session: data.session ? { ...data.session } : null,
  };
}

/**
 * Estado global de la sesión. El servidor SQL es la fuente de verdad; las
 * mutaciones se aplican de forma optimista y se revierten si fallan.
 *
 * Todo el estado es por usuario: al cerrar sesión se limpia por completo,
 * incluida la caché local usada para el modo sin conexión.
 */
class Store {
  constructor() {
    this.prefs = null;
    this.apps = [];
    this.system = null;
    this.user = null;
    this.permissions = [];
    this.appPermissions = {};
    this.session = null;
    this.offline = false;
    this.fromCache = false;
    this.cachedAt = null;

    this._prefSeq = 0;
    this._appSeq = 0;
    this._prefTokens = new Map();
    this._appTokens = new Map();
    this._persistTimer = null;
  }

  /** true si la cuenta tiene el acceso indicado (los administradores tienen todos). */
  hasPermission(permission) {
    if (!this.user) return false;
    return this.user.isAdmin === true || (this.user.permissions || []).includes(permission);
  }

  /** true si la cuenta puede abrir la aplicación indicada (según su acceso mínimo). */
  canAccessApp(appId) {
    const required = this.appPermissions?.[appId];
    return !required || this.hasPermission(required);
  }

  async boot() {
    try {
      const data = await api.bootstrap();
      this._hydrate(data);
      this.offline = false;
      this.fromCache = false;
      this.cachedAt = null;
      this._persistCacheNow();
      this._announce({ source: 'refresh' });
      return { offline: false };
    } catch (error) {
      const cached = readCache();
      if (cached && error instanceof ApiError && error.isNetworkError && getSessionToken()) {
        this._hydrate(cached.data);
        this.offline = true;
        this.fromCache = true;
        this.cachedAt = cached.savedAt || null;
        this._announce({ source: 'refresh' });
        return { offline: true, cached: true, cachedAt: this.cachedAt };
      }
      throw error;
    }
  }

  /** Vuelve a sincronizar todo con el servidor (p. ej. al recuperar conexión). */
  async refreshFromServer() {
    const data = await api.bootstrap();
    const previousPrefs = this.prefs ? { ...this.prefs } : null;
    const previousApps = this.apps.map((app) => ({ ...app }));
    const previousUser = this.user ? { ...this.user } : null;
    this._hydrate(data);
    this.offline = false;
    this.fromCache = false;
    this.cachedAt = null;
    this._persistCacheNow();
    this._announce({ source: 'refresh', previousPrefs, previousApps, previousUser });
    return data;
  }

  _announce({ source = 'refresh', previousPrefs = null, previousApps = null, previousUser = undefined } = {}) {
    if (this.prefs) {
      emit('prefs:changed', {
        preferences: this.prefs,
        previous: previousPrefs,
        keys: Object.keys(this.prefs),
        source,
      });
    }
    emit('apps:changed', {
      apps: this.apps,
      previousApps,
      keys: null,
      source,
    });
    emit('auth:changed', {
      user: this.user,
      previous: previousUser === undefined ? null : previousUser,
      permissionsChanged: previousUser ? JSON.stringify(previousUser.permissions) !== JSON.stringify(this.user?.permissions) : false,
      source,
    });
    emit('system:changed', { system: this.system, offline: this.offline });
  }

  _hydrate(data) {
    const normalized = normalizeData(data);
    this.prefs = normalized.preferences;
    this.apps = normalized.apps;
    this.system = normalized.system;
    this.user = normalized.user;
    this.permissions = normalized.permissions;
    this.appPermissions = normalized.appPermissions;
    this.session = normalized.session;
    this._prefTokens.clear();
    this._appTokens.clear();
  }

  _persistCacheNow() {
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({
          savedAt: Date.now(),
          data: {
            preferences: this.prefs,
            apps: this.apps,
            system: this.system,
            user: this.user,
            permissions: this.permissions,
            appPermissions: this.appPermissions,
            session: this.session,
          },
        }),
      );
    } catch {
      /* almacenamiento lleno o bloqueado: el escritorio sigue funcionando */
    }
  }

  _schedulePersist() {
    clearTimeout(this._persistTimer);
    this._persistTimer = setTimeout(() => this._persistCacheNow(), 200);
  }

  /** Limpia todo el estado y la caché local (al cerrar sesión o caducar). */
  clear() {
    clearTimeout(this._persistTimer);
    this.prefs = null;
    this.apps = [];
    this.system = null;
    this.user = null;
    this.permissions = [];
    this.appPermissions = {};
    this.session = null;
    this.offline = false;
    this.fromCache = false;
    this.cachedAt = null;
    this._prefTokens.clear();
    this._appTokens.clear();
    try {
      localStorage.removeItem(CACHE_KEY);
    } catch {
      /* almacenamiento bloqueado */
    }
  }

  getApp(id) {
    return this.apps.find((app) => app.id === id) || null;
  }

  _toastError(title, error) {
    let message = error?.message || 'Ocurrió un error inesperado.';
    if (error instanceof ApiError && error.code === 'NETWORK_ERROR') {
      message = 'Sin conexión con el servidor. El cambio no se guardó.';
    } else if (this.offline) {
      message = 'Sin conexión. El cambio no se pudo guardar en SQL Server.';
    }
    emit('toast:show', { kind: 'error', title, message });
  }

  /**
   * Actualiza preferencias globales (optimista, con resolución por clave para
   * que dos cambios rápidos no se pisen entre sí).
   */
  async updatePreferences(patch, { silent = false } = {}) {
    if (!this.prefs) throw new Error('El estado aún no está inicializado.');
    const keys = Object.keys(patch);
    if (keys.length === 0) return this.prefs;

    const previous = { ...this.prefs };
    const token = ++this._prefSeq;
    for (const key of keys) this._prefTokens.set(key, token);

    this.prefs = { ...this.prefs, ...patch };
    emit('prefs:changed', {
      preferences: this.prefs,
      previous,
      keys,
      source: 'local',
    });

    try {
      const saved = await api.updatePreferences(patch);
      const confirmed = [];
      for (const key of keys) {
        if (this._prefTokens.get(key) === token) {
          this.prefs[key] = saved[key];
          confirmed.push(key);
        }
      }
      if (saved.updatedAt) this.prefs.updatedAt = saved.updatedAt;
      if (confirmed.length > 0) {
        emit('prefs:changed', {
          preferences: this.prefs,
          previous,
          keys: confirmed,
          source: 'server',
        });
      }
      this._schedulePersist();
      return saved;
    } catch (error) {
      const reverted = [];
      for (const key of keys) {
        if (this._prefTokens.get(key) === token) {
          this.prefs[key] = previous[key];
          reverted.push(key);
        }
      }
      if (reverted.length > 0) {
        emit('prefs:changed', {
          preferences: this.prefs,
          previous,
          keys: reverted,
          source: 'rollback',
        });
      }
      if (!silent) this._toastError('No se pudo guardar el ajuste', error);
      throw error;
    }
  }

  /** Actualiza los ajustes de funcionamiento de una aplicación. */
  async updateApp(id, patch) {
    const app = this.getApp(id);
    if (!app) throw new Error(`La aplicación «${id}» no existe en el estado.`);
    const keys = Object.keys(patch);
    if (keys.length === 0) return app;

    const previous = { ...app };
    const token = ++this._appSeq;
    for (const key of keys) this._appTokens.set(`${id}:${key}`, token);

    // Mismo objeto app + emisión para que dock, ventanas y SISTEMA reaccionen.
    Object.assign(app, patch);
    emit('apps:changed', {
      apps: this.apps,
      app,
      previous,
      keys,
      source: 'local',
      id,
    });

    try {
      const saved = await api.updateApp(id, patch);
      const confirmed = [];
      for (const key of keys) {
        if (this._appTokens.get(`${id}:${key}`) === token) {
          app[key] = saved[key];
          confirmed.push(key);
        }
      }
      if (saved.updatedAt) app.updatedAt = saved.updatedAt;
      if (confirmed.length > 0) {
        emit('apps:changed', {
          apps: this.apps,
          app,
          previous,
          keys: confirmed,
          source: 'server',
          id,
        });
      }
      this._schedulePersist();
      return saved;
    } catch (error) {
      const reverted = [];
      for (const key of keys) {
        if (this._appTokens.get(`${id}:${key}`) === token) {
          app[key] = previous[key];
          reverted.push(key);
        }
      }
      if (reverted.length > 0) {
        emit('apps:changed', {
          apps: this.apps,
          app,
          previous,
          keys: reverted,
          source: 'rollback',
          id,
        });
      }
      this._toastError(`No se pudo actualizar «${app.name}»`, error);
      throw error;
    }
  }

  /** Restaura los valores de fábrica de una aplicación en SQL Server. */
  async resetApp(id) {
    const app = this.getApp(id);
    if (!app) throw new Error(`La aplicación «${id}» no existe en el estado.`);
    const previous = { ...app };
    try {
      const saved = await api.resetApp(id);
      Object.assign(app, saved);
      emit('apps:changed', {
        apps: this.apps,
        app,
        previous,
        keys: Object.keys(saved),
        source: 'server',
        reset: true,
        id,
      });
      this._schedulePersist();
      return saved;
    } catch (error) {
      this._toastError(`No se pudo restaurar «${app.name}»`, error);
      throw error;
    }
  }
}

export const store = new Store();
