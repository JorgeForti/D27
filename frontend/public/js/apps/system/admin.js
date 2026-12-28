/**
 * SISTEMA › Empresas y Usuarios y accesos.
 *
 * Vistas y diálogos de la administración multiempresa:
 * - Registro de empresas (con su cuenta administradora inicial).
 * - Listado y gestión de usuarios.
 * - Catálogo de accesos leído de SQL Server (dbo.permissions).
 */
import { store } from '../../core/store.js';
import { api } from '../../core/api.js';
import { emit } from '../../core/events.js';
import { confirmDialog, formDialog } from '../../core/dialogs.js';
import { icon } from '../../core/icons.js';
import { escapeHtml } from '../../core/utils.js';

function value(fd, name) {
  return String(fd.get(name) ?? '').trim();
}

function initialState(name) {
  return String(name || '').trim().charAt(0).toUpperCase() || 'I';
}

function formatDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const day = date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
}

function passwordFieldHtml({
  name,
  label,
  placeholder = '',
  autocomplete = 'new-password',
  required = false,
  hint = '',
  full = false,
}) {
  return `
    <label class="form-field${full ? ' form-field--full' : ''}">
      <span>${escapeHtml(label)}${required ? ' <span class="form-req" aria-hidden="true">*</span>' : ''}</span>
      <span class="form-input-wrap">
        <input name="${escapeHtml(name)}" type="password" maxlength="128" autocomplete="${escapeHtml(autocomplete)}" placeholder="${escapeHtml(
          placeholder,
        )}"${required ? ' required' : ''}>
        <button type="button" class="form-reveal" data-password-reveal aria-label="Mostrar clave" aria-pressed="false" title="Mostrar clave">
          ${icon('eye', 16)}
        </button>
      </span>
      ${hint ? `<small class="form-hint">${hint}</small>` : ''}
    </label>`;
}

/** Activa el botón del ojo de todos los campos de clave de un formulario. */
function initPasswordReveals(form) {
  form.querySelectorAll('[data-password-reveal]').forEach((button) => {
    if (button.dataset.revealBound === 'true') return;
    button.dataset.revealBound = 'true';
    const input = button.closest('.form-input-wrap')?.querySelector('input');
    if (!input) return;
    const setShown = (shown) => {
      input.type = shown ? 'text' : 'password';
      button.innerHTML = icon(shown ? 'eyeOff' : 'eye', 16);
      button.setAttribute('aria-pressed', String(shown));
      button.setAttribute('aria-label', shown ? 'Ocultar clave' : 'Mostrar clave');
      button.title = shown ? 'Ocultar clave' : 'Mostrar clave';
    };
    setShown(false);
    button.addEventListener('click', () => {
      setShown(input.type === 'password');
      input.focus({ preventScroll: true });
    });
  });
}

export function permissionLabel(permissionId, permissions = []) {
  return permissions.find((permission) => permission.id === permissionId)?.label || permissionId;
}

/* ───────────────────────────── Empresas ───────────────────────────── */

function companyCardHtml(company) {
  const location = [company.address, company.city, company.region, company.country].filter(Boolean).join(', ');
  const contact = [
    company.email ? `${icon('mail', 13)}<span>${escapeHtml(company.email)}</span>` : '',
    company.phone ? `${icon('phone', 13)}<span>${escapeHtml(company.phone)}</span>` : '',
  ]
    .filter(Boolean)
    .join('');
  const website = company.website || '';
  const safeWebsite = /^https?:\/\//i.test(website) ? website : '';
  const websiteHtml = safeWebsite
    ? `<a class="sys-company-link" href="${escapeHtml(safeWebsite)}" target="_blank" rel="noopener noreferrer">${escapeHtml(website)}</a>`
    : '<span class="sys-muted">Sin dirección web</span>';
  return `
    <article class="sys-company-card" data-company-id="${company.id}">
      <div class="sys-company-head">
        <span class="sys-company-avatar" aria-hidden="true">${escapeHtml(initialState(company.name))}</span>
        <div class="sys-company-copy">
          <div class="sys-company-title-row">
            <h2>${escapeHtml(company.name)}</h2>
            <span class="sys-chip sys-chip--ghost">${icon('hash', 11)}<span>${escapeHtml(company.reference)}</span></span>
          </div>
          <p class="sys-company-fiscal">${icon('idCard', 13)}<span>Identificación fiscal: <strong>${escapeHtml(company.taxId)}</strong></span></p>
        </div>
        <div class="sys-company-stats" aria-label="Resumen de la empresa">
          <span class="sys-stat-pill"><strong>${company.userCount ?? 0}</strong><span>usuarios</span></span>
          <span class="sys-stat-pill"><strong>${company.adminCount ?? 0}</strong><span>admin.</span></span>
        </div>
      </div>
      <dl class="sys-company-grid">
        <div>
          <dt>${icon('mapPin', 13)}<span>Ubicación</span></dt>
          <dd>${location ? escapeHtml(location) : '<span class="sys-muted">Sin dirección registrada</span>'}</dd>
        </div>
        <div>
          <dt>${icon('phone', 13)}<span>Comunicación</span></dt>
          <dd>${contact ? `<span class="sys-company-contact">${contact}</span>` : '<span class="sys-muted">Sin datos de contacto</span>'}</dd>
        </div>
        <div>
          <dt>${icon('globe', 13)}<span>Dirección web</span></dt>
          <dd>${websiteHtml}</dd>
        </div>
        <div class="sys-company-grid-full">
          <dt>${icon('info', 13)}<span>Información general</span></dt>
          <dd>${company.generalInfo ? escapeHtml(company.generalInfo) : '<span class="sys-muted">Sin información adicional</span>'}</dd>
        </div>
      </dl>
      <footer class="sys-company-foot">
        <span>${icon('clock', 12)}<span>Registrada el ${escapeHtml(formatDate(company.createdAt))}</span></span>
        <span class="sys-chip ${company.active ? 'sys-chip--ok' : 'sys-chip--muted'}">
          <span class="sys-chip-dot" aria-hidden="true"></span><span>${company.active ? 'Activa' : 'Inactiva'}</span>
        </span>
      </footer>
    </article>`;
}

