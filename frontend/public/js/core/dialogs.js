import { icon } from './icons.js';
import { altShortcut, escapeHtml, isMac, shortcutKeys } from './utils.js';

let modalSeq = 0;

/**
 * Modal genérico con acciones. Devuelve una promesa con el `value` de la acción.
 * @param {{title:string, bodyHtml:string, iconName?:string, tone?:'accent'|'danger'|'warning', actions:Array<{label:string, value:any, kind?:'primary'|'secondary'|'danger', primary?:boolean}>, initialFocusIndex?:number, dismissValue:any, wide?:boolean}} options
 */
function openModal(options) {
  const {
    title,
    bodyHtml,
    iconName = 'info',
    tone = 'accent',
    actions,
    initialFocusIndex = 0,
    dismissValue,
    wide = false,
    role = 'alertdialog',
  } = options;

  return new Promise((resolve) => {
    const overlayRoot = document.getElementById('overlay-root');
    const previousFocus = document.activeElement;
    const titleId = `modal-title-${++modalSeq}`;
    const layer = document.createElement('div');
    layer.className = 'modal-layer';
    layer.innerHTML = `
      <div class="modal-backdrop" data-modal-backdrop></div>
      <section class="modal-sheet ${wide ? 'modal-sheet--wide' : ''} modal-sheet--${tone}" role="${role}" aria-modal="true" aria-labelledby="${titleId}" tabindex="-1">
        <div class="modal-icon modal-icon--${tone}">${icon(iconName, 24)}</div>
        <div class="modal-copy">
          <h2 class="modal-title" id="${titleId}">${escapeHtml(title)}</h2>
          <div class="modal-body">${bodyHtml}</div>
        </div>
        <div class="modal-actions">
          ${actions
            .map(
              (action, index) => `
            <button type="button" class="btn btn--${action.kind || 'secondary'}" data-action-index="${index}">
              ${escapeHtml(action.label)}
            </button>`,
            )
            .join('')}
        </div>
      </section>
    `;

    let closed = false;
    const finish = (value) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeyDown, true);
      layer.classList.add('is-leaving');
      setTimeout(() => {
        layer.remove();
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
          previousFocus.focus({ preventScroll: true });
        }
      }, 160);
      resolve(value);
    };

    const focusableButtons = () => [...layer.querySelectorAll('.modal-actions .btn')];

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(dismissValue);
        return;
      }
      if (event.key === 'Tab') {
        const buttons = focusableButtons();
        if (buttons.length === 0) return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !layer.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (active === last || !layer.contains(active))) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    layer.querySelectorAll('[data-action-index]').forEach((button) => {
      button.addEventListener('click', () => {
        const index = Number(button.dataset.actionIndex);
        finish(actions[index]?.value);
      });
    });

    layer.querySelector('[data-modal-backdrop]')?.addEventListener('click', () => finish(dismissValue));
    document.addEventListener('keydown', onKeyDown, true);
    overlayRoot.appendChild(layer);

    requestAnimationFrame(() => {
      const buttons = focusableButtons();
      (buttons[initialFocusIndex] || buttons[0] || layer.querySelector('.modal-sheet'))?.focus();
    });
  });
}

export function confirmDialog({
  title,
  message,
  detail = '',
  confirmText = 'Aceptar',
  cancelText = 'Cancelar',
  tone = 'accent',
  iconName = 'info',
  danger = false,
}) {
  const bodyHtml = `
    <p class="modal-text">${escapeHtml(message)}</p>
    ${detail ? `<p class="modal-detail">${escapeHtml(detail)}</p>` : ''}
  `;
  const actions = [
    { label: cancelText, value: false, kind: 'secondary' },
    {
      label: confirmText,
      value: true,
      kind: danger ? 'danger' : 'primary',
      primary: true,
    },
  ];
  return openModal({
    title,
    bodyHtml,
    iconName,
    tone: danger ? 'danger' : tone,
    actions,
    // En acciones destructivas el foco inicial queda en Cancelar.
    initialFocusIndex: danger ? 0 : 1,
    dismissValue: false,
  });
}

