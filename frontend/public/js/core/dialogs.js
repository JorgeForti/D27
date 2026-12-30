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
    ['Poner en mosaico', 'Arrastra la ventana al borde izquierdo o derecho, o usa el menú Ventana'],
    ['Mosaico lado a lado', 'Menú Ventana → Lado a lado con otra ventana'],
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

/**
 * Modal con formulario. `bodyHtml` contiene los campos (inputs, selects…).
 * `onSubmit(formData, form)` puede:
 *   - devolver un valor → el diálogo se cierra y la promesa se resuelve con él;
 *   - devolver un string o `{ ok: false, error }` → se muestra como error y el diálogo sigue abierto;
 *   - lanzar un error → se muestra `error.message` y el diálogo sigue abierto.
 * `onMount(form, helpers)` permite conectar controles propios antes del primer foco.
 * Cancelar o Escape resuelven con `null`.
 */
export function formDialog({
  title,
  bodyHtml,
  iconName = 'info',
  tone = 'accent',
  intro = '',
  submitLabel = 'Guardar',
  submitKind = 'primary',
  cancelLabel = 'Cancelar',
  danger = false,
  wide = false,
  onSubmit = null,
  onMount = null,
  initialFocus = null,
}) {
  return new Promise((resolve) => {
    const overlayRoot = document.getElementById('overlay-root');
    const previousFocus = document.activeElement;
    const titleId = `form-title-${++modalSeq}`;
    const layer = document.createElement('div');
    layer.className = 'modal-layer';
    layer.innerHTML = `
      <div class="modal-backdrop" data-form-backdrop></div>
      <form class="modal-sheet modal-sheet--form ${wide ? 'modal-sheet--wide' : ''} modal-sheet--${tone}" role="dialog" aria-modal="true" aria-labelledby="${titleId}" novalidate>
        <div class="modal-icon modal-icon--${tone}">${icon(iconName, 24)}</div>
        <div class="modal-copy">
          <h2 class="modal-title" id="${titleId}">${escapeHtml(title)}</h2>
          ${intro ? `<p class="modal-body modal-text">${escapeHtml(intro)}</p>` : ''}
        </div>
        <div class="form-body">${bodyHtml}</div>
        <p class="form-error" data-form-error role="alert" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn btn--secondary" data-form-cancel>${escapeHtml(cancelLabel)}</button>
          <button type="submit" class="btn btn--${danger ? 'danger' : submitKind}" data-form-submit>${escapeHtml(submitLabel)}</button>
        </div>
      </form>`;

    const form = layer.querySelector('form');
    const errorEl = layer.querySelector('[data-form-error]');
    const submitBtn = layer.querySelector('[data-form-submit]');
    const cancelBtn = layer.querySelector('[data-form-cancel]');
    let closed = false;
    let busy = false;

    const focusables = () =>
      [
        ...form.querySelectorAll(
          'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
        ),
      ].filter((el) => !el.hidden && !el.closest('[hidden]') && el.offsetParent !== null);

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

    const setError = (message) => {
      errorEl.textContent = message || '';
      errorEl.hidden = !message;
    };

    const setBusy = (next) => {
      busy = Boolean(next);
      submitBtn.disabled = busy;
      cancelBtn.disabled = busy;
      form.classList.toggle('is-busy', busy);
      form.setAttribute('aria-busy', String(busy));
      submitBtn.classList.toggle('is-busy', busy);
    };

    const submit = async () => {
      if (busy || closed) return;
      setError('');
      let result;
      try {
        setBusy(true);
        result = onSubmit ? await onSubmit(new FormData(form), form) : true;
      } catch (error) {
        setBusy(false);
        setError(error?.message || 'No se pudo completar la operación.');
        return;
      }
      setBusy(false);
      if (closed) return;
      if (typeof result === 'string') {
        setError(result);
        return;
      }
      if (result && typeof result === 'object' && result.ok === false) {
        setError(result.error || 'No se pudo completar la operación.');
        return;
      }
      finish(result === undefined ? true : result);
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!busy) finish(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !form.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !form.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      submit();
    });
    form.addEventListener('input', () => {
      if (!errorEl.hidden) setError('');
    });
    cancelBtn.addEventListener('click', () => {
      if (!busy) finish(null);
    });
    layer.querySelector('[data-form-backdrop]')?.addEventListener('click', () => {
      if (!busy) finish(null);
    });
    document.addEventListener('keydown', onKeyDown, true);
    overlayRoot.appendChild(layer);

    try {
      onMount?.(form, { close: finish, setError });
    } catch (error) {
      console.error('[dialogs] Error al montar el formulario:', error);
    }

    requestAnimationFrame(() => {
      // Si una persona (o una prueba automatizada) ya movió el foco a un
      // campo del formulario, no se lo robamos.
      if (form.contains(document.activeElement)) return;
      const preferred = initialFocus ? form.querySelector(initialFocus) : null;
      const target =
        preferred ||
        form.querySelector('input:not([type="hidden"]):not([disabled])') ||
        form.querySelector('select:not([disabled])') ||
        submitBtn;
      target?.focus({ preventScroll: true });
    });
  });
}

export { altShortcut, isMac };