/** Vista de la sección Empresas. */
export function companiesView({ companies = [], loading = false, error = null } = {}) {
  let body;
  if (loading && companies.length === 0) {
    body = `
      <div class="sys-state-card" role="status">
        <span class="sys-state-icon">${icon('building', 26)}</span>
        <strong>Cargando empresas…</strong>
        <span>Consultando los registros guardados en SQL Server.</span>
      </div>`;
  } else if (error && companies.length === 0) {
    body = `
      <div class="sys-state-card sys-state-card--error" role="alert">
        <span class="sys-state-icon">${icon('alertTriangle', 26)}</span>
        <strong>No se pudieron cargar las empresas</strong>
        <span>${escapeHtml(error)}</span>
        <button type="button" class="btn btn--secondary btn--sm" data-action="reload-companies">
          ${icon('refresh', 14)}<span>Reintentar</span>
        </button>
      </div>`;
  } else if (companies.length === 0) {
    body = `
      <div class="sys-state-card">
        <span class="sys-state-icon">${icon('building', 28)}</span>
        <strong>Aún no hay empresas registradas</strong>
        <span>Registra la primera empresa para generar su cuenta administradora con todos los accesos.</span>
        <button type="button" class="btn btn--primary" data-action="new-company">
          ${icon('plus', 15)}<span>Registrar primera empresa</span>
        </button>
      </div>`;
  } else {
    body = `<div class="sys-company-list">${companies.map(companyCardHtml).join('')}</div>`;
  }

  return `
    <section class="sys-section sys-section--empresas" data-section="empresas" aria-labelledby="sys-title-empresas">
      <header class="sys-page-header sys-page-header--row">
        <div>
          <h1 class="sys-page-title" id="sys-title-empresas">Empresas</h1>
          <p class="sys-page-subtitle">Registra empresas de la plataforma. Cada una recibe su cuenta administradora con todos los accesos.</p>
        </div>
        <button type="button" class="btn btn--primary" data-action="new-company">
          ${icon('plus', 15)}<span>Registrar empresa</span>
        </button>
      </header>
      ${body}
    </section>`;
}