function keyCombo(key) {
  return shortcutKeys(key)
    .map((part) => `<kbd>${escapeHtml(part)}</kbd>`)
    .join('');
}

export function showShortcutsDialog() {
  const rows = [
    ['Abrir Sistema', keyCombo(',')],
    ['Abrir Aplicaciones (Launchpad)', keyCombo('L')],
    ['Cerrar la ventana activa', keyCombo('W')],
    ['Minimizar la ventana activa', keyCombo('M')],
    ['Nueva ventana de la app activa', keyCombo('N')],
    ['Salir de la aplicación activa', keyCombo('Q')],
    ['Cerrar menús o diálogos', '<kbd>Esc</kbd>'],
  ];
  const gestures = [
    ['Mover una ventana', 'Arrastra su barra de título'],
    ['Redimensionarla', 'Arrastra cualquier borde o esquina'],
    ['Maximizar o restaurar', 'Doble clic en la barra de título'],
    ['Traer al frente', 'Haz clic sobre la ventana'],
  ];
  const bodyHtml = `
    <div class="shortcut-grid">
      ${rows
        .map(
          ([label, keys]) => `
        <div class="shortcut-row">
          <span>${escapeHtml(label)}</span>
          <span class="shortcut-keys">${keys}</span>
        </div>`,
        )
        .join('')}
    </div>
    <p class="modal-detail modal-detail--spaced">Con el ratón o pantalla táctil:</p>
    <div class="shortcut-grid">
      ${gestures
        .map(
          ([label, hint]) => `
        <div class="shortcut-row">
          <span>${escapeHtml(label)}</span>
          <span class="shortcut-hint">${escapeHtml(hint)}</span>
        </div>`,
        )
        .join('')}
    </div>
    <p class="modal-note">En macOS, la tecla Opción (⌥) es la tecla Alt.</p>
  `;
  return openModal({
    title: 'Atajos de teclado',
    bodyHtml,
    iconName: 'keyboard',
    tone: 'accent',
    actions: [{ label: 'Entendido', value: true, kind: 'primary', primary: true }],
    dismissValue: true,
    wide: true,
    role: 'dialog',
  });
}

export function showInstallHelpDialog({ installed = false } = {}) {
  const bodyHtml = installed
    ? `<p class="modal-text">Dinamic OS ya está instalado y se está ejecutando como aplicación independiente.</p>`
    : `
      <p class="modal-text">Puedes instalar Dinamic OS como aplicación desde tu navegador. Se abrirá en su propia ventana, con acceso directo y funcionamiento sin conexión.</p>
      <div class="install-steps">
        <div class="install-step">
          <span class="install-step-icon">${icon('download', 18)}</span>
          <div><strong>Chrome, Edge o Brave (escritorio)</strong><p>Haz clic en el icono de instalar de la barra de direcciones o abre el menú del navegador y elige <em>Instalar Dinamic OS</em>.</p></div>
        </div>
        <div class="install-step">
          <span class="install-step-icon">${icon('sparkles', 18)}</span>
          <div><strong>Safari en macOS</strong><p>Abre el menú <em>Archivo</em> y elige <em>Añadir al Dock…</em>.</p></div>
        </div>
        <div class="install-step">
          <span class="install-step-icon">${icon('arrowUp', 18)}</span>
          <div><strong>iPhone o iPad</strong><p>Pulsa <em>Compartir</em> en Safari y elige <em>Añadir a pantalla de inicio</em>.</p></div>
        </div>
      </div>
      <p class="modal-note">La instalación requiere HTTPS o ejecutarse en localhost.</p>
    `;
  return openModal({
    title: installed ? 'Dinamic OS ya está instalado' : 'Instalar Dinamic OS',
    bodyHtml,
    iconName: installed ? 'checkCircle' : 'download',
    tone: 'accent',
    actions: [{ label: 'Entendido', value: true, kind: 'primary', primary: true }],
    dismissValue: true,
    wide: true,
    role: 'dialog',
  });
}

export { altShortcut, isMac };
