/**
 * SISTEMA — primera aplicación de Dinamic OS.
 * Permite configurar la apariencia, el escritorio, el Dock y el funcionamiento
 * de cada aplicación. Todos los cambios se guardan en SQL Server.
 */
import { store } from '../../core/store.js';
import { emit, on } from '../../core/events.js';
import { api } from '../../core/api.js';
import { showToast } from '../../core/toast.js';
import {
  confirmDialog,
  formDialog,
  showInstallHelpDialog,
} from '../../core/dialogs.js';
import { pwa } from '../../core/pwa.js';
import { icon } from '../../core/icons.js';
import {
  ACCENTS,
  APPEARANCE_OPTIONS,
  APP_SIZE_MAX,
  APP_VERSION,
  DOCK_POSITIONS,
  DOCK_SIZES,
  WALLPAPERS,
} from '../../core/constants.js';
import { clamp, escapeHtml, iconUrl } from '../../core/utils.js';
import {
  changePasswordDialog,
  companiesView,
  confirmDeleteUser,
  openCompanyDialog,
  openUserDialog,
  usersView,
} from './admin.js';

const SECTIONS = Object.freeze([
  {
    id: 'general',
    label: 'General',
    icon: 'sliders',
    group: 'Sistema',
    subtitle: 'Tu cuenta y el comportamiento básico del escritorio.',
  },
  {
    id: 'apariencia',
    label: 'Apariencia',
    icon: 'palette',
    group: 'Sistema',
    permission: 'sistema.preferences',
    subtitle: 'Color, fondo de pantalla y efectos visuales del escritorio.',
  },
  {
    id: 'escritorio',
    label: 'Escritorio y Dock',
    icon: 'monitor',
    group: 'Sistema',
    permission: 'sistema.preferences',
    subtitle: 'Posición y tamaño del Dock, reloj y accesibilidad.',
  },
  {
    id: 'empresas',
    label: 'Empresas',
    icon: 'building',
    group: 'Administración',
    platformOnly: true,
    subtitle: 'Registra empresas y su cuenta administradora inicial con todos los accesos.',
    keywords: 'empresa empresas compania compañia registro fiscal referencia administrador',
  },
  {
    id: 'usuarios',
    label: 'Usuarios y accesos',
    icon: 'users',
    group: 'Administración',
    permission: 'sistema.users',
    subtitle: 'Crea usuarios, asígnales accesos y decide quién puede entrar.',
    keywords: 'usuario usuarios accesos permisos roles administrador clave',
  },
  {
    id: 'aplicaciones',
    label: 'Aplicaciones',
    icon: 'grid',
    group: 'Aplicaciones',
    permission: 'sistema.apps',
    subtitle: 'Decide cómo se inicia, se muestra y se comporta cada aplicación.',
  },
  {
    id: 'acerca',
    label: 'Acerca de',
    icon: 'info',
    group: 'Información',
    subtitle: 'Detalles de Dinamic OS y del entorno de ejecución.',
  },
]);
const SECTION_IDS = new Set(SECTIONS.map((section) => section.id));
const PROTECTED_KEYS = Object.freeze({ sistema: ['enabled', 'pinnedToDock'] });
const FALLBACK_ICON = '/assets/icons/brand.svg';

/** Secciones visibles para la cuenta con sesión según sus accesos. */
function visibleSections() {
  const user = store.user;
  return SECTIONS.filter((item) => {
    if (item.permission && !store.hasPermission(item.permission)) return false;
    if (item.platformOnly && !user?.isPlatformAdmin) return false;
    return true;
  });
}

function isSectionVisible(id) {
  return visibleSections().some((item) => item.id === id);
}

function initialOf(name) {
  return String(name || '').trim().charAt(0).toUpperCase() || 'I';
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const day = date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
}

function formatDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

function userRoleLabel(user) {
  if (user?.isPlatformAdmin) return 'Administración de plataforma';
  if (user?.isAdmin) return 'Administrador de empresa';
  return 'Usuario';
}

function userShortRole(user) {
  if (user?.isPlatformAdmin) return 'Plataforma';
  if (user?.isAdmin) return 'Administrador';
  return 'Usuario';
}

/* ───────────────────────────── Helpers de plantilla ───────────────────────────── */