/** Diálogo de registro de empresa + cuenta administradora inicial. */
export function openCompanyDialog() {
  const bodyHtml = `
    <div class="form-section">
      <div class="form-section-head">Datos de la empresa</div>
      <div class="form-grid">
        <label class="form-field form-field--full">
          <span>Nombre <span class="form-req" aria-hidden="true">*</span></span>
          <input name="name" type="text" maxlength="160" autocomplete="organization" placeholder="Razón social o nombre comercial" required>
        </label>
        <label class="form-field">
          <span>Referencia <span class="form-req" aria-hidden="true">*</span></span>
          <input name="reference" type="text" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="EJ-001" required>
          <small class="form-hint">Código único de 2 a 40 caracteres: letras, números, punto, guion o guion bajo.</small>
        </label>
        <label class="form-field">
          <span>Identificación fiscal <span class="form-req" aria-hidden="true">*</span></span>
          <input name="taxId" type="text" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="NIF, CIF, VAT o equivalente" required>
        </label>
        <label class="form-field form-field--full">
          <span>Dirección</span>
          <input name="address" type="text" maxlength="240" autocomplete="street-address" placeholder="Calle, número, piso…">
        </label>
        <label class="form-field">
          <span>País</span>
          <input name="country" type="text" maxlength="80" autocomplete="country-name" placeholder="País">
        </label>
        <label class="form-field">
          <span>Región (estado)</span>
          <input name="region" type="text" maxlength="80" autocomplete="address-level1" placeholder="Estado, provincia o región">
        </label>
        <label class="form-field">
          <span>Poblado (ciudad)</span>
          <input name="city" type="text" maxlength="80" autocomplete="address-level2" placeholder="Ciudad o poblado">
        </label>
        <label class="form-field">
          <span>Dirección web</span>
          <input name="website" type="url" maxlength="240" autocomplete="url" placeholder="https://www.empresa.com">
        </label>
        <label class="form-field">
          <span>Teléfono</span>
          <input name="phone" type="tel" maxlength="40" autocomplete="tel" placeholder="+34 600 000 000">
        </label>
        <label class="form-field">
          <span>Correo electrónico</span>
          <input name="email" type="email" maxlength="120" autocomplete="email" placeholder="contacto@empresa.com">
        </label>
        <label class="form-field form-field--full">
          <span>Información general</span>
          <textarea name="generalInfo" rows="3" maxlength="1000" placeholder="Notas, actividad, observaciones…"></textarea>
        </label>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-head">Cuenta administradora de la empresa</div>
      <p class="form-hint form-hint--block">Se creará automáticamente con todos los accesos permitidos del catálogo. Podrá entrar con estas credenciales y gestionar los usuarios de su empresa.</p>
      <div class="form-grid">
        <label class="form-field">
          <span>Usuario administrador <span class="form-req" aria-hidden="true">*</span></span>
          <input name="adminUsername" type="text" maxlength="24" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="admin.empresa" required>
          <small class="form-hint">Entre 3 y 24 caracteres: minúsculas, números, punto, guion o guion bajo.</small>
        </label>
        <label class="form-field">
          <span>Nombre visible</span>
          <input name="adminDisplayName" type="text" maxlength="60" autocomplete="off" placeholder="Administrador de la empresa">
        </label>
        ${passwordFieldHtml({
          name: 'adminPassword',
          label: 'Clave de acceso',
          placeholder: 'Mínimo 8 caracteres, con letras y números',
          required: true,
          hint: 'Entre 8 y 128 caracteres, sin espacios, con al menos una letra y un número.',
        })}
        ${passwordFieldHtml({
          name: 'adminPasswordConfirm',
          label: 'Repite la clave de acceso',
          placeholder: 'Vuelve a escribir la clave de acceso',
          required: true,
          hint: 'Debe coincidir con la clave de acceso.',
        })}
      </div>
    </div>`;

  return formDialog({
    title: 'Registrar empresa',
    iconName: 'building',
    intro: 'Introduce los datos de la empresa y las credenciales de su administrador inicial.',
    submitLabel: 'Registrar empresa',
    wide: true,
    bodyHtml,
    initialFocus: '[name="name"]',
    onMount(form) {
      const reference = form.querySelector('[name="reference"]');
      reference?.addEventListener('input', () => {
        const start = reference.selectionStart;
        reference.value = reference.value.toUpperCase();
        if (typeof start === 'number') reference.setSelectionRange(start, start);
      });
      initPasswordReveals(form);
    },
    async onSubmit(fd) {
      const payload = {
        name: value(fd, 'name'),
        reference: value(fd, 'reference'),
        taxId: value(fd, 'taxId'),
        address: value(fd, 'address'),
        country: value(fd, 'country'),
        region: value(fd, 'region'),
        city: value(fd, 'city'),
        website: value(fd, 'website'),
        phone: value(fd, 'phone'),
        email: value(fd, 'email'),
        generalInfo: value(fd, 'generalInfo'),
        adminUsername: value(fd, 'adminUsername'),
        adminDisplayName: value(fd, 'adminDisplayName'),
        adminPassword: String(fd.get('adminPassword') ?? ''),
      };
      const adminPasswordConfirm = String(fd.get('adminPasswordConfirm') ?? '');
      if (!payload.name) return 'Escribe el nombre de la empresa.';
      if (!payload.reference) return 'Escribe una referencia única para la empresa.';
      if (!payload.taxId) return 'Escribe la identificación fiscal de la empresa.';
      if (!payload.adminUsername) return 'Escribe el usuario administrador de la empresa.';
      if (!payload.adminPassword) return 'Escribe la clave de acceso del administrador.';
      if (!adminPasswordConfirm) return 'Repite la clave de acceso del administrador.';
      if (payload.adminPassword !== adminPasswordConfirm) return 'Las claves de acceso no coinciden.';
      return api.createCompany(payload);
    },
  });
}

