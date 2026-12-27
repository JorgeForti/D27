import { api, ApiError } from './api.js';
import { emit } from './events.js';

const CACHE_KEY = 'dinamic.os.bootstrap.v1';

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.data?.preferences || !Array.isArray(parsed.data.apps)) return null;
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
  };
}

/**
 * Estado global de la sesión. El servidor SQL es la fuente de verdad; las
 * mutaciones se aplican de forma optimista y se revierten si fallan.
 */
class Store {
  constructor() {
    this.prefs = null;
    this.apps = [];
    this.system = null;
    this.offline = false;
    this.fromCache = false;
    this.cachedAt = null;

    this._prefSeq = 0;
    this._appSeq = 0;
    this._prefTokens = new Map();
    this._appTokens = new Map();
    this._persistTimer = null;
  }

  async boot() {
    try {
      const data = await api.bootstrap();
      this._hydrate(data);
      this.offline = false;
      this.fromCache = false;
      this.cachedAt = null;
      this._persistCacheNow();
      return { offline: false };
    } catch (error) {
      const cached = readCache();
      if (cached && error instanceof ApiError && error.isNetworkError) {
        this._hydrate(cached.data);
        this.offline = true;
        this.fromCache = true;
        this.cachedAt = cached.savedAt || null;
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
    this._hydrate(data);
    this.offline = false;
    this.fromCache = false;
    this.cachedAt = null;
    this._persistCacheNow();

    emit('prefs:changed', {
      preferences: this.prefs,
      previous: previousPrefs,
      keys: Object.keys(this.prefs),
      source: 'refresh',
    });
    emit('apps:changed', {
      apps: this.apps,
      previousApps,
      keys: null,
      source: 'refresh',
    });
    emit('system:changed', { system: this.system, offline: false });
    return data;
  }

  _hydrate(data) {
    const normalized = normalizeData(data);
    this.prefs = normalized.preferences;
    this.apps = normalized.apps;
    this.system = normalized.system;
    this._prefTokens.clear();
    this._appTokens.clear();
  }

  _persistCacheNow() {
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({
          savedAt: Date.now(),
          data: { preferences: this.prefs, apps: this.apps, system: this.system },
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
