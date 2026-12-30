/**
 * CHARLAS — mensajería interna de Dinamic OS.
 *
 * Conversaciones directas 1:1 con personas de la misma empresa y con la
 * administración de plataforma. La administración puede escribir a cualquier
 * usuario activo. Se pueden enviar imágenes de hasta 2 MB; no hay bloqueo ni
 * borrado de mensajes.
 */
import { api } from '../../core/api.js';
import { on } from '../../core/events.js';
import { store } from '../../core/store.js';
import { refreshCharlasToday, refreshCharlasUnread } from '../../core/charlas.js';
import { icon } from '../../core/icons.js';
import { escapeHtml } from '../../core/utils.js';

const POLL_INTERVAL_MS = 7000;
const FALLBACK_LIMITS = Object.freeze({
  maxBodyLength: 2000,
  maxImageBytes: 2 * 1024 * 1024,
  imageMimeTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
});

function normalize(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function avatarStyle(id) {
  const hue = (Number(id || 0) * 53) % 360;
  return `--avatar-hue:${hue}`;
}

function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (value >= 1024 * 1024) {
    const mb = value / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  if (value >= 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${value} B`;
}

function sameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function formatListTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (sameDay(date, now)) return formatTime(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return 'Ayer';
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' });
  }
  return date.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function dayLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (sameDay(date, now)) return 'Hoy';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return 'Ayer';
  const options = { day: 'numeric', month: 'long' };
  if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  return date.toLocaleDateString('es-ES', options);
}

function messagePreview(lastMessage) {
  if (!lastMessage) return '<span class="charlas-conv-muted">Sin mensajes todavía</span>';
  const prefix = lastMessage.mine ? 'Tú: ' : '';
  let content = lastMessage.body || '';
  if (lastMessage.hasImage) content = content ? `Imagen · ${content}` : 'Imagen';
  return `${escapeHtml(prefix + content)}`;
}

function conversationUserMeta(user) {
  if (!user) return '';
  if (user.isPlatformAdmin) return 'Administración de la plataforma';
  const parts = [];
  if (user.companyName) parts.push(user.companyName);
  if (user.username) parts.push(`@${user.username}`);
  return parts.join(' · ') || 'Usuario';
}

function chatChip(user) {
  if (!user) return { visible: false, label: '' };
  if (!user.exists) return { visible: true, label: 'Cuenta eliminada' };
  if (!user.active) return { visible: true, label: 'Cuenta inactiva' };
  if (user.isPlatformAdmin) return { visible: true, label: 'Plataforma' };
  return { visible: false, label: '' };
}

function readOnlyMessage(user) {
  if (!user) return '';
  if (!user.exists) {
    return 'Esta cuenta fue eliminada. La conversación se conserva solo como historial.';
  }
  if (!user.active) {
    return 'Esta cuenta está inactiva. No se pueden enviar mensajes nuevos.';
  }
  return 'No puedes enviar mensajes a esta persona en este momento.';
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });
}

function charlasTemplate() {
  return `
    <div class="charlas-app">
      <aside class="charlas-sidebar" aria-label="Conversaciones">
        <header class="charlas-side-head">
          <div class="charlas-side-title-row">
            <h2>Charlas</h2>
            <button type="button" class="icon-btn" data-action="refresh" aria-label="Actualizar conversaciones" title="Actualizar">
              ${icon('refresh', 16)}
            </button>
          </div>
          <label class="charlas-search">
            ${icon('search', 15)}
            <input type="search" data-search placeholder="Buscar persona o empresa" aria-label="Buscar persona o empresa" autocomplete="off" spellcheck="false" />
          </label>
        </header>
        <div class="charlas-list" data-conversations aria-label="Lista de conversaciones"></div>
        <footer class="charlas-side-foot">
          ${icon('shield', 12)}
          <span>Mensajes internos · sin bloqueos ni borrado</span>
        </footer>
      </aside>

      <section class="charlas-main" aria-label="Conversación">
        <div class="charlas-empty" data-chat-empty>
          <span class="charlas-empty-icon">${icon('users', 26)}</span>
          <strong>Elige una conversación</strong>
          <span>Habla con personas de tu empresa o con la administración de la plataforma. También puedes enviar imágenes de hasta 2 MB.</span>
        </div>

        <div class="charlas-chat" data-chat-view hidden>
          <header class="charlas-chat-head">
            <button type="button" class="icon-btn charlas-back" data-action="back" aria-label="Volver a conversaciones" title="Volver">
              ${icon('chevronLeft', 18)}
            </button>
            <span class="charlas-avatar charlas-avatar--lg" data-chat-avatar aria-hidden="true">U</span>
            <div class="charlas-chat-copy">
              <div class="charlas-chat-name-row">
                <strong data-chat-name></strong>
                <span class="charlas-chip" data-chat-chip hidden></span>
              </div>
              <span class="charlas-chat-meta" data-chat-meta></span>
            </div>
          </header>

          <div class="charlas-messages" data-messages role="log" aria-live="polite" aria-label="Mensajes"></div>

          <form class="charlas-composer" data-composer novalidate hidden>
            <div class="charlas-attachment" data-attachment hidden>
              <img data-attachment-thumb alt="" />
              <div class="charlas-attachment-copy">
                <strong data-attachment-name></strong>
                <span data-attachment-size></span>
              </div>
              <button type="button" class="icon-btn" data-attachment-remove aria-label="Quitar imagen" title="Quitar imagen">
                ${icon('x', 14)}
              </button>
            </div>
            <p class="charlas-composer-error" data-composer-error role="alert" hidden></p>
            <div class="charlas-composer-box">
              <input type="file" data-file accept="image/png,image/jpeg,image/gif,image/webp" hidden />
              <button type="button" class="charlas-tool-btn" data-attach aria-label="Adjuntar imagen" title="Adjuntar imagen (máx. 2 MB)">
                ${icon('image', 19)}
              </button>
              <textarea data-input rows="1" maxlength="2000" placeholder="Escribe un mensaje…" aria-label="Escribe un mensaje"></textarea>
              <button type="submit" class="charlas-send-btn" data-send aria-label="Enviar mensaje" title="Enviar (Intro)">
                ${icon('arrowUp', 18)}
              </button>
            </div>
            <div class="charlas-composer-foot">
              <span data-composer-hint>Intro envía · Mayús+Intro salto de línea · Imágenes hasta 2 MB</span>
              <span class="charlas-counter" data-counter hidden></span>
            </div>
          </form>
          <div class="charlas-readonly" data-readonly hidden>
            ${icon('lock', 14)}
            <span data-readonly-text></span>
          </div>
        </div>

        <div class="charlas-lightbox" data-lightbox hidden role="dialog" aria-modal="true" aria-label="Vista ampliada de la imagen">
          <button type="button" class="charlas-lightbox-close" data-lightbox-close aria-label="Cerrar imagen" title="Cerrar">
            ${icon('x', 18)}
          </button>
          <img data-lightbox-img alt="" />
          <p class="charlas-lightbox-caption" data-lightbox-caption></p>
        </div>
      </section>
    </div>
  `;
}

function charlasMount(ctx) {
  const root = ctx.root;
  root.innerHTML = charlasTemplate();

  const refs = {
    app: root.querySelector('.charlas-app'),
    conversations: root.querySelector('[data-conversations]'),
    search: root.querySelector('[data-search]'),
    refresh: root.querySelector('[data-action="refresh"]'),
    empty: root.querySelector('[data-chat-empty]'),
    chat: root.querySelector('[data-chat-view]'),
    back: root.querySelector('[data-action="back"]'),
    chatAvatar: root.querySelector('[data-chat-avatar]'),
    chatName: root.querySelector('[data-chat-name]'),
    chatChip: root.querySelector('[data-chat-chip]'),
    chatMeta: root.querySelector('[data-chat-meta]'),
    messages: root.querySelector('[data-messages]'),
    composer: root.querySelector('[data-composer]'),
    attachment: root.querySelector('[data-attachment]'),
    attachmentThumb: root.querySelector('[data-attachment-thumb]'),
    attachmentName: root.querySelector('[data-attachment-name]'),
    attachmentSize: root.querySelector('[data-attachment-size]'),
    attachmentRemove: root.querySelector('[data-attachment-remove]'),
    composerError: root.querySelector('[data-composer-error]'),
    file: root.querySelector('[data-file]'),
    attach: root.querySelector('[data-attach]'),
    input: root.querySelector('[data-input]'),
    send: root.querySelector('[data-send]'),
    hint: root.querySelector('[data-composer-hint]'),
    counter: root.querySelector('[data-counter]'),
    readonly: root.querySelector('[data-readonly]'),
    readonlyText: root.querySelector('[data-readonly-text]'),
    lightbox: root.querySelector('[data-lightbox]'),
    lightboxImg: root.querySelector('[data-lightbox-img]'),
    lightboxCaption: root.querySelector('[data-lightbox-caption]'),
    lightboxClose: root.querySelector('[data-lightbox-close]'),
  };

  let destroyed = false;
  let conversations = [];
  let selectedUserId = null;
  let counterpart = null;
  let messages = [];
  let limits = { ...FALLBACK_LIMITS };
  let attachment = null;
  let searchQuery = '';
  let loadingConversations = true;
  let conversationsError = '';
  let loadingMessages = false;
  let messagesError = '';
  let sending = false;
  let markingRead = false;
  let pollTimer = null;
  let messagesSeq = 0;
  let attachSeq = 0;
  let wasForeground = false;
  let lightboxReturnFocus = null;

  const drafts = new Map();
  const imageUrls = new Map();
  const imagePromises = new Map();
  let imageGeneration = 0;

  let listSignature = '';
  let messagesSignature = '';
  let headerSignature = '';
  let emptyStateSignature = '';
  let conversationsLoad = null;

  /* ───────────────────────────── Imágenes ───────────────────────────── */

  function clearImageCache() {
    imageGeneration += 1;
    for (const url of imageUrls.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* nada que liberar */
      }
    }
    imageUrls.clear();
    imagePromises.clear();
  }

  function markImageError(messageId) {
    root.querySelectorAll(`img[data-message-image="${messageId}"]`).forEach((img) => {
      img.closest('.charlas-image-btn')?.classList.add('is-error');
    });
  }

  function loadMessageImage(messageId) {
    const id = Number(messageId);
    if (!Number.isFinite(id) || id <= 0) return Promise.resolve(null);
    if (imageUrls.has(id)) return Promise.resolve(imageUrls.get(id));
    if (imagePromises.has(id)) return imagePromises.get(id);

    const generation = imageGeneration;
    const promise = api
      .charlasMessageImage(id)
      .then((blob) => {
        if (destroyed || generation !== imageGeneration) return null;
        const url = URL.createObjectURL(blob);
        imageUrls.set(id, url);
        imagePromises.delete(id);
        root.querySelectorAll(`img[data-message-image="${id}"]`).forEach((img) => {
          img.src = url;
          const button = img.closest('.charlas-image-btn');
          button?.classList.add('is-loaded');
          button?.classList.remove('is-error');
        });
        return url;
      })
      .catch(() => {
        imagePromises.delete(id);
        if (!destroyed && generation === imageGeneration) markImageError(id);
        return null;
      });
    imagePromises.set(id, promise);
    return promise;
  }

  function hydrateImages() {
    if (!refs.messages) return;
    refs.messages.querySelectorAll('img[data-message-image]').forEach((img) => {
      const id = Number(img.dataset.messageImage);
      if (!img.getAttribute('src')) loadMessageImage(id);
    });
  }

  async function openLightbox(messageId) {
    const message = messages.find((item) => item.id === messageId);
    if (!message?.image) return;
    let url = imageUrls.get(messageId);
    if (!url) url = await loadMessageImage(messageId);
    if (!url || destroyed) return;
    lightboxReturnFocus = document.activeElement;
    refs.lightboxImg.src = url;
    refs.lightboxImg.alt = message.image.fileName || 'Imagen adjunta';
    refs.lightboxCaption.textContent = `${message.image.fileName || 'Imagen'} · ${formatBytes(message.image.size)}`;
    refs.lightbox.hidden = false;
    refs.lightboxClose.focus({ preventScroll: true });
  }

  function closeLightbox() {
    if (refs.lightbox.hidden) return;
    refs.lightbox.hidden = true;
    refs.lightboxImg.removeAttribute('src');
    if (lightboxReturnFocus && typeof lightboxReturnFocus.focus === 'function') {
      lightboxReturnFocus.focus({ preventScroll: true });
    }
    lightboxReturnFocus = null;
  }

  /* ───────────────────────────── Ayudantes de estado ───────────────────────────── */

  function selectedConversation() {
    return conversations.find((item) => item.user.id === selectedUserId) || null;
  }

  function isForeground() {
    if (destroyed || document.hidden) return false;
    const launchpadEl = document.getElementById('launchpad');
    if (launchpadEl && !launchpadEl.hidden) return false;
    const winEl = root.closest('.window');
    if (!winEl) return false;
    return winEl.classList.contains('is-active') && !winEl.classList.contains('is-minimized');
  }

  function sortConversations() {
    conversations.sort((a, b) => {
      const aTime = a.lastMessage?.createdAt || '';
      const bTime = b.lastMessage?.createdAt || '';
      if (aTime && bTime && aTime !== bTime) return bTime.localeCompare(aTime);
      if (aTime && !bTime) return -1;
      if (!aTime && bTime) return 1;
      return a.user.displayName.localeCompare(b.user.displayName, 'es', { sensitivity: 'base' });
    });
  }

  function setConversationError(message) {
    refs.composerError.textContent = message || '';
    refs.composerError.hidden = !message;
  }

  function clearConversationError() {
    setConversationError('');
  }

  /* ───────────────────────────── Render: lista ───────────────────────────── */

  function filteredConversations() {
    const query = normalize(searchQuery.trim());
    if (!query) return conversations;
    return conversations.filter((item) => {
      const haystack = normalize(
        `${item.user.displayName} ${item.user.username} ${item.user.companyName || ''} ${
          item.user.isPlatformAdmin ? 'plataforma administracion' : ''
        } ${item.lastMessage?.body || ''}`,
      );
      return haystack.includes(query);
    });
  }

  function convItemHtml(conv) {
    const user = conv.user;
    const selected = user.id === selectedUserId;
    const unread = Number(conv.unreadCount || 0);
    const chip = user.isPlatformAdmin ? 'Plataforma' : '';
    const subtitle = user.companyName && !user.isPlatformAdmin ? user.companyName : '';
    return `
      <button
        type="button"
        class="charlas-conv${selected ? ' is-active' : ''}${unread > 0 ? ' has-unread' : ''}"
        data-user-id="${user.id}"
        ${selected ? 'aria-current="true"' : ''}
        aria-label="${escapeHtml(
          `${user.displayName}${subtitle ? `, ${subtitle}` : ''}${unread > 0 ? `, ${unread} mensajes sin leer` : ''}`,
        )}"
      >
        <span class="charlas-avatar" style="${avatarStyle(user.id)}" aria-hidden="true">${escapeHtml(initials(user.displayName))}</span>
        <span class="charlas-conv-copy">
          <span class="charlas-conv-top">
            <span class="charlas-conv-name">${escapeHtml(user.displayName)}</span>
            ${chip ? `<span class="charlas-tag">${escapeHtml(chip)}</span>` : ''}
            <span class="charlas-conv-time">${escapeHtml(formatListTime(conv.lastMessage?.createdAt))}</span>
          </span>
          <span class="charlas-conv-bottom">
            <span class="charlas-conv-preview">${messagePreview(conv.lastMessage)}</span>
            ${
              unread > 0
                ? `<span class="charlas-unread" aria-hidden="true">${unread > 99 ? '99+' : unread}</span>`
                : ''
            }
          </span>
        </span>
      </button>`;
  }

  function renderConversations() {
    if (!refs.conversations) return;
    const list = filteredConversations();
    const signature = JSON.stringify({
      selectedUserId,
      searchQuery,
      loadingConversations,
      conversationsError,
      list: conversations.map((item) => [
        item.user.id,
        item.user.displayName,
        item.user.username,
        item.user.companyName,
        item.user.isPlatformAdmin,
        item.user.active,
        item.user.exists,
        item.user.canSend,
        item.unreadCount,
        item.lastMessage?.id || null,
        item.lastMessage?.createdAt || null,
        item.lastMessage?.readAt || null,
        item.lastMessage?.body || '',
        item.lastMessage?.hasImage || false,
        item.lastMessage?.mine || false,
      ]),
    });
    if (signature === listSignature) return;

    const active = document.activeElement;
    const focusedUserId =
      active && refs.conversations.contains(active) && active.dataset.userId
        ? active.dataset.userId
        : null;
    const scrollTop = refs.conversations.scrollTop;
    listSignature = signature;

    let html = '';
    if (loadingConversations && conversations.length === 0) {
      html = `
        <div class="charlas-list-state">
          <span class="charlas-spinner" aria-hidden="true"></span>
          <strong>Cargando conversaciones…</strong>
          <span>Consultando tus contactos y mensajes.</span>
        </div>`;
    } else if (conversationsError && conversations.length === 0) {
      html = `
        <div class="charlas-list-state charlas-list-state--error" role="alert">
          <span class="charlas-list-state-icon">${icon('alertTriangle', 20)}</span>
          <strong>No se pudieron cargar las conversaciones</strong>
          <span>${escapeHtml(conversationsError)}</span>
          <button type="button" class="btn btn--secondary btn--sm" data-action="retry-conversations">Reintentar</button>
        </div>`;
    } else if (conversations.length === 0) {
      html = `
        <div class="charlas-list-state">
          <span class="charlas-list-state-icon">${icon('users', 20)}</span>
          <strong>No hay personas disponibles</strong>
          <span>Cuando existan otras cuentas en tu empresa o la administración de plataforma aparecerán aquí.</span>
        </div>`;
    } else if (list.length === 0) {
      html = `
        <div class="charlas-list-state">
          <span class="charlas-list-state-icon">${icon('search', 20)}</span>
          <strong>Sin resultados</strong>
          <span>No hay conversaciones que coincidan con «${escapeHtml(searchQuery.trim())}».</span>
          <button type="button" class="btn btn--secondary btn--sm" data-action="clear-search">Limpiar búsqueda</button>
        </div>`;
    } else {
      html = list.map(convItemHtml).join('');
    }

    refs.conversations.innerHTML = html;
    refs.conversations.scrollTop = scrollTop;
    if (focusedUserId) {
      refs.conversations
        .querySelector(`button[data-user-id="${CSS.escape(focusedUserId)}"]`)
        ?.focus({ preventScroll: true });
    }
  }

  /* ───────────────────────────── Render: chat ───────────────────────────── */

  function messagesRenderSignature(list) {
    return list
      .map((m) => `${m.id}:${m.readAt ? '1' : '0'}:${m.image?.fileName || ''}`)
      .join('|');
  }

  function messageImageHtml(message) {
    if (!message.image) return '';
    const cached = imageUrls.get(message.id);
    const name = message.image.fileName || 'Imagen adjunta';
    return `
      <button
        type="button"
        class="charlas-image-btn${cached ? ' is-loaded' : ''}"
        data-image-open="${message.id}"
        aria-label="Ampliar imagen ${escapeHtml(name)}"
        title="${escapeHtml(`${name} · ${formatBytes(message.image.size)}`)}"
      >
        <img
          class="charlas-msg-image"
          data-message-image="${message.id}"
          ${cached ? `src="${escapeHtml(cached)}"` : ''}
          alt="${escapeHtml(name)}"
          loading="lazy"
          draggable="false"
        />
        <span class="charlas-image-error">${icon('image', 18)}<span>No se pudo cargar la imagen</span></span>
      </button>`;
  }

  function messageHtml(message) {
    const time = formatTime(message.createdAt);
    const status = message.mine
      ? `<span class="charlas-msg-status${message.readAt ? ' is-read' : ''}">${
          message.readAt ? `${icon('check', 12)}Leído` : `${icon('check', 12)}Enviado`
        }</span>`
      : '';
    return `
      <div class="charlas-message ${message.mine ? 'charlas-message--mine' : 'charlas-message--theirs'}" data-message-id="${message.id}">
        <div class="charlas-bubble">
          ${messageImageHtml(message)}
          ${message.body ? `<p class="charlas-msg-text">${escapeHtml(message.body)}</p>` : ''}
          <div class="charlas-msg-meta">
            <time datetime="${escapeHtml(message.createdAt || '')}">${escapeHtml(time)}</time>
            ${status}
          </div>
        </div>
      </div>`;
  }

  function scrollMessagesToBottom() {
    refs.messages.scrollTop = refs.messages.scrollHeight;
  }

  function renderMessages({ forceBottom = false } = {}) {
    if (!refs.messages) return;

    if (loadingMessages && messages.length === 0) {
      messagesSignature = '';
      refs.messages.innerHTML = `
        <div class="charlas-thread-state">
          <span class="charlas-spinner" aria-hidden="true"></span>
          <span>Cargando mensajes…</span>
        </div>`;
      return;
    }

    if (messagesError && messages.length === 0) {
      messagesSignature = '';
      refs.messages.innerHTML = `
        <div class="charlas-thread-state charlas-thread-state--error" role="alert">
          <span class="charlas-list-state-icon">${icon('alertTriangle', 20)}</span>
          <strong>No se pudieron cargar los mensajes</strong>
          <span>${escapeHtml(messagesError)}</span>
          <button type="button" class="btn btn--secondary btn--sm" data-action="retry-messages">Reintentar</button>
        </div>`;
      return;
    }

    if (messages.length === 0) {
      messagesSignature = 'empty';
      refs.messages.innerHTML = `
        <div class="charlas-thread-state">
          <span class="charlas-thread-state-icon">${icon('sparkles', 22)}</span>
          <strong>Aún no hay mensajes</strong>
          <span>Escribe el primero para iniciar esta conversación.</span>
        </div>`;
      return;
    }

    const signature = `${selectedUserId}|${messagesRenderSignature(messages)}`;
    if (signature === messagesSignature) return;

    const nearBottom =
      refs.messages.scrollHeight - refs.messages.scrollTop - refs.messages.clientHeight < 90;
    messagesSignature = signature;

    let html = '';
    let lastDayKey = '';
    for (const message of messages) {
      const date = new Date(message.createdAt);
      const key = Number.isNaN(date.getTime())
        ? ''
        : `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
      if (key && key !== lastDayKey) {
        lastDayKey = key;
        html += `<div class="charlas-day-sep" role="separator"><span>${escapeHtml(dayLabel(message.createdAt))}</span></div>`;
      }
      html += messageHtml(message);
    }

    refs.messages.innerHTML = html;
    hydrateImages();
    if (forceBottom || nearBottom) scrollMessagesToBottom();
  }

  function renderChatHeader() {
    if (!refs.chat) return;
    const hasChat = Boolean(selectedUserId && counterpart);
    refs.empty.hidden = hasChat;
    refs.chat.hidden = !hasChat;
    refs.app.classList.toggle('is-chat-open', hasChat);

    if (!hasChat) {
      headerSignature = '';
      return;
    }

    const chip = chatChip(counterpart);
    const signature = JSON.stringify([
      counterpart.id,
      counterpart.displayName,
      counterpart.username,
      counterpart.companyName,
      counterpart.isPlatformAdmin,
      counterpart.active,
      counterpart.exists,
      counterpart.canSend,
    ]);
    if (signature === headerSignature) return;
    headerSignature = signature;

    refs.chatAvatar.textContent = initials(counterpart.displayName);
    refs.chatAvatar.style.setProperty('--avatar-hue', String((Number(counterpart.id) * 53) % 360));
    refs.chatName.textContent = counterpart.displayName;
    refs.chatChip.hidden = !chip.visible;
    refs.chatChip.textContent = chip.label;
    refs.chatMeta.textContent = conversationUserMeta(counterpart);
  }

  function updateComposerUi() {
    if (!refs.composer) return;
    const canSend = Boolean(selectedUserId && counterpart?.canSend);
    refs.composer.hidden = !selectedUserId || !canSend;
    refs.readonly.hidden = !selectedUserId || canSend;
    if (selectedUserId && !canSend) {
      refs.readonlyText.textContent = readOnlyMessage(counterpart);
    }

    const textLength = refs.input.value.length;
    const hasContent = refs.input.value.trim().length > 0 || Boolean(attachment);
    const busy = sending || !canSend;
    refs.input.disabled = busy;
    refs.attach.disabled = busy;
    refs.send.disabled = busy || !hasContent;
    refs.composer.classList.toggle('is-busy', sending);
    refs.input.maxLength = Number(limits.maxBodyLength) || FALLBACK_LIMITS.maxBodyLength;
    refs.hint.textContent = `Intro envía · Mayús+Intro salto de línea · Imágenes hasta ${formatBytes(
      limits.maxImageBytes || FALLBACK_LIMITS.maxImageBytes,
    )}`;

    const showCounter = textLength > 0;
    refs.counter.hidden = !showCounter;
    refs.counter.textContent = `${textLength}/${refs.input.maxLength}`;
    refs.counter.classList.toggle('is-near', textLength > refs.input.maxLength - 150);

    refs.composer.classList.toggle('has-attachment', Boolean(attachment));
    if (attachment) {
      refs.attachment.hidden = false;
      refs.attachmentThumb.src = attachment.dataUrl;
      refs.attachmentThumb.alt = attachment.fileName;
      refs.attachmentName.textContent = attachment.fileName;
      refs.attachmentSize.textContent = formatBytes(attachment.size);
    } else {
      refs.attachment.hidden = true;
      refs.attachmentThumb.removeAttribute('src');
    }
  }

  function updateSendState() {
    const canSend = Boolean(selectedUserId && counterpart?.canSend);
    const hasContent = refs.input.value.trim().length > 0 || Boolean(attachment);
    refs.send.disabled = sending || !canSend || !hasContent;
    const textLength = refs.input.value.length;
    const max = Number(limits.maxBodyLength) || FALLBACK_LIMITS.maxBodyLength;
    refs.counter.hidden = textLength === 0;
    refs.counter.textContent = `${textLength}/${max}`;
    refs.counter.classList.toggle('is-near', textLength > max - 150);
    refs.input.style.height = 'auto';
    refs.input.style.height = `${Math.min(refs.input.scrollHeight || 22, 132)}px`;
  }

  function setAttachment(next) {
    attachment = next;
    refs.file.value = '';
    updateComposerUi();
    if (refs.input && !refs.input.disabled) refs.input.focus({ preventScroll: true });
  }

  function resetComposer() {
    attachSeq += 1;
    refs.input.value = '';
    refs.input.style.height = 'auto';
    attachment = null;
    clearConversationError();
    updateComposerUi();
  }

  function clearMessagesDisplay() {
    messagesSignature = '';
    refs.messages.innerHTML = '';
  }

  /* ───────────────────────────── Carga de datos ───────────────────────────── */

  async function loadConversations({ silent = false } = {}) {
    if (destroyed) return;
    // Si ya hay una consulta en curso, esperamos su resultado en lugar de
    // devolver una lista todavía vacía (p. ej. al abrir desde una notificación).
    if (silent && loadingConversations) {
      if (conversationsLoad) await conversationsLoad;
      return;
    }
    const run = fetchConversations({ silent });
    conversationsLoad = run;
    await run;
  }

  async function fetchConversations({ silent = false } = {}) {
    if (destroyed) return;
    if (!silent) {
      loadingConversations = true;
      conversationsError = '';
      renderConversations();
    }
    try {
      const result = await api.charlasConversations();
      if (destroyed) return;
      conversations = Array.isArray(result?.conversations) ? result.conversations : [];
      if (result?.limits) limits = { ...limits, ...result.limits };
      conversationsError = '';
      sortConversations();
      loadingConversations = false;

      const selected = selectedConversation();
      if (selected) {
        const merged = { ...selected.user };
        if (JSON.stringify(merged) !== JSON.stringify(counterpart)) {
          counterpart = merged;
          renderChatHeader();
          updateComposerUi();
        }
      }
      renderConversations();
      renderChatHeader();
      updateComposerUi();
      if (selected) markReadIfEligible();
    } catch (error) {
      if (destroyed) return;
      loadingConversations = false;
      if (!silent || conversations.length === 0) {
        conversationsError =
          error?.message || 'No se pudo conectar con el servidor para cargar las conversaciones.';
        renderConversations();
      }
    }
  }

  async function loadMessages({ silent = false, initial = false } = {}) {
    if (destroyed || !selectedUserId) return;
    const userId = selectedUserId;
    const seq = ++messagesSeq;
    if (!silent) {
      loadingMessages = true;
      messagesError = '';
      if (initial) {
        messages = [];
        renderMessages();
      }
    }
    try {
      const result = await api.charlasMessages(userId, { limit: 100 });
      if (destroyed || seq !== messagesSeq || selectedUserId !== userId) return;
      const nextMessages = Array.isArray(result?.messages) ? result.messages : [];
      const counterpartChanged =
        JSON.stringify(result?.counterpart || null) !== JSON.stringify(counterpart);
      messages = nextMessages;
      if (result?.counterpart) counterpart = result.counterpart;
      if (result?.limits) limits = { ...limits, ...result.limits };
      loadingMessages = false;
      messagesError = '';
      renderChatHeader();
      renderMessages({ forceBottom: initial });
      updateComposerUi();
      if (counterpartChanged) updateComposerUi();
      markReadIfEligible();
    } catch (error) {
      if (destroyed || seq !== messagesSeq || selectedUserId !== userId) return;
      loadingMessages = false;
      if (!silent || messages.length === 0) {
        messagesError = error?.message || 'No se pudo conectar con el servidor para cargar los mensajes.';
        renderMessages();
      }
    }
  }

  async function selectConversation(rawUserId, { focusInput = true } = {}) {
    const userId = Number(rawUserId);
    if (!Number.isFinite(userId) || userId <= 0 || destroyed) return;
    if (selectedUserId === userId && counterpart) {
      markReadIfEligible();
      if (focusInput && !refs.input.disabled) refs.input.focus({ preventScroll: true });
      return;
    }

    if (selectedUserId && selectedUserId !== userId) {
      drafts.set(selectedUserId, { text: refs.input.value, attachment });
    }

    selectedUserId = userId;
    const conv = conversations.find((item) => item.user.id === userId);
    counterpart = conv ? { ...conv.user } : null;
    messages = [];
    messagesError = '';
    loadingMessages = false;
    clearConversationError();
    clearImageCache();
    clearMessagesDisplay();

    const draft = drafts.get(userId) || { text: '', attachment: null };
    attachment = draft.attachment || null;
    refs.input.value = draft.text || '';
    refs.input.style.height = 'auto';
    refs.file.value = '';

    renderConversations();
    renderChatHeader();
    updateComposerUi();
    renderMessages();

    if (!counterpart) {
      // Si el contacto aún no está en la lista (p. ej. desde una notificación),
      // recargamos conversaciones antes de pedir el historial.
      await loadConversations({ silent: true });
      const found = conversations.find((item) => item.user.id === userId);
      if (found) {
        counterpart = { ...found.user };
        renderChatHeader();
        updateComposerUi();
      }
    }

    if (focusInput && !refs.input.disabled) refs.input.focus({ preventScroll: true });
    await loadMessages({ initial: true });
  }

  function closeConversation() {
    if (!selectedUserId) return;
    drafts.set(selectedUserId, { text: refs.input.value, attachment });
    selectedUserId = null;
    counterpart = null;
    messages = [];
    messagesError = '';
    loadingMessages = false;
    messagesSeq += 1;
    clearImageCache();
    clearMessagesDisplay();
    clearConversationError();
    attachment = null;
    refs.input.value = '';
    renderChatHeader();
    renderConversations();
    const backButton = refs.conversations?.querySelector('button[data-user-id]');
    backButton?.focus({ preventScroll: true });
  }

  async function focusConversation(rawUserId) {
    const userId = Number(rawUserId);
    if (!Number.isFinite(userId) || userId <= 0 || destroyed) return;
    if (!conversations.some((item) => item.user.id === userId) && !conversationsError) {
      await loadConversations({ silent: true });
    }
    if (conversations.some((item) => item.user.id === userId)) {
      await selectConversation(userId);
    }
  }

  async function markReadIfEligible() {
    if (destroyed || !selectedUserId || !counterpart || !isForeground() || markingRead) return;
    const userId = selectedUserId;
    const conv = selectedConversation();
    const hasUnreadMessages = messages.some((m) => !m.mine && !m.readAt);
    const convUnread = Number(conv?.unreadCount || 0) > 0;
    if (!hasUnreadMessages && !convUnread) return;

    markingRead = true;
    try {
      await api.charlasMarkRead(userId);
      if (destroyed) return;
      const nowIso = new Date().toISOString();
      for (const message of messages) {
        if (!message.mine && !message.readAt) message.readAt = nowIso;
      }
      const current = selectedConversation();
      if (current) current.unreadCount = 0;
      renderConversations();
      refreshCharlasUnread({ notify: false });
    } catch {
      /* se reintentará en el siguiente refresco */
    } finally {
      markingRead = false;
    }
  }

  /* ───────────────────────────── Envío ───────────────────────────── */

  async function sendCurrentMessage() {
    if (destroyed || sending || !selectedUserId || !counterpart?.canSend) return;
    const recipientId = selectedUserId;
    const text = refs.input.value.trim();
    const pendingAttachment = attachment;

    if (!text && !pendingAttachment) {
      setConversationError('Escribe un mensaje o adjunta una imagen.');
      refs.input.focus();
      return;
    }
    if (text.length > (Number(limits.maxBodyLength) || FALLBACK_LIMITS.maxBodyLength)) {
      setConversationError(`El mensaje no puede superar los ${limits.maxBodyLength} caracteres.`);
      return;
    }

    clearConversationError();
    sending = true;
    updateComposerUi();
    try {
      const payload = { recipientId, body: text };
      if (pendingAttachment) {
        payload.image = { data: pendingAttachment.dataUrl, fileName: pendingAttachment.fileName };
      }
      const result = await api.sendCharlasMessage(payload);
      if (destroyed) return;

      drafts.delete(recipientId);
      if (selectedUserId === recipientId) {
        if (result?.message) messages = [...messages, result.message];
        resetComposer();
        renderMessages({ forceBottom: true });
      }

      if (result?.message) {
        const conv = conversations.find((item) => item.user.id === recipientId);
        if (conv) {
          conv.lastMessage = {
            id: result.message.id,
            senderId: result.message.senderId,
            mine: true,
            body: result.message.body || '',
            hasImage: Boolean(result.message.image),
            imageMime: result.message.image?.mimeType || null,
            createdAt: result.message.createdAt,
            readAt: null,
          };
          sortConversations();
          renderConversations();
        }
      }
      refreshCharlasUnread({ notify: false });
      refreshCharlasToday();
    } catch (error) {
      if (destroyed) return;
      if (error?.status !== 401) {
        setConversationError(error?.message || 'No se pudo enviar el mensaje. Inténtalo de nuevo.');
      }
      refs.input.focus();
    } finally {
      sending = false;
      if (!destroyed) {
        updateComposerUi();
        updateSendState();
        if (!refs.input.disabled) refs.input.focus({ preventScroll: true });
      }
    }
  }

  async function handleFileSelected() {
    const file = refs.file.files?.[0];
    refs.file.value = '';
    if (!file || destroyed) return;
    const maxBytes = Number(limits.maxImageBytes) || FALLBACK_LIMITS.maxImageBytes;
    const allowed = limits.imageMimeTypes || FALLBACK_LIMITS.imageMimeTypes;
    if (!allowed.includes(file.type)) {
      setConversationError('Formato de imagen no admitido. Usa JPEG, PNG, GIF o WebP.');
      return;
    }
    if (file.size <= 0) {
      setConversationError('La imagen seleccionada está vacía.');
      return;
    }
    if (file.size > maxBytes) {
      setConversationError(
        `La imagen no puede superar los ${formatBytes(maxBytes)}. La seleccionada pesa ${formatBytes(file.size)}.`,
      );
      return;
    }
    const seq = ++attachSeq;
    try {
      const dataUrl = await fileToDataUrl(file);
      if (destroyed || seq !== attachSeq) return;
      clearConversationError();
      setAttachment({
        dataUrl,
        fileName: file.name || 'imagen',
        size: file.size,
        type: file.type,
      });
    } catch (error) {
      if (destroyed || seq !== attachSeq) return;
      setConversationError(error?.message || 'No se pudo leer la imagen seleccionada.');
    }
  }

  /* ───────────────────────────── Eventos de la interfaz ───────────────────────────── */

  refs.conversations.addEventListener('click', (event) => {
    const retry = event.target.closest('[data-action="retry-conversations"]');
    if (retry) {
      loadConversations();
      return;
    }
    const clear = event.target.closest('[data-action="clear-search"]');
    if (clear) {
      searchQuery = '';
      refs.search.value = '';
      renderConversations();
      refs.search.focus();
      return;
    }
    const item = event.target.closest('button[data-user-id]');
    if (item) {
      selectConversation(Number(item.dataset.userId));
    }
  });

  refs.conversations.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...refs.conversations.querySelectorAll('button[data-user-id]')];
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement);
    if (index === -1) return;
    event.preventDefault();
    let next = index;
    if (event.key === 'ArrowDown') next = Math.min(index + 1, items.length - 1);
    else if (event.key === 'ArrowUp') next = Math.max(index - 1, 0);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    items[next].focus();
  });

  refs.search.addEventListener('input', () => {
    searchQuery = refs.search.value;
    renderConversations();
  });

  refs.refresh.addEventListener('click', async () => {
    refs.refresh.classList.add('is-spinning');
    await loadConversations({ silent: conversations.length > 0 });
    if (selectedUserId) await loadMessages({ silent: messages.length > 0 });
    setTimeout(() => refs.refresh.classList.remove('is-spinning'), 350);
  });

  refs.back.addEventListener('click', closeConversation);

  refs.messages.addEventListener('click', (event) => {
    const retry = event.target.closest('[data-action="retry-messages"]');
    if (retry) {
      loadMessages({ initial: true });
      return;
    }
    const imageButton = event.target.closest('[data-image-open]');
    if (imageButton) {
      openLightbox(Number(imageButton.dataset.imageOpen));
    }
  });

  refs.composer.addEventListener('submit', (event) => {
    event.preventDefault();
    sendCurrentMessage();
  });

  refs.input.addEventListener('input', () => {
    if (refs.composerError && !refs.composerError.hidden) clearConversationError();
    updateSendState();
  });

  refs.input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    sendCurrentMessage();
  });

  refs.attach.addEventListener('click', () => {
    if (!refs.attach.disabled) refs.file.click();
  });

  refs.file.addEventListener('change', handleFileSelected);

  refs.attachmentRemove.addEventListener('click', () => {
    if (sending) return;
    setAttachment(null);
  });

  refs.messages.addEventListener(
    'scroll',
    () => {
      /* el desplazamiento manual no interrumpe el sondeo */
    },
    { passive: true },
  );

  refs.lightboxClose.addEventListener('click', closeLightbox);
  refs.lightbox.addEventListener('click', (event) => {
    if (event.target === refs.lightbox) closeLightbox();
  });

  function onDocumentKeyDown(event) {
    if (event.key === 'Escape' && !refs.lightbox.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeLightbox();
    }
  }

  function onVisibilityChange() {
    if (destroyed) return;
    if (!document.hidden) {
      if (selectedUserId) {
        loadMessages({ silent: messages.length > 0 });
      }
      refreshCharlasUnread();
    }
  }

  function handleForegroundChange() {
    if (destroyed) return;
    const foreground = isForeground();
    if (foreground && !wasForeground) {
      markReadIfEligible();
      if (selectedUserId && messages.length === 0) loadMessages({ silent: false, initial: true });
    }
    wasForeground = foreground;
  }

  document.addEventListener('keydown', onDocumentKeyDown);
  document.addEventListener('visibilitychange', onVisibilityChange);

  const unsubscribers = [
    on('charlas:focus', ({ userId } = {}) => {
      if (userId) focusConversation(userId);
    }),
    on('windows:changed', handleForegroundChange),
    on('system:changed', () => {
      /* el indicador de conexión global ya informa; aquí solo evitamos errores */
    }),
  ];

  /* ───────────────────────────── Arranque y sondeo ───────────────────────────── */

  wasForeground = isForeground();
  updateComposerUi();
  renderChatHeader();
  renderConversations();
  loadConversations({ silent: false });

  pollTimer = setInterval(() => {
    if (destroyed || document.hidden || store.offline) return;
    loadConversations({ silent: true });
    if (selectedUserId) loadMessages({ silent: messages.length > 0 });
  }, POLL_INTERVAL_MS);

  return {
    destroy() {
      destroyed = true;
      clearInterval(pollTimer);
      closeLightbox();
      clearImageCache();
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      document.removeEventListener('keydown', onDocumentKeyDown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      drafts.clear();
      if (root) root.innerHTML = '';
    },
  };
}

export const charlasApp = {
  id: 'charlas',
  iconUrl: '/assets/icons/app-charlas.svg',
  mount: charlasMount,
};