/* ───────────────────────────── Usuarios y accesos ───────────────────────────── */

function userCardHtml(user, { actor, permissions }) {
  const isSelf = user.id === actor?.id;
  const roleClass = user.isAdmin ? 'sys-chip--accent' : 'sys-chip--ghost';
  const permissionNames = user.isAdmin
    ? 'Todos los accesos'
    : user.permissions.length > 0
      ? user.permissions.map((id) => permissionLabel(id, permissions)).join(' · ')
      : 'Sin accesos';
  const companyText = user.companyName
    ? `${user.companyName}${user.companyReference ? ` (${user.companyReference})` : ''}`
    : 'Dinamic OS · Plataforma';
  const selfHint = 'Tu cuenta se gestiona desde la sección General';
  const contactItems = [
    user.email ? `<span>${icon('mail', 12)}${escapeHtml(user.email)}</span>` : '',
    user.phone ? `<span>${icon('phone', 12)}${escapeHtml(user.phone)}</span>` : '',
  ]
    .filter(Boolean)
    .join('<span class="sys-meta-dot" aria-hidden="true"></span>');

  return `
    <article class="sys-user-card ${user.active ? '' : 'is-inactive'}" data-user-id="${user.id}">
      <span class="sys-user-avatar" aria-hidden="true">${escapeHtml(initialState(user.displayName))}</span>
      <div class="sys-user-copy">
        <div class="sys-user-title-row">
          <h3>${escapeHtml(user.displayName)}</h3>
          ${isSelf ? '<span class="sys-self-tag">Tú</span>' : ''}
          <span class="sys-chip ${roleClass}">${icon(user.isAdmin ? 'shield' : 'user', 11)}<span>${escapeHtml(
            user.isPlatformAdmin ? 'Plataforma' : user.isAdmin ? 'Administrador' : 'Usuario',
          )}</span></span>
          <span class="sys-chip ${user.active ? 'sys-chip--ok' : 'sys-chip--muted'}">
            <span class="sys-chip-dot" aria-hidden="true"></span><span>${user.active ? 'Activa' : 'Inactiva'}</span>
          </span>
        </div>
        <p class="sys-user-meta">
          <span>@${escapeHtml(user.username)}</span>
          <span class="sys-meta-dot" aria-hidden="true"></span>
          <span>${icon('building', 12)}${escapeHtml(companyText)}</span>
        </p>
        ${contactItems ? `<p class="sys-user-meta sys-user-contact">${contactItems}</p>` : ''}
        <p class="sys-user-perms" title="${escapeHtml(permissionNames)}">
          ${icon('key', 12)}<span>${escapeHtml(permissionNames)}</span>
        </p>
        <p class="sys-user-dates">
          <span>${icon('clock', 12)}Último acceso: ${escapeHtml(formatDateTime(user.lastLoginAt))}</span>
          <span>Alta: ${escapeHtml(formatDate(user.createdAt))}</span>
        </p>
      </div>
      <div class="sys-user-actions">
        <button type="button" class="btn btn--secondary btn--sm" data-action="edit-user" data-user-id="${user.id}" ${
          isSelf ? `disabled title="${selfHint}"` : ''
        }>
          ${icon('pencil', 14)}<span>Editar</span>
        </button>
        <button type="button" class="icon-btn icon-btn--danger" data-action="delete-user" data-user-id="${user.id}" aria-label="Eliminar a ${escapeHtml(
          user.displayName,
        )}" title="${isSelf ? selfHint : 'Eliminar usuario'}" ${isSelf ? 'disabled' : ''}>
          ${icon('trash', 15)}
        </button>
      </div>
    </article>`;
}

function accessCatalogHtml(permissions) {
  if (!permissions.length) return '';
  const groups = new Map();
  for (const permission of permissions) {
    const group = permission.group || 'General';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(permission);
  }
  return `
    <div class="sys-card sys-card--quiet sys-access-catalog">
      <div class="sys-card-head">
        <h2>Accesos disponibles</h2>
        <p>Catálogo guardado en SQL Server (tabla <code>dbo.permissions</code>). Los administradores tienen siempre todos estos accesos; al resto se les asignan uno a uno.</p>
      </div>
      ${[...groups.entries()]
        .map(
          ([group, items]) => `
        <div class="sys-access-group">
          <div class="sys-access-group-label">${escapeHtml(group)}</div>
          ${items
            .map(
              (permission) => `
            <div class="sys-perm-row">
              <span class="sys-perm-icon" aria-hidden="true">${icon('shield', 15)}</span>
              <div class="sys-perm-copy">
                <div class="sys-perm-title">${escapeHtml(permission.label)} <code>${escapeHtml(permission.id)}</code></div>
                <p>${escapeHtml(permission.description || '')}</p>
              </div>
            </div>`,
            )
            .join('')}
        </div>`,
        )
        .join('')}
    </div>`;
}