function normalize(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function appIcon(app) {
  return iconUrl(app);
}

function prefSwitchHtml(key, label) {
  return `<button type="button" class="switch" role="switch" aria-checked="${Boolean(
    store.prefs[key],
  )}" data-pref="${key}" aria-label="${escapeHtml(label)}"></button>`;
}

function appSwitchHtml(app, key, label) {
  const locked = PROTECTED_KEYS[app.id]?.includes(key) === true;
  return `<button type="button" class="switch" role="switch" aria-checked="${Boolean(
    app[key],
  )}" data-app-setting="${key}" aria-label="${escapeHtml(label)}" ${
    locked ? 'disabled aria-disabled="true" title="Protegido por el sistema"' : ''
  }></button>`;
}

function prefRowHtml(key, title, description) {
  return `
    <div class="sys-row">
      <div class="sys-row-copy">
        <div class="sys-row-title">${title}</div>
        <p class="sys-row-desc">${description}</p>
      </div>
      <div class="sys-row-control">${prefSwitchHtml(key, title.replace(/<[^>]+>/g, ''))}</div>
    </div>`;
}

function appRowHtml(app, key, title, description) {
  const locked = PROTECTED_KEYS[app.id]?.includes(key) === true;
  return `
    <div class="sys-row ${locked ? 'is-protected' : ''}">
      <div class="sys-row-copy">
        <div class="sys-row-title">${escapeHtml(title)}${
          locked
            ? `<span class="sys-lock">${icon('lock', 11)}<span>Protegido</span></span>`
            : ''
        }</div>
        <p class="sys-row-desc">${escapeHtml(description)}</p>
      </div>
      <div class="sys-row-control">${appSwitchHtml(app, key, title)}</div>
    </div>`;
}

function pageHeaderHtml(section) {
  return `
    <header class="sys-page-header">
      <h1 class="sys-page-title">${section.label}</h1>
      <p class="sys-page-subtitle">${section.subtitle}</p>
    </header>`;
}

function pwaSummary() {
  const state = pwa.getState();
  if (!state.supported) {
    return { tone: 'off', text: 'No disponible en este navegador' };
  }
  if (state.updateWaiting) {
    return { tone: 'warn', text: 'Actualización lista para instalar' };
  }
  if (state.registered && state.controlled) {
    return { tone: 'ok', text: 'Activo · funcionamiento sin conexión disponible' };
  }
  if (state.registered) {
    return { tone: 'ok', text: 'Registrado · preparando la caché sin conexión' };
  }
  return { tone: 'warn', text: 'Registrándose…' };
}

function dbSummary() {
  const db = store.system?.database;
  const connected = !store.offline && db?.connected !== false;
  if (!connected) {
    return { tone: 'warn', text: 'Sin conexión · usando la última configuración guardada' };
  }
  const parts = ['Conectado'];
  if (db?.name) parts.push(db.name);
  if (db?.version) parts.push(`SQL Server ${db.version}`);
  return { tone: 'ok', text: parts.join(' · ') };
}

function formatClockParts(date, prefs) {
  const days = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  let hours = date.getHours();
  let suffix = '';
  if (!prefs.clock24) {
    suffix = hours >= 12 ? ' p. m.' : ' a. m.';
    hours = hours % 12 || 12;
  }
  const hh = prefs.clock24 ? String(hours).padStart(2, '0') : String(hours);
  let time = `${hh}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (prefs.showSeconds) time += `:${String(date.getSeconds()).padStart(2, '0')}`;
  return {
    date: `${days[date.getDay()]} ${date.getDate()} ${months[date.getMonth()]}`,
    time: time + suffix,
  };
}

/* ───────────────────────────── Vistas ───────────────────────────── */

function skeletonHtml() {
  return `
    <div class="sys-layout">
      <aside class="sys-sidebar" aria-label="Navegación de Sistema">
        <button type="button" class="sys-profile" data-action="go-general" title="Ir a General y editar tu perfil">
          <span class="sys-avatar" data-sys-avatar aria-hidden="true">I</span>
          <span class="sys-profile-copy">
            <span class="sys-profile-name" data-sys-username>Invitado</span>
            <span class="sys-profile-sub">Cuenta local</span>
          </span>
          ${icon('chevronRight', 14)}
        </button>
        <div class="sys-search">
          ${icon('search', 15)}
          <input type="search" class="sys-search-input" placeholder="Buscar ajustes" aria-label="Buscar ajustes" autocomplete="off" autocapitalize="off" spellcheck="false">
          <button type="button" class="sys-search-clear" aria-label="Borrar búsqueda" hidden>${icon('x', 11)}</button>
        </div>
        <nav class="sys-nav" data-sys-nav aria-label="Secciones de Sistema"></nav>
        <div class="sys-sidebar-footer">
          <span class="sys-db-pill" data-sys-dbpill><span class="db-dot" aria-hidden="true"></span><span data-sys-dbtext>SQL Server</span></span>
        </div>
      </aside>
      <main class="sys-main" data-sys-main tabindex="-1">
        <div class="sys-main-inner" data-sys-main-inner></div>
      </main>
    </div>`;
}

function generalView() {
  const user = store.user || {};
  const name = user.displayName || 'Invitado';
  const roleLabel = userRoleLabel(user);
  const companyLabel = user.companyName
    ? `${user.companyName}${user.companyReference ? ` · ${user.companyReference}` : ''}`
    : 'Dinamic OS · Plataforma';
  const canPreferences = store.hasPermission('sistema.preferences');
  const initial = initialOf(name);

  return `
    <section class="sys-section sys-section--general" data-section="general" aria-labelledby="sys-title-general">
      <header class="sys-page-header">
        <h1 class="sys-page-title" id="sys-title-general">General</h1>
        <p class="sys-page-subtitle">Tu cuenta y el comportamiento básico del escritorio.</p>
      </header>

      <div class="sys-hero">
        <span class="sys-hero-avatar" data-sys-hero-avatar aria-hidden="true">${escapeHtml(initial)}</span>
        <div class="sys-hero-copy">
          <span class="sys-eyebrow">${escapeHtml(roleLabel)}</span>
          <h2 data-sys-hero-name>${escapeHtml(name)}</h2>
          <p>@${escapeHtml(user.username || 'invitado')} · ${escapeHtml(companyLabel)}</p>
        </div>
        <span class="sys-chip sys-chip--ok"><span class="db-dot" aria-hidden="true"></span>Sesión activa</span>
      </div>

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Cuenta</h2>
          <p>Estos son los datos con los que has iniciado sesión en Dinamic OS.</p>
        </div>
        <dl class="sys-account-list">
          <div><dt>Nombre visible</dt><dd>${escapeHtml(name)}</dd></div>
          <div><dt>Usuario</dt><dd>@${escapeHtml(user.username || '—')}</dd></div>
          <div><dt>Empresa</dt><dd>${escapeHtml(user.companyName || 'Dinamic OS · Plataforma')}${
            user.companyReference ? ` <span class="sys-muted">(${escapeHtml(user.companyReference)})</span>` : ''
          }</dd></div>
          <div><dt>Rol</dt><dd>${escapeHtml(roleLabel)}</dd></div>
        </dl>
        <div class="sys-divider"></div>
        <div class="sys-action-row">
          <div class="sys-action-copy">
            <strong>Clave de acceso</strong>
            <span>Cambia la clave con la que entras en tu cuenta. Se cerrarán las demás sesiones abiertas.</span>
          </div>
          <button type="button" class="btn btn--secondary" data-action="change-password">
            ${icon('key', 15)}<span>Cambiar clave…</span>
          </button>
        </div>
        <div class="sys-divider"></div>
        <div class="sys-action-row">
          <div class="sys-action-copy">
            <strong>Cerrar sesión</strong>
            <span>Se cerrarán las ventanas abiertas y volverás a la pantalla de acceso.</span>
          </div>
          <button type="button" class="btn btn--secondary" data-action="logout">
            ${icon('power', 15)}<span>Cerrar sesión</span>
          </button>
        </div>
      </div>

      ${
        canPreferences
          ? `<div class="sys-card">
              <div class="sys-card-head">
                <h2>Reloj</h2>
                <p>Formato de la hora que aparece en la barra de menús.</p>
              </div>
              ${prefRowHtml('clock24', 'Formato de 24 horas', 'Muestra la hora en formato 00–23. Desactívalo para usar a. m. / p. m.')}
              <div class="sys-divider"></div>
              ${prefRowHtml('showSeconds', 'Mostrar segundos', 'Añade los segundos al reloj de la barra de menús y de la vista previa.')}
            </div>`
          : `<div class="sys-inline-note" role="note">
              <span class="sys-inline-note-icon" aria-hidden="true">${icon('lock', 16)}</span>
              <div class="sys-inline-note-copy">
                <strong>Apariencia y escritorio restringidos</strong>
                <span>Tu cuenta no tiene el acceso «Cambiar apariencia y escritorio». Pídeselo a una persona administradora.</span>
              </div>
            </div>`
      }

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Sesión</h2>
          <p>Reinicia el escritorio para aplicar los cambios de inicio automático.</p>
        </div>
        <div class="sys-action-row">
          <div class="sys-action-copy">
            <strong>Reiniciar escritorio</strong>
            <span>Cierra todas las ventanas y vuelve a abrir las aplicaciones con inicio automático.</span>
          </div>
          <button type="button" class="btn btn--secondary" data-action="restart-desktop">
            ${icon('rotateCcw', 15)}<span>Reiniciar…</span>
          </button>
        </div>
      </div>
    </section>`;
}

function themeOptionHtml(option) {
  return `
    <button type="button" class="sys-theme-card" role="radio" aria-checked="false" data-appearance="${option.id}">
      <span class="theme-thumb theme-thumb--${option.id}" aria-hidden="true">
        <span class="theme-thumb-bar"></span>
        <span class="theme-thumb-window"><i></i><i></i><i></i></span>
        <span class="theme-thumb-dock"><i></i><i></i><i></i></span>
        <span class="theme-thumb-check">${icon('check', 12)}</span>
      </span>
      <span class="sys-theme-name">${icon(option.id === 'auto' ? 'auto' : option.id === 'light' ? 'sun' : 'moon', 15)}<span>${option.label}</span></span>
    </button>`;
}

function appearanceView() {
  return `
    <section class="sys-section sys-section--apariencia" data-section="apariencia" aria-labelledby="sys-title-apariencia">
      <header class="sys-page-header">
        <h1 class="sys-page-title" id="sys-title-apariencia">Apariencia</h1>
        <p class="sys-page-subtitle">Color, fondo de pantalla y efectos visuales del escritorio.</p>
      </header>

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Modo de apariencia</h2>
          <p>Elige cómo se ven las ventanas, los menús y el Dock. «Automático» sigue al sistema.</p>
        </div>
        <div class="sys-theme-options" role="radiogroup" aria-label="Modo de apariencia">
          ${APPEARANCE_OPTIONS.map(themeOptionHtml).join('')}
        </div>
      </div>

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Color de acento</h2>
          <p>Se usa en controles, selecciones y el indicador de la app activa.</p>
        </div>
        <div class="accent-options" role="radiogroup" aria-label="Color de acento">
          ${ACCENTS.map(
            (accent) => `
            <button type="button" class="accent-swatch" role="radio" aria-checked="false" data-accent-option="${accent.id}" aria-label="${accent.label}" title="${accent.label}" style="--swatch-color:${accent.color}">
              <span class="accent-dot">${icon('check', 14)}</span>
            </button>`,
          ).join('')}
        </div>
      </div>

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Fondo de pantalla</h2>
          <p>Cinco paisajes abstractos que se adaptan al modo claro y oscuro.</p>
        </div>
        <div class="wallpaper-grid" role="radiogroup" aria-label="Fondo de pantalla">
          ${WALLPAPERS.map(
            (wallpaper) => `
            <button type="button" class="wallpaper-option" role="radio" aria-checked="false" data-wallpaper-option="${wallpaper.id}" aria-label="Fondo ${wallpaper.label}">
              <span class="wallpaper-thumb" data-wallpaper="${wallpaper.id}" aria-hidden="true"></span>
              <span class="wallpaper-option-label">${wallpaper.label}</span>
              <span class="wallpaper-check" aria-hidden="true">${icon('check', 11)}</span>
            </button>`,
          ).join('')}
        </div>
      </div>

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Efectos y accesibilidad</h2>
          <p>Ajusta el cristal esmerilado y las animaciones del escritorio.</p>
        </div>
        ${prefRowHtml('reduceTransparency', 'Reducir transparencia', 'Usa superficies sólidas en lugar de cristal esmerilado en menús, Dock y ventanas.')}
        <div class="sys-divider"></div>
        ${prefRowHtml('reduceMotion', 'Reducir movimiento', 'Desactiva las animaciones de apertura, minimizado, maximizado y cambio de fondo.')}
      </div>
    </section>`;
}

function desktopView() {
  return `
    <section class="sys-section sys-section--escritorio" data-section="escritorio" aria-labelledby="sys-title-escritorio">
      <header class="sys-page-header">
        <h1 class="sys-page-title" id="sys-title-escritorio">Escritorio y Dock</h1>
        <p class="sys-page-subtitle">Posición y tamaño del Dock, reloj y accesibilidad.</p>
      </header>

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Dock</h2>
          <p>El Dock da acceso rápido a Aplicaciones, a las apps fijadas y a la Papelera.</p>
        </div>
        <div class="sys-row sys-row--wrap">
          <div class="sys-row-copy">
            <div class="sys-row-title">Posición en pantalla</div>
            <p class="sys-row-desc">Las ventanas se reorganizan para no quedar ocultas tras el Dock.</p>
          </div>
          <div class="sys-row-control">
            <div class="sys-segmented" role="group" aria-label="Posición del Dock">
              ${DOCK_POSITIONS.map(
                (position) => `
                <button type="button" class="sys-seg-btn" data-dock-position-option="${position.id}" aria-pressed="false">
                  ${icon(position.icon, 15)}<span>${position.label}</span>
                </button>`,
              ).join('')}
            </div>
          </div>
        </div>
        <div class="sys-divider"></div>
        <div class="sys-row sys-row--wrap">
          <div class="sys-row-copy">
            <div class="sys-row-title">Tamaño de los iconos</div>
            <p class="sys-row-desc">Ajusta el tamaño de los iconos y del propio Dock.</p>
          </div>
          <div class="sys-row-control">
            <div class="sys-segmented" role="group" aria-label="Tamaño del Dock">
              ${DOCK_SIZES.map(
                (size) => `
                <button type="button" class="sys-seg-btn" data-dock-size-option="${size.id}" aria-pressed="false">
                  <span>${size.label}</span>
                </button>`,
              ).join('')}
            </div>
          </div>
        </div>
        <div class="sys-divider"></div>
        ${prefRowHtml('dockMagnify', 'Ampliación al pasar el cursor', 'Los iconos cercanos al puntero se agrandan suavemente, como en macOS.')}
        <div class="sys-divider"></div>
        ${prefRowHtml('dockAutoHide', 'Ocultar el Dock automáticamente', 'Se muestra al acercar el cursor al borde de la pantalla. En pantallas táctiles permanece visible.')}
      </div>

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Barra de menús</h2>
          <p>Personaliza el reloj y comprueba el resultado en tiempo real.</p>
        </div>
        ${prefRowHtml('clock24', 'Reloj de 24 horas', 'Desactívalo para mostrar la hora con a. m. / p. m.')}
        <div class="sys-divider"></div>
        ${prefRowHtml('showSeconds', 'Mostrar segundos', 'Añade los segundos junto a la hora.')}
        <div class="sys-divider"></div>
        <div class="sys-row sys-row--wrap">
          <div class="sys-row-copy">
            <div class="sys-row-title">Vista previa</div>
            <p class="sys-row-desc">Así se verá el reloj en la barra de menús.</p>
          </div>
          <div class="sys-clock-preview" aria-hidden="true">
            <span data-clock-date></span>
            <span data-clock-time></span>
          </div>
        </div>
      </div>
    </section>`;
}

function appRowListHtml() {
  return store.apps
    .map(
      (app) => `
      <button type="button" class="sys-app-row" data-select-app="${escapeHtml(app.id)}" aria-pressed="false">
        <img class="sys-app-row-icon" src="${escapeHtml(appIcon(app))}" alt="" draggable="false">
        <span class="sys-app-row-copy">
          <span class="sys-app-row-name">${escapeHtml(app.name)}</span>
          <span class="sys-app-row-meta" data-app-row-meta="enabled">v${escapeHtml(app.version)} · ${app.enabled ? 'Activa' : 'Desactivada'}</span>
        </span>
        <span class="sys-app-status-dot" aria-hidden="true"></span>
      </button>`,
    )
    .join('');
}

function appsView() {
  return `
    <section class="sys-section sys-section--apps" data-section="aplicaciones" aria-labelledby="sys-title-aplicaciones">
      <header class="sys-page-header">
        <h1 class="sys-page-title" id="sys-title-aplicaciones">Aplicaciones</h1>
        <p class="sys-page-subtitle">Decide cómo se inicia, se muestra y se comporta cada aplicación.</p>
      </header>
      <div class="sys-apps-layout">
        <aside class="sys-apps-list" aria-label="Aplicaciones instaladas">
          <div class="sys-apps-list-head">
            <span>Instaladas</span>
            <span class="sys-apps-count" data-apps-count>${store.apps.length}</span>
          </div>
          <div class="sys-apps-items" data-apps-list>${appRowListHtml()}</div>
          <p class="sys-apps-note">${icon('checkCircle', 13)}<span>Los cambios se guardan automáticamente en SQL Server.</span></p>
        </aside>
        <div class="sys-app-detail" data-app-detail></div>
      </div>
    </section>`;
}

function appDetailHtml(app) {
  if (!app) {
    return `
      <div class="sys-empty-detail">
        <span class="sys-empty-icon">${icon('grid', 28)}</span>
        <strong>No hay aplicaciones instaladas</strong>
        <span>Registra una aplicación en SQL Server para configurarla aquí.</span>
      </div>`;
  }

  const protectedEnabled = PROTECTED_KEYS[app.id]?.includes('enabled') === true;
  const protectedPinned = PROTECTED_KEYS[app.id]?.includes('pinnedToDock') === true;

  return `
    <div class="sys-app-head">
      <img class="sys-app-icon-lg" src="${escapeHtml(appIcon(app))}" alt="" draggable="false">
      <div class="sys-app-head-copy">
        <div class="sys-app-title-row">
          <h2>${escapeHtml(app.name)}</h2>
          <span class="sys-chip ${app.enabled ? 'sys-chip--ok' : 'sys-chip--muted'}" data-app-chip>
            <span class="sys-chip-dot" aria-hidden="true"></span><span data-app-chip-text>${app.enabled ? 'Activa' : 'Desactivada'}</span>
          </span>
          <span class="sys-chip sys-chip--ghost">v${escapeHtml(app.version)}</span>
        </div>
        <p class="sys-app-desc">${escapeHtml(app.description)}</p>
      </div>
    </div>

    <div class="sys-card">
      <div class="sys-card-head">
        <h2>Inicio y visibilidad</h2>
        <p>Controla cuándo se abre la aplicación y cómo aparece en el escritorio.</p>
      </div>
      ${appRowHtml(app, 'enabled', 'Activa', protectedEnabled ? 'Aplicación esencial del escritorio: siempre debe permanecer activa.' : 'Si la desactivas, se cierran sus ventanas y desaparece del Dock y de Aplicaciones.')}
      <div class="sys-divider"></div>
      ${appRowHtml(app, 'pinnedToDock', 'Mostrar en el Dock', protectedPinned ? 'Sistema siempre está disponible desde el Dock para poder ajustar el escritorio.' : 'Muestra su icono en el Dock. Si la desanclas, podrás abrirla desde Aplicaciones.')}
      <div class="sys-divider"></div>
      ${appRowHtml(app, 'autoStart', 'Iniciar automáticamente', 'Se abre sola cada vez que se inicia o reinicia el escritorio.')}
      <div class="sys-divider"></div>
      ${appRowHtml(app, 'alwaysOnTop', 'Siempre por encima', 'Sus ventanas quedan por delante del resto de aplicaciones, aunque pierdan el foco.')}
    </div>

    <div class="sys-card">
      <div class="sys-card-head">
        <h2>Ventanas</h2>
        <p>Comportamiento y tamaño inicial de las ventanas de esta aplicación.</p>
      </div>
      ${appRowHtml(app, 'rememberWindow', 'Recordar tamaño y posición', 'Reabre sus ventanas donde las dejaste. Si lo desactivas, volverá al tamaño predeterminado.')}
      <div class="sys-divider"></div>
      ${appRowHtml(app, 'allowMultiple', 'Permitir varias ventanas', 'Habilita Archivo › Nueva ventana para abrir más de una instancia a la vez.')}
      <div class="sys-divider"></div>
      <div class="sys-row sys-row--wrap">
        <div class="sys-row-copy">
          <div class="sys-row-title">Tamaño predeterminado</div>
          <p class="sys-row-desc">Se aplica la próxima vez que abras una ventana nueva. El mínimo de esta app es ${app.minWidth} × ${app.minHeight} px.</p>
        </div>
        <div class="sys-size-grid">
          <label class="sys-size-field">
            <span>Ancho</span>
            <span class="sys-number-wrap">
              <input type="number" inputmode="numeric" data-app-number="defaultWidth" min="${app.minWidth}" max="${APP_SIZE_MAX.width}" step="10" value="${app.defaultWidth}" aria-label="Ancho predeterminado en píxeles">
              <span class="sys-number-unit">px</span>
            </span>
          </label>
          <label class="sys-size-field">
            <span>Alto</span>
            <span class="sys-number-wrap">
              <input type="number" inputmode="numeric" data-app-number="defaultHeight" min="${app.minHeight}" max="${APP_SIZE_MAX.height}" step="10" value="${app.defaultHeight}" aria-label="Alto predeterminado en píxeles">
              <span class="sys-number-unit">px</span>
            </span>
          </label>
        </div>
      </div>
    </div>

    <div class="sys-card">
      <div class="sys-card-head">
        <h2>Notificaciones</h2>
        <p>Avisos del sistema asociados a esta aplicación.</p>
      </div>
      <div class="sys-action-row">
        <div class="sys-action-copy">
          <strong>Permitir notificaciones</strong>
          <span data-notification-desc>${app.notifications ? `${escapeHtml(app.name)} puede mostrar avisos en el escritorio.` : 'Los avisos de esta aplicación están silenciados.'}</span>
        </div>
        <div class="sys-inline-actions">
          <button type="button" class="btn btn--secondary btn--sm" data-action="test-notification" ${app.notifications ? '' : 'disabled'}>
            ${icon('bell', 14)}<span>Enviar prueba</span>
          </button>
          ${appSwitchHtml(app, 'notifications', 'Permitir notificaciones')}
        </div>
      </div>
    </div>

    <div class="sys-card sys-card--quiet">
      <div class="sys-action-row">
        <div class="sys-action-copy">
          <strong>Restaurar configuración</strong>
          <span>Devuelve «${escapeHtml(app.name)}» a sus valores de fábrica. No cierra sus ventanas.</span>
        </div>
        <button type="button" class="btn btn--secondary btn--sm btn--danger-text" data-action="reset-app">
          ${icon('rotateCcw', 14)}<span>Restaurar…</span>
        </button>
      </div>
    </div>`;
}

function aboutView() {
  const system = store.system || {};
  const db = system.database || {};
  const version = system.version || APP_VERSION;
  return `
    <section class="sys-section sys-section--about" data-section="acerca" aria-labelledby="sys-title-acerca">
      <header class="sys-page-header">
        <h1 class="sys-page-title" id="sys-title-acerca">Acerca de</h1>
        <p class="sys-page-subtitle">Detalles de Dinamic OS y del entorno de ejecución.</p>
      </header>

      <div class="sys-about-hero">
        <img class="sys-about-logo" src="/assets/icons/icon-512.png" alt="Dinamic OS" draggable="false">
        <h2>Dinamic OS</h2>
        <p class="sys-about-tagline">Un escritorio multi-aplicaciones hecho para crecer.</p>
        <div class="sys-about-badges">
          <span>Versión ${escapeHtml(version)}</span>
          <span>Prototipo</span>
          <span>PWA instalable</span>
        </div>
      </div>

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Entorno</h2>
          <p>Datos en tiempo real del cliente y del servidor.</p>
        </div>
        <dl class="sys-about-list">
          <div><dt>Interfaz</dt><dd>HTML, CSS y JavaScript vanilla</dd></div>
          <div><dt>Servidor</dt><dd data-about="server">Node.js ${escapeHtml(system.nodeVersion || '—')} · Express</dd></div>
          <div><dt>Base de datos</dt><dd data-about="database">SQL Server ${escapeHtml(db.version || '')} · ${escapeHtml(db.name || '—')}</dd></div>
          <div><dt>Conexión</dt><dd><span class="about-status" data-about="db-status"></span></dd></div>
          <div><dt>Aplicación web progresiva</dt><dd><span class="about-status" data-about="pwa-status"></span></dd></div>
          <div><dt>Escritorio nativo</dt><dd>Preparado para empaquetarse con Electron</dd></div>
          <div><dt>Cuenta</dt><dd data-about="session">${escapeHtml(store.user?.displayName || 'Invitado')}${
            store.user?.username ? ` (@${escapeHtml(store.user.username)})` : ''
          }</dd></div>
        </dl>
      </div>

      <div class="sys-card">
        <div class="sys-card-head">
          <h2>Aplicación</h2>
          <p>Instala Dinamic OS en este dispositivo o comprueba si hay una versión nueva.</p>
        </div>
        <div class="sys-about-actions">
          <button type="button" class="btn btn--primary" data-action="install-app" data-about="install">
            ${icon('download', 15)}<span>Instalar Dinamic OS</span>
          </button>
          <button type="button" class="btn btn--secondary" data-action="check-updates">
            ${icon('refresh', 15)}<span>Buscar actualizaciones</span>
          </button>
        </div>
        <p class="sys-about-note" data-about="pwa-note"></p>
      </div>

      <div class="sys-tech-row" aria-label="Tecnologías">
        <span class="sys-tech-badge">JS vanilla</span>
        <span class="sys-tech-badge">Node.js</span>
        <span class="sys-tech-badge">SQL Server</span>
        <span class="sys-tech-badge">PWA</span>
        <span class="sys-tech-badge">Electron-ready</span>
      </div>
      <p class="sys-about-footer">© 2026 Dinamic OS · Prototipo ${escapeHtml(version)}</p>
    </section>`;
}

/* ───────────────────────────── Montaje de la app ───────────────────────────── */

function systemMount(ctx) {
  const root = ctx.root;
  root.classList.add('sys-root');

  const requestedSection = ctx.launchParams?.get('section');
  let section = requestedSection && isSectionVisible(requestedSection) ? requestedSection : 'general';
  let selectedAppId = store.apps[0]?.id || null;
  let searchQuery = '';
  let destroyed = false;
  let previewTimer = null;
  let resetting = false;
  let usersSeq = 0;
  let companiesSeq = 0;
  const usersData = {
    users: [],
    permissions: [],
    companies: [],
    loaded: false,
    loading: false,
    error: null,
  };
  const companiesData = {
    companies: [],
    loaded: false,
    loading: false,
    error: null,
  };

  root.dataset.section = section;
  root.innerHTML = skeletonHtml();

  const refs = {
    avatar: root.querySelector('[data-sys-avatar]'),
    username: root.querySelector('[data-sys-username]'),
    profile: root.querySelector('.sys-profile'),
    searchWrap: root.querySelector('.sys-search'),
    searchInput: root.querySelector('.sys-search-input'),
    searchClear: root.querySelector('.sys-search-clear'),
    nav: root.querySelector('[data-sys-nav]'),
    dbPill: root.querySelector('[data-sys-dbpill]'),
    dbText: root.querySelector('[data-sys-dbtext]'),
    main: root.querySelector('[data-sys-main]'),
    mainInner: root.querySelector('[data-sys-main-inner]'),
  };

  /* ── Navegación lateral ── */

  function sectionNavHtml(item) {
    const active = section === item.id;
    let count = '';
    if (item.id === 'aplicaciones') {
      count = `<span class="sys-nav-count" aria-hidden="true">${store.apps.length}</span>`;
    } else if (item.id === 'usuarios' && usersData.loaded) {
      count = `<span class="sys-nav-count" aria-hidden="true">${usersData.users.length}</span>`;
    } else if (item.id === 'empresas' && companiesData.loaded) {
      count = `<span class="sys-nav-count" aria-hidden="true">${companiesData.companies.length}</span>`;
    }
    return `
      <button type="button" class="sys-nav-item ${active ? 'is-active' : ''}" data-nav-section="${item.id}" ${active ? 'aria-current="page"' : ''}>
        <span class="sys-nav-icon" aria-hidden="true">${icon(item.icon, 17)}</span>
        <span class="sys-nav-label">${escapeHtml(item.label)}</span>
        ${count}
      </button>`;
  }

  function searchNavHtml() {
    const query = normalize(searchQuery);
    const sections = visibleSections().filter((item) => {
      if (normalize(item.label).includes(query)) return true;
      if (normalize(item.subtitle).includes(query)) return true;
      if (item.keywords && normalize(item.keywords).includes(query)) return true;
      if (item.id === 'aplicaciones' && normalize('apps aplicaciones dock notificaciones').includes(query)) return true;
      return false;
    });
    const canAppsSection = visibleSections().some((item) => item.id === 'aplicaciones');
    const apps = canAppsSection
      ? store.apps.filter((app) => {
          if (normalize(app.name).includes(query)) return true;
          if (normalize(app.description).includes(query)) return true;
          return ['sistema', 'ajustes', 'configuracion', 'configuración'].some(
            (tag) => normalize(tag).includes(query) || query.includes(tag),
          );
        })
      : [];

    let html = '';
    if (sections.length > 0) {
      html += `<div class="sys-nav-group">
        <div class="sys-nav-group-label">Ajustes</div>
        ${sections.map(sectionNavHtml).join('')}
      </div>`;
    }
    if (apps.length > 0) {
      html += `<div class="sys-nav-group">
        <div class="sys-nav-group-label">Aplicaciones</div>
        ${apps
          .map(
            (app) => `
          <button type="button" class="sys-nav-item sys-nav-item--app" data-nav-app="${escapeHtml(app.id)}">
            <img class="sys-nav-app-icon" src="${escapeHtml(appIcon(app))}" alt="" draggable="false">
            <span class="sys-nav-label">${escapeHtml(app.name)}</span>
            <span class="sys-nav-tag">App</span>
          </button>`,
          )
          .join('')}
      </div>`;
    }
    if (!html) {
      html = `<div class="sys-nav-empty">Sin resultados para <strong>«${escapeHtml(searchQuery.trim())}»</strong>.</div>`;
    }
    refs.nav.innerHTML = html;
    bindNavImageFallbacks();
  }

  function standardNavHtml() {
    const groups = [];
    for (const item of visibleSections()) {
      const label = item.group || 'Sistema';
      let group = groups.find((entry) => entry.label === label);
      if (!group) {
        group = { label, items: [] };
        groups.push(group);
      }
      group.items.push(item);
    }
    refs.nav.innerHTML = groups
      .map(
        (group) => `
        <div class="sys-nav-group">
          <div class="sys-nav-group-label">${escapeHtml(group.label)}</div>
          ${group.items.map(sectionNavHtml).join('')}
        </div>`,
      )
      .join('');
  }

  function bindNavImageFallbacks() {
    refs.nav.querySelectorAll('img').forEach((img) => {
      img.addEventListener('error', () => {
        if (!img.src.endsWith(FALLBACK_ICON)) img.src = FALLBACK_ICON;
      });
    });
  }

  function renderNav() {
    const query = normalize(searchQuery);
    if (query) searchNavHtml();
    else standardNavHtml();
    if (refs.searchClear) refs.searchClear.hidden = searchQuery.length === 0;
  }

  function updateNavActive() {
    refs.nav.querySelectorAll('[data-nav-section]').forEach((button) => {
      const active = button.dataset.navSection === section && normalize(searchQuery) === '';
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  function updateProfileChrome() {
    const user = store.user;
    const name = user?.displayName || 'Invitado';
    if (refs.username) refs.username.textContent = name;
    if (refs.avatar) refs.avatar.textContent = initialOf(name);
    const sub = root.querySelector('.sys-profile-sub');
    if (sub) {
      sub.textContent = user
        ? user.companyName || (user.isPlatformAdmin ? 'Plataforma' : `@${user.username}`)
        : 'Sin sesión';
    }
    if (refs.profile) {
      refs.profile.title = user ? `${name} · @${user.username} · ${userRoleLabel(user)}` : 'Ir a General';
    }
  }

  function syncFooter() {
    if (!refs.dbPill || !refs.dbText) return;
    const connected = !store.offline && store.system?.database?.connected !== false;
    refs.dbPill.classList.toggle('is-offline', !connected);
    const db = store.system?.database;
    refs.dbPill.title = connected
      ? `Conectado a SQL Server · base de datos ${db?.name || 'DinamicOS'} en ${db?.server || 'local'}`
      : 'Sin conexión con SQL Server · usando la última configuración guardada';
    refs.dbText.textContent = connected ? 'SQL Server · Conectado' : 'Sin conexión · modo local';
  }

  function setSearchQuery(value) {
    searchQuery = value;
    renderNav();
  }

  function clearSearch({ focus = false } = {}) {
    searchQuery = '';
    if (refs.searchInput) refs.searchInput.value = '';
    renderNav();
    if (focus) refs.searchInput?.focus({ preventScroll: true });
  }

  function navigate(nextSection, { clearSearch: shouldClear = true, focusMain = false } = {}) {
    if (!SECTION_IDS.has(nextSection) || !isSectionVisible(nextSection)) return;
    section = nextSection;
    root.dataset.section = section;
    if (section === 'aplicaciones' && !store.getApp(selectedAppId)) {
      selectedAppId = store.apps[0]?.id || null;
    }
    const hadSearch = searchQuery.length > 0;
    if (shouldClear && hadSearch) {
      searchQuery = '';
      if (refs.searchInput) refs.searchInput.value = '';
      renderNav();
    } else {
      updateNavActive();
    }
    renderMain();
    ensureSectionData(section);
    refs.main.scrollTop = 0;
    if (focusMain || (shouldClear && hadSearch)) {
      refs.main.focus({ preventScroll: true });
    } else {
      const activeNav = refs.nav.querySelector('.sys-nav-item.is-active');
      activeNav?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  /* ── Renderizado y sincronización del panel principal ── */

  function currentViewHtml() {
    switch (section) {
      case 'general':
        return generalView();
      case 'apariencia':
        return appearanceView();
      case 'escritorio':
        return desktopView();
      case 'aplicaciones':
        return appsView();
      case 'empresas':
        return companiesView(companiesData);
      case 'usuarios':
        return usersView({
          ...usersData,
          permissions: usersData.permissions.length > 0 ? usersData.permissions : store.permissions,
          actor: store.user,
        });
      case 'acerca':
        return aboutView();
      default:
        return generalView();
    }
  }

  function renderMain() {
    if (destroyed) return;
    refs.mainInner.innerHTML = currentViewHtml();
    wireImageFallbacks(refs.mainInner);
    if (section === 'aplicaciones') {
      renderAppDetail();
      syncAppList();
    } else if (section === 'general') {
      syncGeneral();
    } else if (section === 'apariencia') {
      syncAppearance();
    } else if (section === 'escritorio') {
      syncDesktop();
    } else if (section === 'acerca') {
      syncAbout();
    }
  }

  async function loadUsers() {
    if (!store.hasPermission('sistema.users')) return;
    const seq = ++usersSeq;
    usersData.loading = true;
    usersData.error = null;
    if (section === 'usuarios') renderMain();
    try {
      const data = await api.listUsers();
      if (destroyed || seq !== usersSeq) return;
      usersData.users = Array.isArray(data.users) ? data.users : [];
      usersData.permissions = Array.isArray(data.permissions) ? data.permissions : [];
      usersData.companies = Array.isArray(data.companies) ? data.companies : [];
      usersData.loaded = true;
      usersData.loading = false;
      usersData.error = null;
      if (usersData.permissions.length > 0) store.permissions = usersData.permissions;
    } catch (error) {
      if (destroyed || seq !== usersSeq) return;
      usersData.loading = false;
      usersData.error = error?.message || 'No se pudieron cargar los usuarios.';
    }
    if (section === 'usuarios') renderMain();
    renderNav();
  }

  async function loadCompanies() {
    if (!store.user?.isPlatformAdmin) return;
    const seq = ++companiesSeq;
    companiesData.loading = true;
    companiesData.error = null;
    if (section === 'empresas') renderMain();
    try {
      const data = await api.listCompanies();
      if (destroyed || seq !== companiesSeq) return;
      companiesData.companies = Array.isArray(data.companies) ? data.companies : [];
      companiesData.loaded = true;
      companiesData.loading = false;
      companiesData.error = null;
    } catch (error) {
      if (destroyed || seq !== companiesSeq) return;
      companiesData.loading = false;
      companiesData.error = error?.message || 'No se pudieron cargar las empresas.';
    }
    if (section === 'empresas') renderMain();
    renderNav();
  }

  function ensureSectionData(targetSection) {
    if (targetSection === 'usuarios' && store.hasPermission('sistema.users')) {
      loadUsers();
    } else if (targetSection === 'empresas' && store.user?.isPlatformAdmin) {
      loadCompanies();
    }
  }

  function wireImageFallbacks(scope) {
    scope.querySelectorAll('img').forEach((img) => {
      img.addEventListener('error', () => {
        if (!img.src.endsWith(FALLBACK_ICON)) img.src = FALLBACK_ICON;
      });
    });
  }

  function setPressedGroup(selector, attr, value) {
    refs.mainInner.querySelectorAll(selector).forEach((button) => {
      const active = button.getAttribute(attr) === value;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', String(active));
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function syncGeneral() {
    const prefs = store.prefs;
    const user = store.user || {};
    const name = user.displayName || 'Invitado';
    const heroName = refs.mainInner.querySelector('[data-sys-hero-name]');
    if (heroName) heroName.textContent = name;
    const heroAvatar = refs.mainInner.querySelector('[data-sys-hero-avatar]');
    if (heroAvatar) heroAvatar.textContent = initialOf(name);
    refs.mainInner.querySelectorAll('[data-pref]').forEach((button) => {
      button.setAttribute('aria-checked', String(Boolean(prefs[button.dataset.pref])));
    });
  }

  function syncAppearance() {
    const prefs = store.prefs;
    refs.mainInner.querySelectorAll('[data-appearance]').forEach((button) => {
      const active = button.dataset.appearance === prefs.appearance;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', String(active));
    });
    refs.mainInner.querySelectorAll('[data-accent-option]').forEach((button) => {
      const active = button.dataset.accentOption === prefs.accent;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', String(active));
    });
    refs.mainInner.querySelectorAll('[data-wallpaper-option]').forEach((button) => {
      const active = button.dataset.wallpaperOption === prefs.wallpaper;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-checked', String(active));
    });
    refs.mainInner.querySelectorAll('[data-pref]').forEach((button) => {
      button.setAttribute('aria-checked', String(Boolean(prefs[button.dataset.pref])));
    });
  }

  function updateClockPreview() {
    const dateEl = refs.mainInner.querySelector('[data-clock-date]');
    const timeEl = refs.mainInner.querySelector('[data-clock-time]');
    if (!dateEl || !timeEl || !store.prefs) return;
    const parts = formatClockParts(new Date(), store.prefs);
    dateEl.textContent = parts.date;
    timeEl.textContent = parts.time;
  }

  function syncDesktop() {
    const prefs = store.prefs;
    refs.mainInner.querySelectorAll('[data-dock-position-option]').forEach((button) => {
      const active = button.dataset.dockPositionOption === prefs.dockPosition;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    refs.mainInner.querySelectorAll('[data-dock-size-option]').forEach((button) => {
      const active = button.dataset.dockSizeOption === prefs.dockSize;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    refs.mainInner.querySelectorAll('[data-pref]').forEach((button) => {
      button.setAttribute('aria-checked', String(Boolean(prefs[button.dataset.pref])));
    });
    updateClockPreview();
  }

  function syncAbout() {
    const system = store.system || {};
    const db = system.database || {};
    const setText = (name, text) => {
      const el = refs.mainInner.querySelector(`[data-about="${name}"]`);
      if (el) el.textContent = text;
    };

    setText('server', `Node.js ${system.nodeVersion || '—'} · Express`);
    setText('database', `SQL Server ${db.version || ''} · ${db.name || '—'}`.trim());
    setText('session', `${store.user?.displayName || 'Invitado'}${store.user?.username ? ` (@${store.user.username})` : ''}`);

    const dbStatus = refs.mainInner.querySelector('[data-about="db-status"]');
    if (dbStatus) {
      const summary = dbSummary();
      dbStatus.className = `about-status is-${summary.tone}`;
      dbStatus.innerHTML = `<span class="db-dot" aria-hidden="true"></span><span>${escapeHtml(summary.text)}</span>`;
    }

    const pwaStatus = refs.mainInner.querySelector('[data-about="pwa-status"]');
    if (pwaStatus) {
      const summary = pwaSummary();
      pwaStatus.className = `about-status is-${summary.tone}`;
      pwaStatus.innerHTML = `<span class="about-dot" aria-hidden="true"></span><span>${escapeHtml(summary.text)}</span>`;
    }

    const installButton = refs.mainInner.querySelector('[data-about="install"]');
    if (installButton) {
      const standalone = pwa.isStandalone();
      installButton.disabled = standalone;
      installButton.classList.toggle('btn--primary', !standalone);
      installButton.classList.toggle('btn--secondary', standalone);
      installButton.innerHTML = standalone
        ? `${icon('checkCircle', 15)}<span>Aplicación instalada</span>`
        : `${icon('download', 15)}<span>Instalar Dinamic OS</span>`;
    }

    const note = refs.mainInner.querySelector('[data-about="pwa-note"]');
    if (note) {
      const state = pwa.getState();
      if (pwa.isStandalone()) {
        note.textContent = 'Dinamic OS se está ejecutando como aplicación instalada en este dispositivo.';
      } else if (state.canInstall) {
        note.textContent = 'Tu navegador permite instalarla ahora mismo con el botón «Instalar Dinamic OS».';
      } else if (state.supported) {
        note.textContent = 'La interfaz funciona sin conexión gracias al Service Worker. Para instalarla, usa el menú del navegador.';
      } else {
        note.textContent = 'Este navegador no admite la instalación como aplicación web progresiva.';
      }
    }
  }

  function syncAppList() {
    if (section !== 'aplicaciones') return;
    const count = refs.mainInner.querySelector('[data-apps-count]');
    if (count) count.textContent = String(store.apps.length);
    refs.mainInner.querySelectorAll('[data-select-app]').forEach((button) => {
      const app = store.getApp(button.dataset.selectApp);
      const active = app && app.id === selectedAppId;
      button.classList.toggle('is-active', Boolean(active));
      button.setAttribute('aria-pressed', String(Boolean(active)));
      if (!app) return;
      button.classList.toggle('is-disabled', !app.enabled);
      const meta = button.querySelector('[data-app-row-meta="enabled"]');
      if (meta) meta.textContent = `v${app.version} · ${app.enabled ? 'Activa' : 'Desactivada'}`;
    });
  }

  function renderAppDetail() {
    const detail = refs.mainInner.querySelector('[data-app-detail]');
    if (!detail) return;
    const app = store.getApp(selectedAppId);
    detail.innerHTML = appDetailHtml(app);
    wireImageFallbacks(detail);
  }

  function syncAppDetail() {
    const detail = refs.mainInner.querySelector('[data-app-detail]');
    if (!detail) return;
    const app = store.getApp(selectedAppId);
    if (!app) return;

    const chip = detail.querySelector('[data-app-chip]');
    if (chip) {
      chip.classList.toggle('sys-chip--ok', app.enabled);
      chip.classList.toggle('sys-chip--muted', !app.enabled);
      const chipText = chip.querySelector('[data-app-chip-text]');
      if (chipText) chipText.textContent = app.enabled ? 'Activa' : 'Desactivada';
    }

    const lockedKeys = PROTECTED_KEYS[app.id] || [];
    detail.querySelectorAll('[data-app-setting]').forEach((button) => {
      const key = button.dataset.appSetting;
      button.setAttribute('aria-checked', String(Boolean(app[key])));
      const locked = lockedKeys.includes(key);
      button.disabled = locked;
      button.classList.toggle('is-locked', locked);
    });

    detail.querySelectorAll('[data-app-number]').forEach((input) => {
      const key = input.dataset.appNumber;
      const limits =
        key === 'defaultWidth'
          ? { min: app.minWidth, max: APP_SIZE_MAX.width }
          : { min: app.minHeight, max: APP_SIZE_MAX.height };
      input.min = String(limits.min);
      input.max = String(limits.max);
      if (document.activeElement !== input) input.value = String(app[key]);
    });

    const testButton = detail.querySelector('[data-action="test-notification"]');
    if (testButton) testButton.disabled = !app.notifications;

    const notificationDesc = detail.querySelector('[data-notification-desc]');
    if (notificationDesc) {
      notificationDesc.textContent = app.notifications
        ? `${app.name} puede mostrar avisos en el escritorio.`
        : 'Los avisos de esta aplicación están silenciados.';
    }
  }

  /* ── Acciones ── */

  function applyPreference(patch) {
    return store.updatePreferences(patch).catch(() => {});
  }

  function togglePreference(key) {
    if (!store.prefs || !(key in store.prefs)) return;
    applyPreference({ [key]: !store.prefs[key] });
  }

  function selectApp(appId) {
    if (!store.getApp(appId)) return;
    selectedAppId = appId;
    renderAppDetail();
    syncAppList();
    refs.mainInner.querySelector('[data-app-detail]')?.scrollTo?.({ top: 0 });
    refs.main.scrollTop = 0;
  }

  async function handleResetApp() {
    const app = store.getApp(selectedAppId);
    if (!app || resetting) return;
    const confirmed = await confirmDialog({
      title: `¿Restaurar ${app.name}?`,
      message: 'Se restaurarán los ajustes de funcionamiento de esta aplicación.',
      detail:
        'Volverán los valores de fábrica de inicio, visibilidad, ventanas y notificaciones. Esta acción no se puede deshacer.',
      confirmText: 'Restaurar',
      cancelText: 'Cancelar',
      danger: true,
      iconName: 'rotateCcw',
    });
    if (!confirmed) return;

    resetting = true;
    const button = refs.mainInner.querySelector('[data-action="reset-app"]');
    if (button) button.disabled = true;
    try {
      await store.resetApp(app.id);
      showToast(`«${app.name}» volvió a su configuración de fábrica.`, {
        title: 'Configuración restaurada',
        kind: 'success',
      });
    } catch {
      /* store ya muestra el aviso de error */
    } finally {
      resetting = false;
      if (button?.isConnected) button.disabled = false;
      syncAppDetail();
    }
  }

  async function handleInstallApp() {
    const state = pwa.getState();
    if (state.standalone) {
      showToast('Dinamic OS ya se está ejecutando como aplicación instalada.', {
        title: 'Aplicación instalada',
        kind: 'info',
        icon: 'checkCircle',
      });
      return;
    }
    if (state.canInstall) {
      await pwa.promptInstall();
      return;
    }
    await showInstallHelpDialog({ installed: false });
  }

  async function handleCheckUpdates(button) {
    if (button.dataset.busy === 'true') return;
    button.dataset.busy = 'true';
    button.disabled = true;
    button.classList.add('is-busy');
    button.innerHTML = `${icon('refresh', 15)}<span>Buscando…</span>`;

    const result = await pwa.checkForUpdates();

    if (result.status === 'current') {
      showToast('Estás usando la última versión disponible de Dinamic OS.', {
        title: 'Todo actualizado',
        kind: 'success',
        icon: 'checkCircle',
      });
    } else if (result.status === 'downloading') {
      showToast('Se está descargando una actualización. Aparecerá un aviso cuando esté lista para instalar.', {
        title: 'Buscando actualizaciones',
        kind: 'info',
        icon: 'refresh',
      });
    } else if (result.status === 'unsupported') {
      showToast('Este navegador no permite comprobar actualizaciones de la aplicación.', {
        title: 'No disponible',
        kind: 'warning',
      });
    } else if (result.status === 'error') {
      showToast('No se pudo comprobar si hay una versión nueva. Revisa tu conexión e inténtalo de nuevo.', {
        title: 'Sin conexión',
        kind: 'error',
      });
    }
    // Si hay una actualización esperando, pwa.checkForUpdates ya muestra el aviso con «Actualizar».

    button.dataset.busy = 'false';
    button.disabled = false;
    button.classList.remove('is-busy');
    button.innerHTML = `${icon('refresh', 15)}<span>Buscar actualizaciones</span>`;
  }

  async function handleAction(action, button) {
    switch (action) {
      case 'restart-desktop':
        ctx.restartDesktop();
        break;
      case 'logout':
        emit('auth:logout-request');
        break;
      case 'change-password':
        await changePasswordDialog();
        break;
      case 'new-company': {
        const result = await openCompanyDialog();
        if (!result?.company) break;
        showToast(
          `«${result.company.name}» quedó registrada con su administrador @${result.admin?.username || ''} y todos los accesos.`,
          { title: 'Empresa registrada', kind: 'success', icon: 'building' },
        );
        companiesData.loaded = false;
        usersData.loaded = false;
        await loadCompanies();
        break;
      }
      case 'reload-companies':
        await loadCompanies();
        break;
      case 'go-empresas':
        navigate('empresas', { clearSearch: true, focusMain: false });
        break;
      case 'new-user': {
        const result = await openUserDialog({
          permissions: usersData.permissions.length > 0 ? usersData.permissions : store.permissions,
          companies: usersData.companies,
          actor: store.user,
        });
        if (!result?.id) break;
        showToast(`Se creó la cuenta @${result.username} (${result.displayName}).`, {
          title: 'Usuario creado',
          kind: 'success',
          icon: 'userPlus',
        });
        usersData.loaded = false;
        await loadUsers();
        break;
      }
      case 'edit-user': {
        const userId = Number(button?.dataset.userId);
        const target = usersData.users.find((user) => user.id === userId);
        if (!target) break;
        const result = await openUserDialog({
          user: target,
          permissions: usersData.permissions.length > 0 ? usersData.permissions : store.permissions,
          companies: usersData.companies,
          actor: store.user,
        });
        if (!result?.id) break;
        showToast(`Se actualizó la cuenta @${result.username}.`, {
          title: 'Usuario actualizado',
          kind: 'success',
          icon: 'checkCircle',
        });
        await loadUsers();
        break;
      }
      case 'delete-user': {
        const userId = Number(button?.dataset.userId);
        const target = usersData.users.find((user) => user.id === userId);
        if (!target) break;
        const confirmed = await confirmDeleteUser(target);
        if (!confirmed) break;
        try {
          await api.deleteUser(target.id);
          showToast(`Se eliminó la cuenta @${target.username}.`, {
            title: 'Usuario eliminado',
            kind: 'success',
            icon: 'trash',
          });
          await loadUsers();
        } catch (error) {
          showToast(error?.message || 'No se pudo eliminar el usuario.', {
            title: 'No se eliminó el usuario',
            kind: 'error',
            icon: 'alertTriangle',
          });
        }
        break;
      }
      case 'reload-users':
        await loadUsers();
        break;
      case 'test-notification': {
        const app = store.getApp(selectedAppId);
        if (!app) break;
        const sent = ctx.notify({
          title: 'Notificaciones activas',
          body: `Así se verá un aviso de ${app.name} en tu escritorio.`,
          kind: 'success',
        });
        if (!sent) {
          showToast('Activa las notificaciones de la aplicación para poder enviar una prueba.', {
            title: 'Notificaciones desactivadas',
            kind: 'warning',
          });
        }
        break;
      }
      case 'reset-app':
        handleResetApp();
        break;
      case 'install-app':
        handleInstallApp();
        break;
      case 'check-updates':
        handleCheckUpdates(button);
        break;
      default:
        break;
    }
  }

  /* ── Eventos del panel principal (delegación) ── */

  function onMainClick(event) {
    const target = event.target;

    const appearance = target.closest('[data-appearance]');
    if (appearance) {
      const value = appearance.dataset.appearance;
      if (store.prefs.appearance !== value) applyPreference({ appearance: value });
      return;
    }

    const accent = target.closest('[data-accent-option]');
    if (accent) {
      const value = accent.dataset.accentOption;
      if (store.prefs.accent !== value) applyPreference({ accent: value });
      return;
    }

    const wallpaper = target.closest('[data-wallpaper-option]');
    if (wallpaper) {
      const value = wallpaper.dataset.wallpaperOption;
      if (store.prefs.wallpaper !== value) applyPreference({ wallpaper: value });
      return;
    }

    const dockPosition = target.closest('[data-dock-position-option]');
    if (dockPosition) {
      const value = dockPosition.dataset.dockPositionOption;
      if (store.prefs.dockPosition !== value) applyPreference({ dockPosition: value });
      return;
    }

    const dockSize = target.closest('[data-dock-size-option]');
    if (dockSize) {
      const value = dockSize.dataset.dockSizeOption;
      if (store.prefs.dockSize !== value) applyPreference({ dockSize: value });
      return;
    }

    const prefButton = target.closest('[data-pref]');
    if (prefButton) {
      togglePreference(prefButton.dataset.pref);
      return;
    }

    const actionButton = target.closest('[data-action]');
    if (actionButton) {
      if (actionButton.dataset.action === 'go-general') return;
      handleAction(actionButton.dataset.action, actionButton);
      return;
    }

    const appSetting = target.closest('[data-app-setting]');
    if (appSetting) {
      if (appSetting.disabled) return;
      const app = store.getApp(selectedAppId);
      if (!app) return;
      const key = appSetting.dataset.appSetting;
      store.updateApp(app.id, { [key]: !app[key] }).catch(() => {});
      return;
    }

    const appRow = target.closest('[data-select-app]');
    if (appRow) {
      selectApp(appRow.dataset.selectApp);
    }
  }

  function onMainChange(event) {
    const target = event.target;

    if (target.matches('[data-app-number]')) {
      const app = store.getApp(selectedAppId);
      if (!app) return;
      const key = target.dataset.appNumber;
      const limits =
        key === 'defaultWidth'
          ? { min: app.minWidth, max: APP_SIZE_MAX.width, label: 'ancho' }
          : { min: app.minHeight, max: APP_SIZE_MAX.height, label: 'alto' };
      const parsed = Number.parseInt(target.value, 10);
      const next = Number.isFinite(parsed) ? parsed : app[key];
      const clamped = clamp(next, limits.min, limits.max);
      target.value = String(clamped);

      if (clamped !== next) {
        showToast(
          `El ${limits.label} debe estar entre ${limits.min} y ${limits.max} px. Se ajustó a ${clamped} px.`,
          { title: 'Tamaño ajustado', kind: 'info', duration: 3600 },
        );
      }
      if (clamped !== app[key]) {
        store.updateApp(app.id, { [key]: clamped }).catch(() => {});
      } else {
        syncAppDetail();
      }
    }
  }

  function onMainKeyDown(event) {
    const target = event.target;
    if (event.key === 'Enter' && target.matches('[data-app-number]')) {
      event.preventDefault();
      target.blur();
    } else if (event.key === 'Escape' && target.matches('[data-app-number]')) {
      const app = store.getApp(selectedAppId);
      if (app) target.value = String(app[target.dataset.appNumber]);
      target.blur();
    }
  }

  /* ── Barra lateral: perfil, búsqueda y resultados ── */

  function onSearchInput() {
    searchQuery = refs.searchInput.value;
    renderNav();
    if (refs.searchClear) refs.searchClear.hidden = searchQuery.length === 0;
  }

  function onSearchKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (searchQuery) clearSearch({ focus: true });
      else refs.searchInput.blur();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const first = refs.nav.querySelector('.sys-nav-item');
      if (first) first.click();
    } else if (event.key === 'ArrowDown') {
      const first = refs.nav.querySelector('.sys-nav-item');
      if (first) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  function onNavClick(event) {
    const sectionButton = event.target.closest('[data-nav-section]');
    if (sectionButton) {
      const hadSearch = searchQuery.length > 0;
      navigate(sectionButton.dataset.navSection, { clearSearch: hadSearch, focusMain: hadSearch });
      return;
    }
    const appButton = event.target.closest('[data-nav-app]');
    if (appButton) {
      selectedAppId = appButton.dataset.navApp;
      section = 'aplicaciones';
      root.dataset.section = section;
      searchQuery = '';
      if (refs.searchInput) refs.searchInput.value = '';
      renderNav();
      renderMain();
      refs.main.scrollTop = 0;
      refs.main.focus({ preventScroll: true });
    }
  }

  function onNavKeyDown(event) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...refs.nav.querySelectorAll('.sys-nav-item')];
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement);
    if (current === -1) return;
    event.preventDefault();
    let nextIndex = current;
    if (event.key === 'ArrowDown') nextIndex = (current + 1) % items.length;
    else if (event.key === 'ArrowUp') nextIndex = (current - 1 + items.length) % items.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    items[nextIndex].focus();
  }

  /* ── Suscripciones y ciclo de vida ── */

  refs.searchInput.addEventListener('input', onSearchInput);
  refs.searchInput.addEventListener('keydown', onSearchKeyDown);
  refs.searchClear.addEventListener('click', () => clearSearch({ focus: true }));
  refs.nav.addEventListener('click', onNavClick);
  refs.nav.addEventListener('keydown', onNavKeyDown);
  refs.profile.addEventListener('click', () => navigate('general', { clearSearch: true, focusMain: true }));
  refs.mainInner.addEventListener('click', onMainClick);
  refs.mainInner.addEventListener('change', onMainChange);
  refs.mainInner.addEventListener('keydown', onMainKeyDown);

  const unsubscribeCommand = ctx.onCommand((command) => {
    if (command?.type === 'navigate' && SECTION_IDS.has(command.section)) {
      navigate(command.section, { clearSearch: true, focusMain: true });
    }
  });

  const unsubscribers = [
    on('prefs:changed', () => {
      updateProfileChrome();
      syncFooter();
      updateClockPreview();
      if (section === 'general') syncGeneral();
      else if (section === 'apariencia') syncAppearance();
      else if (section === 'escritorio') syncDesktop();
      else if (section === 'acerca') syncAbout();
    }),
    on('apps:changed', (detail) => {
      renderNav();
      if (section !== 'aplicaciones') return;
      if (!store.getApp(selectedAppId)) {
        selectedAppId = store.apps[0]?.id || null;
        renderMain();
        return;
      }
      if (detail?.source === 'refresh') {
        renderMain();
        return;
      }
      syncAppList();
      syncAppDetail();
      if (refs.searchInput && !refs.searchInput.value && searchQuery) {
        // La búsqueda quedó obsoleta tras un refresco.
      }
    }),
    on('auth:changed', () => {
      updateProfileChrome();
      // Si la cuenta perdió el acceso a la sección actual (o cambió de empresa/rol),
      // se vuelve a General y se refrescan los datos visibles.
      if (!isSectionVisible(section)) {
        navigate('general', { clearSearch: true });
      } else if (section === 'empresas') {
        loadCompanies();
      } else if (section === 'usuarios') {
        loadUsers();
      } else if (section === 'general') {
        renderMain();
      }
      renderNav();
    }),
    on('system:changed', () => {
      syncFooter();
      if (section === 'acerca') syncAbout();
    }),
    on('pwa:state', () => {
      if (section === 'acerca') syncAbout();
    }),
  ];

  // Reloj de la vista previa (Escritorio y Dock).
  previewTimer = setInterval(() => {
    if (!destroyed && section === 'escritorio') updateClockPreview();
  }, 1000);

  // Primer render.
  updateProfileChrome();
  syncFooter();
  renderNav();
  renderMain();
  ensureSectionData(section);

  return {
    destroy() {
      destroyed = true;
      clearInterval(previewTimer);
      unsubscribeCommand?.();
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    },
  };
}

export const systemApp = {
  id: 'sistema',
  iconUrl: '/assets/icons/app-sistema.svg',
  mount: systemMount,
};