/** Vista de la sección Usuarios y accesos. */
export function usersView({
  users = [],
  permissions = [],
  companies = [],
  loading = false,
  error = null,
  actor = store.user,
} = {}) {
  const needsCompany = Boolean(actor?.isPlatformAdmin) && companies.length === 0;
  const activeCount = users.filter((user) => user.active).length;
  const adminCount = users.filter((user) => user.isAdmin).length;
  const scopeText = actor?.isPlatformAdmin
    ? 'Se muestran los usuarios de todas las empresas.'
    : `Se muestran los usuarios de ${actor?.companyName || 'tu empresa'}.`;

  let body;
  if (loading && users.length === 0) {
    body = `
      <div class="sys-state-card" role="status">
        <span class="sys-state-icon">${icon('users', 26)}</span>
        <strong>Cargando usuarios…</strong>
        <span>Consultando las cuentas y accesos guardados en SQL Server.</span>
      </div>`;
  } else if (error && users.length === 0) {
    body = `
      <div class="sys-state-card sys-state-card--error" role="alert">
        <span class="sys-state-icon">${icon('alertTriangle', 26)}</span>
        <strong>No se pudieron cargar los usuarios</strong>
        <span>${escapeHtml(error)}</span>
        <button type="button" class="btn btn--secondary btn--sm" data-action="reload-users">
          ${icon('refresh', 14)}<span>Reintentar</span>
        </button>
      </div>`;
  } else if (users.length === 0) {
    body = `
      <div class="sys-state-card">
        <span class="sys-state-icon">${icon('users', 28)}</span>
        <strong>No hay usuarios visibles</strong>
        <span>Crea una cuenta y asígnale los accesos que necesite para entrar en Dinamic OS.</span>
      </div>`;
  } else {
    body = `<div class="sys-user-list">${users
      .map((user) => userCardHtml(user, { actor, permissions }))
      .join('')}</div>`;
  }

  return `
    <section class="sys-section sys-section--usuarios" data-section="usuarios" aria-labelledby="sys-title-usuarios">
      <header class="sys-page-header sys-page-header--row">
        <div>
          <h1 class="sys-page-title" id="sys-title-usuarios">Usuarios y accesos</h1>
          <p class="sys-page-subtitle">Crea cuentas, asígnales accesos del catálogo y decide quién puede entrar. ${escapeHtml(scopeText)}</p>
        </div>
        <button type="button" class="btn btn--primary" data-action="new-user" ${needsCompany ? 'disabled title="Primero registra una empresa"' : ''}>
          ${icon('userPlus', 15)}<span>Nuevo usuario</span>
        </button>
      </header>

      ${
        needsCompany
          ? `<div class="sys-inline-note" role="status">
              <span class="sys-inline-note-icon" aria-hidden="true">${icon('building', 16)}</span>
              <div class="sys-inline-note-copy">
                <strong>Primero registra una empresa</strong>
                <span>Cada usuario pertenece a una empresa. Crea una empresa y se generará su administrador automáticamente.</span>
              </div>
              <button type="button" class="btn btn--secondary btn--sm" data-action="go-empresas">
                ${icon('chevronRight', 14)}<span>Ir a Empresas</span>
              </button>
            </div>`
          : ''
      }

      <div class="sys-stat-row" aria-label="Resumen de usuarios">
        <div class="sys-stat-card">
          <span class="sys-stat-icon" aria-hidden="true">${icon('users', 18)}</span>
          <div><strong>${users.length}</strong><span>${users.length === 1 ? 'usuario' : 'usuarios'}</span></div>
        </div>
        <div class="sys-stat-card">
          <span class="sys-stat-icon sys-stat-icon--ok" aria-hidden="true">${icon('checkCircle', 18)}</span>
          <div><strong>${activeCount}</strong><span>${activeCount === 1 ? 'activo' : 'activos'}</span></div>
        </div>
        <div class="sys-stat-card">
          <span class="sys-stat-icon sys-stat-icon--accent" aria-hidden="true">${icon('shield', 18)}</span>
          <div><strong>${adminCount}</strong><span>${adminCount === 1 ? 'administrador' : 'administradores'}</span></div>
        </div>
      </div>

      ${body}
      ${accessCatalogHtml(permissions)}
    </section>`;
}

/**
 * Diálogo para crear o editar un usuario. Devuelve al cerrar el usuario
 * guardado, o null si se cancela.
 */
export function openUserDialog({ user = null, permissions = [], companies = [], actor = store.user } = {}) {
  const isEdit = Boolean(user);
  const actorIsAdmin = Boolean(actor?.isAdmin);
  // Un gestor no administrador solo puede repartir los accesos que él tiene.
  const catalog = actorIsAdmin
    ? permissions
    : permissions.filter((permission) => (actor?.permissions || []).includes(permission.id));
  const catalogIds = catalog.map((permission) => permission.id);
  const selected = new Set(
    isEdit ? user.permissions || [] : ['sistema.access'].filter((id) => catalog.some((p) => p.id === id)),
  );
  const defaultAdmin = isEdit ? Boolean(user.isAdmin) : false;
  const defaultActive = isEdit ? Boolean(user.active) : true;
  const companyOptions = actor?.isPlatformAdmin ? companies : [];
  const companyId =
    isEdit ? user.companyId : actor?.isPlatformAdmin ? companyOptions[0]?.id ?? '' : actor?.companyId ?? '';

  const companyFieldHtml = actor?.isPlatformAdmin
    ? isEdit
      ? `<div class="form-field form-field--full">
           <span>Empresa</span>
           <div class="form-readonly">${icon('building', 14)}<span>${escapeHtml(user.companyName || 'Dinamic OS · Plataforma')}${
             user.companyReference ? ` (${escapeHtml(user.companyReference)})` : ''
           }</span></div>
           <small class="form-hint">La empresa de un usuario no se cambia después de crearlo.</small>
         </div>`
      : `<label class="form-field form-field--full">
           <span>Empresa <span class="form-req" aria-hidden="true">*</span></span>
           <select name="companyId" required>
             ${companyOptions
               .map(
                 (company) =>
                   `<option value="${company.id}" ${String(company.id) === String(companyId) ? 'selected' : ''}>${escapeHtml(
                     company.name,
                   )} (${escapeHtml(company.reference)})</option>`,
               )
               .join('')}
           </select>
           <small class="form-hint">El usuario tendrá acceso únicamente a la información de su empresa.</small>
         </label>`
    : `<div class="form-field form-field--full">
         <span>Empresa</span>
         <div class="form-readonly">${icon('building', 14)}<span>${escapeHtml(actor?.companyName || 'Tu empresa')}${
           actor?.companyReference ? ` (${escapeHtml(actor.companyReference)})` : ''
         }</span></div>
       </div>`;

  const groups = new Map();
  for (const permission of catalog) {
    const group = permission.group || 'General';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(permission);
  }

  const permissionsHtml = catalog.length
    ? [...groups.entries()]
        .map(
          ([group, items]) => `
          <div class="perm-group">
            <div class="perm-group-label">${escapeHtml(group)}</div>
            ${items
              .map((permission) => {
                const checked = defaultAdmin || selected.has(permission.id);
                return `
                  <label class="perm-option">
                    <input type="checkbox" name="permissions" value="${escapeHtml(permission.id)}" ${
                      checked ? 'checked' : ''
                    } ${defaultAdmin ? 'disabled' : ''}>
                    <span class="perm-check" aria-hidden="true">${icon('check', 12)}</span>
                    <span class="perm-option-copy">
                      <span class="perm-option-label">${escapeHtml(permission.label)}</span>
                      <span class="perm-option-desc">${escapeHtml(permission.description || '')}</span>
                    </span>
                  </label>`;
              })
              .join('')}
          </div>`,
        )
        .join('')
    : '<p class="form-hint">No hay accesos disponibles para asignar.</p>';

  const bodyHtml = `
    <div class="form-section">
      <div class="form-section-head">Datos de la cuenta</div>
      <div class="form-grid">
        <label class="form-field">
          <span>Usuario <span class="form-req" aria-hidden="true">*</span></span>
          <input name="username" type="text" maxlength="24" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="nombre.apellido" value="${escapeHtml(
            isEdit ? user.username : '',
          )}" required>
          <small class="form-hint">Entre 3 y 24 caracteres: minúsculas, números, punto, guion o guion bajo.</small>
        </label>
        <label class="form-field">
          <span>Nombre visible <span class="form-req" aria-hidden="true">*</span></span>
          <input name="displayName" type="text" maxlength="60" autocomplete="off" placeholder="Nombre y apellidos" value="${escapeHtml(
            isEdit ? user.displayName : '',
          )}" required>
        </label>
        <label class="form-field">
          <span>Correo electrónico</span>
          <input name="email" type="email" maxlength="120" autocomplete="email" placeholder="persona@empresa.com" value="${escapeHtml(
            isEdit ? user.email || '' : '',
          )}">
        </label>
        <label class="form-field">
          <span>Teléfono</span>
          <input name="phone" type="tel" maxlength="40" autocomplete="tel" placeholder="+34 600 000 000" value="${escapeHtml(
            isEdit ? user.phone || '' : '',
          )}">
        </label>
        ${passwordFieldHtml({
          name: 'password',
          label: 'Clave de acceso',
          placeholder: isEdit ? 'Déjala en blanco para conservar la clave actual' : 'Mínimo 8 caracteres, con letras y números',
          required: !isEdit,
          hint: isEdit
            ? 'Si escribes una clave nueva, se cerrarán todas las sesiones abiertas de esta cuenta.'
            : 'Entre 8 y 128 caracteres, sin espacios, con al menos una letra y un número.',
        })}
        ${passwordFieldHtml({
          name: 'passwordConfirm',
          label: 'Repite la clave de acceso',
          placeholder: isEdit ? 'Déjala en blanco si no cambias la clave' : 'Vuelve a escribir la clave de acceso',
          required: !isEdit,
          hint: 'Debe coincidir con la clave de acceso.',
        })}
        ${companyFieldHtml}
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-head">Rol y estado</div>
      <div class="form-checks">
        ${
          actorIsAdmin
            ? `<label class="form-check">
                <input type="checkbox" name="isAdmin" ${defaultAdmin ? 'checked' : ''}>
                <span class="form-check-box" aria-hidden="true">${icon('check', 12)}</span>
                <span class="form-check-copy">
                  <strong>Administrador${actor?.isPlatformAdmin && companyId ? ' de la empresa' : ''}</strong>
                  <span>Tiene siempre todos los accesos del catálogo y puede gestionar el resto de la cuenta.</span>
                </span>
              </label>`
            : ''
        }
        <label class="form-check">
          <input type="checkbox" name="active" ${defaultActive ? 'checked' : ''}>
          <span class="form-check-box" aria-hidden="true">${icon('check', 12)}</span>
          <span class="form-check-copy">
            <strong>Cuenta activa</strong>
            <span>Si la desactivas, la persona no podrá iniciar sesión y se cerrarán sus sesiones abiertas.</span>
          </span>
        </label>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-head">Accesos asignados</div>
      <p class="form-hint form-hint--block" data-perm-hint>${
        defaultAdmin
          ? 'Como administrador tiene todos los accesos permitidos; no es necesario marcarlos uno a uno.'
          : 'Marca los accesos que tendrá esta cuenta. Los accesos de Sistema implican también «Acceder a Sistema».'
      }</p>
      <div class="perm-picker ${defaultAdmin ? 'is-locked' : ''}" data-perm-picker>
        ${permissionsHtml}
      </div>
    </div>`;

  return formDialog({
    title: isEdit ? 'Editar usuario' : 'Nuevo usuario',
    iconName: isEdit ? 'pencil' : 'userPlus',
    intro: isEdit
      ? `Actualiza la cuenta de ${user.displayName} (@${user.username}).`
      : 'Crea una cuenta y decide a qué empresa pertenece y qué accesos tiene.',
    submitLabel: isEdit ? 'Guardar cambios' : 'Crear usuario',
    wide: true,
    bodyHtml,
    initialFocus: '[name="username"]',
    onMount(form) {
      initPasswordReveals(form);
      const adminBox = form.querySelector('input[name="isAdmin"]');
      const picker = form.querySelector('[data-perm-picker]');
      const boxes = [...form.querySelectorAll('input[name="permissions"]')];
      const hint = form.querySelector('[data-perm-hint]');
      const defaultHint = hint?.textContent || '';
      const syncAdminState = () => {
        const locked = Boolean(adminBox?.checked);
        picker?.classList.toggle('is-locked', locked);
        for (const box of boxes) {
          box.disabled = locked;
          if (locked) box.checked = true;
        }
        if (hint) {
          hint.textContent = locked
            ? 'Como administrador tiene todos los accesos permitidos; no es necesario marcarlos uno a uno.'
            : defaultHint;
        }
      };
      adminBox?.addEventListener('change', syncAdminState);
      syncAdminState();
    },
    async onSubmit(fd, form) {
      const username = value(fd, 'username').toLowerCase();
      const displayName = value(fd, 'displayName');
      const email = value(fd, 'email');
      const phone = value(fd, 'phone');
      const password = String(fd.get('password') ?? '');
      const passwordConfirm = String(fd.get('passwordConfirm') ?? '');
      const adminBox = form.querySelector('input[name="isAdmin"]');
      const isAdmin = adminBox ? adminBox.checked : isEdit ? Boolean(user.isAdmin) : false;
      const activeBox = form.querySelector('input[name="active"]');
      const active = activeBox ? activeBox.checked : true;
      const permissionBoxes = [...form.querySelectorAll('input[name="permissions"]')];
      const picked = permissionBoxes.filter((box) => box.checked).map((box) => box.value);
      const permissionIds = isAdmin ? catalogIds : picked;

      if (!username) return 'Escribe el nombre de usuario.';
      if (!displayName) return 'Escribe el nombre visible.';
      if (!isEdit) {
        if (!password) return 'Escribe una clave de acceso para el nuevo usuario.';
        if (!passwordConfirm) return 'Repite la clave de acceso del nuevo usuario.';
        if (password !== passwordConfirm) return 'Las claves de acceso no coinciden.';
      } else {
        if (password && !passwordConfirm) return 'Repite la clave de acceso nueva.';
        if (!password && passwordConfirm) return 'Escribe la clave de acceso nueva.';
        if (password && password !== passwordConfirm) return 'Las claves de acceso no coinciden.';
      }

      if (!isEdit) {
        const payload = {
          username,
          displayName,
          email,
          phone,
          password,
          isAdmin,
          active,
          permissions: permissionIds,
        };
        if (actor?.isPlatformAdmin) {
          const selectedCompany = value(fd, 'companyId');
          if (!selectedCompany) return 'Selecciona la empresa a la que pertenecerá el usuario.';
          payload.companyId = Number(selectedCompany);
        }
        return api.createUser(payload);
      }

      const patch = { username, displayName, email, phone, active, permissions: permissionIds };
      if (password) patch.password = password;
      if (actorIsAdmin) patch.isAdmin = isAdmin;
      return api.updateUser(user.id, patch);
    },
  });
}

/** Confirmación antes de eliminar un usuario. */
export function confirmDeleteUser(user) {
  return confirmDialog({
    title: `¿Eliminar a ${user.displayName}?`,
    message: `Se eliminará la cuenta @${user.username} y se cerrarán todas sus sesiones abiertas.`,
    detail: user.isAdmin
      ? 'Es una cuenta administradora. Si es la última administradora activa de su empresa o de la plataforma, no se podrá eliminar.'
      : 'Esta acción no se puede deshacer.',
    confirmText: 'Eliminar usuario',
    cancelText: 'Cancelar',
    danger: true,
    iconName: 'trash',
  });
}

/* ───────────────────────────── Clave de acceso ───────────────────────────── */

/** Diálogo para cambiar la clave de la cuenta con sesión iniciada. */
export function changePasswordDialog() {
  const bodyHtml = `
    <div class="form-section form-section--plain">
      <div class="form-grid">
        ${passwordFieldHtml({
          name: 'currentPassword',
          label: 'Clave actual',
          placeholder: 'Tu clave de acceso actual',
          autocomplete: 'current-password',
          required: true,
          full: true,
        })}
        ${passwordFieldHtml({
          name: 'newPassword',
          label: 'Clave nueva',
          placeholder: 'Mínimo 8 caracteres, con letras y números',
          required: true,
          full: true,
          hint: 'Entre 8 y 128 caracteres, sin espacios, con al menos una letra y un número.',
        })}
        ${passwordFieldHtml({
          name: 'confirmPassword',
          label: 'Repite la clave nueva',
          placeholder: 'Vuelve a escribir la clave nueva',
          required: true,
          full: true,
        })}
      </div>
    </div>`;

  return formDialog({
    title: 'Cambiar clave de acceso',
    iconName: 'key',
    intro: 'Actualiza la clave con la que entras en Dinamic OS. Las demás sesiones abiertas de tu cuenta se cerrarán.',
    submitLabel: 'Actualizar clave',
    bodyHtml,
    initialFocus: '[name="currentPassword"]',
    onMount(form) {
      initPasswordReveals(form);
    },
    async onSubmit(fd) {
      const currentPassword = String(fd.get('currentPassword') ?? '');
      const newPassword = String(fd.get('newPassword') ?? '');
      const confirmPassword = String(fd.get('confirmPassword') ?? '');
      if (!currentPassword) return 'Escribe tu clave actual.';
      if (!newPassword) return 'Escribe la clave nueva.';
      if (newPassword !== confirmPassword) return 'La confirmación no coincide con la clave nueva.';
      if (newPassword.length < 8 || newPassword.length > 128) return 'La clave debe tener entre 8 y 128 caracteres.';
      if (!/[A-Za-zÀ-ÿ]/.test(newPassword) || !/\d/.test(newPassword)) {
        return 'La clave debe combinar al menos una letra y un número.';
      }
      if (/\s/.test(newPassword)) return 'La clave no puede contener espacios.';
      if (newPassword === currentPassword) return 'La clave nueva debe ser distinta de la actual.';
      await api.changePassword(currentPassword, newPassword);
      emit('auth:password-changed', {
        message: 'Tu clave de acceso se actualizó correctamente. Las demás sesiones de tu cuenta se cerraron.',
      });
      return true;
    },
  });
}
