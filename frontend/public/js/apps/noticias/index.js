/**
 * NOTICIAS — publicaciones de la administración de plataforma.
 *
 * Solo la administración de plataforma puede publicar (título, mensaje e
 * imagen opcional de hasta 2 MB). El resto de usuarios tiene una vista de
 * solo lectura. Cada publicación avisa automáticamente por Charlas a todos
 * los usuarios activos desde el backend.
 */
import { api } from '../../core/api.js';
import { store } from '../../core/store.js';
import { showToast } from '../../core/toast.js';
import { icon } from '../../core/icons.js';
import { escapeHtml } from '../../core/utils.js';

const POLL_INTERVAL_MS = 15000;
const FALLBACK_LIMITS = Object.freeze({
  maxTitleLength: 140,
  maxBodyLength: 4000,
  maxImageBytes: 2 * 1024 * 1024,
  imageMimeTypes: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
});

function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (value >= 1024 * 1024) {
    const mb = value / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  if (value >= 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${value} B`;
}

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const time = date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return `${day} · ${time}`;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });
}

function noticiasTemplate() {
  return `
    <div class="noticias-app">
      <header class="noticias-head">
        <div class="noticias-head-copy">
          <span class="noticias-head-icon">${icon('newspaper', 20)}</span>
          <div>
            <h2>Noticias</h2>
            <p>Publicaciones de la administración de la plataforma</p>
          </div>
        </div>
        <button type="button" class="icon-btn" data-action="refresh" aria-label="Actualizar noticias" title="Actualizar">
          ${icon('refresh', 16)}
        </button>
      </header>

      <div class="noticias-scroll" data-scroll>
        <section class="noticias-compose" data-compose aria-label="Publicar noticia" hidden>
          <div class="noticias-compose-head">
            <h3>Nueva noticia</h3>
            <span class="noticias-compose-note">${icon('bell', 12)} Al publicarla, todos los usuarios recibirán un aviso en Charlas.</span>
          </div>
          <form class="noticias-form" data-form novalidate>
            <label class="noticias-field">
              <span>Título</span>
              <input type="text" data-title maxlength="${FALLBACK_LIMITS.maxTitleLength}" placeholder="Titular de la noticia" autocomplete="off" />
            </label>
            <label class="noticias-field">
              <span>Mensaje</span>
              <textarea data-body rows="4" maxlength="${FALLBACK_LIMITS.maxBodyLength}" placeholder="Escribe el contenido de la noticia…"></textarea>
            </label>
            <div class="noticias-attach-row">
              <input type="file" data-file accept="image/png,image/jpeg,image/gif,image/webp" hidden />
              <button type="button" class="btn btn--secondary btn--sm" data-attach>
                ${icon('image', 15)} Adjuntar imagen
              </button>
              <span class="noticias-attach-hint" data-file-hint>Opcional · JPEG, PNG, GIF o WebP · máx. 2 MB</span>
            </div>
            <div class="noticias-attachment" data-attachment hidden>
              <img data-attachment-thumb alt="" />
              <div class="noticias-attachment-copy">
                <strong data-attachment-name></strong>
                <span data-attachment-size></span>
              </div>
              <button type="button" class="icon-btn" data-attachment-remove aria-label="Quitar imagen" title="Quitar imagen">
                ${icon('x', 14)}
              </button>
            </div>
            <p class="noticias-form-error" data-form-error role="alert" hidden></p>
            <div class="noticias-form-foot">
              <span class="noticias-counter" data-counter></span>
              <button type="submit" class="btn btn--primary" data-publish>
                ${icon('send', 15)} Publicar noticia
              </button>
            </div>
          </form>
        </section>

        <div class="noticias-readonly-note" data-readonly-note hidden>
          ${icon('lock', 14)}
          <span>Solo la administración de plataforma puede publicar noticias. Puedes leer todas las publicaciones.</span>
        </div>

        <div class="noticias-feed" data-feed aria-live="polite" aria-label="Lista de noticias"></div>
      </div>

      <div class="noticias-lightbox" data-lightbox hidden role="dialog" aria-modal="true" aria-label="Vista ampliada de la imagen">
        <button type="button" class="noticias-lightbox-close" data-lightbox-close aria-label="Cerrar imagen" title="Cerrar">
          ${icon('x', 18)}
        </button>
        <img data-lightbox-img alt="" />
        <p class="noticias-lightbox-caption" data-lightbox-caption></p>
      </div>
    </div>
  `;
}

function noticiasMount(ctx) {
  const root = ctx.root;
  root.innerHTML = noticiasTemplate();

  const refs = {
    app: root.querySelector('.noticias-app'),
    refresh: root.querySelector('[data-action="refresh"]'),
    scroll: root.querySelector('[data-scroll]'),
    compose: root.querySelector('[data-compose]'),
    form: root.querySelector('[data-form]'),
    title: root.querySelector('[data-title]'),
    body: root.querySelector('[data-body]'),
    file: root.querySelector('[data-file]'),
    attach: root.querySelector('[data-attach]'),
    fileHint: root.querySelector('[data-file-hint]'),
    attachment: root.querySelector('[data-attachment]'),
    attachmentThumb: root.querySelector('[data-attachment-thumb]'),
    attachmentName: root.querySelector('[data-attachment-name]'),
    attachmentSize: root.querySelector('[data-attachment-size]'),
    attachmentRemove: root.querySelector('[data-attachment-remove]'),
    formError: root.querySelector('[data-form-error]'),
    counter: root.querySelector('[data-counter]'),
    publish: root.querySelector('[data-publish]'),
    readonlyNote: root.querySelector('[data-readonly-note]'),
    feed: root.querySelector('[data-feed]'),
    lightbox: root.querySelector('[data-lightbox]'),
    lightboxImg: root.querySelector('[data-lightbox-img]'),
    lightboxCaption: root.querySelector('[data-lightbox-caption]'),
    lightboxClose: root.querySelector('[data-lightbox-close]'),
  };

  let destroyed = false;
  let items = [];
  let limits = { ...FALLBACK_LIMITS };
  let canPublish = Boolean(store.user?.isPlatformAdmin);
  let loading = true;
  let listError = '';
  let publishing = false;
  let attachment = null;
  let feedSignature = '';
  let loadSeq = 0;
  let attachSeq = 0;
  let pollTimer = null;
  let lightboxReturnFocus = null;

  const imageUrls = new Map();
  const imagePromises = new Map();
  let imageGeneration = 0;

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

  function markImageError(newsId) {
    root.querySelectorAll(`img[data-news-image="${newsId}"]`).forEach((img) => {
      img.closest('.noticias-image-btn')?.classList.add('is-error');
    });
  }

  function loadNewsImage(newsId) {
    const id = Number(newsId);
    if (!Number.isFinite(id) || id <= 0) return Promise.resolve(null);
    if (imageUrls.has(id)) return Promise.resolve(imageUrls.get(id));
    if (imagePromises.has(id)) return imagePromises.get(id);

    const generation = imageGeneration;
    const promise = api
      .noticiaImage(id)
      .then((blob) => {
        if (destroyed || generation !== imageGeneration) return null;
        const url = URL.createObjectURL(blob);
        imageUrls.set(id, url);
        imagePromises.delete(id);
        root.querySelectorAll(`img[data-news-image="${id}"]`).forEach((img) => {
          img.src = url;
          const button = img.closest('.noticias-image-btn');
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
    if (!refs.feed) return;
    refs.feed.querySelectorAll('img[data-news-image]').forEach((img) => {
      const id = Number(img.dataset.newsImage);
      if (!img.getAttribute('src')) loadNewsImage(id);
    });
  }

  async function openLightbox(newsId) {
    const item = items.find((entry) => entry.id === newsId);
    if (!item?.image) return;
    let url = imageUrls.get(newsId);
    if (!url) url = await loadNewsImage(newsId);
    if (!url || destroyed) return;
    lightboxReturnFocus = document.activeElement;
    refs.lightboxImg.src = url;
    refs.lightboxImg.alt = item.image.fileName || 'Imagen de la noticia';
    refs.lightboxCaption.textContent = `${item.title} · ${item.image.fileName || 'Imagen'} · ${formatBytes(item.image.size)}`;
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

  /* ───────────────────────────── Render: compositor ───────────────────────────── */

  function setFormError(message) {
    if (!refs.formError) return;
    refs.formError.textContent = message || '';
    refs.formError.hidden = !message;
  }

  function renderCompose() {
    if (!refs.compose) return;
    refs.compose.hidden = !canPublish;
    refs.readonlyNote.hidden = canPublish;
    refs.title.maxLength = Number(limits.maxTitleLength) || FALLBACK_LIMITS.maxTitleLength;
    refs.body.maxLength = Number(limits.maxBodyLength) || FALLBACK_LIMITS.maxBodyLength;
  }

  function setAttachment(next) {
    attachment = next || null;
    if (!refs.attachment) return;
    refs.attachment.hidden = !attachment;
    if (attachment) {
      refs.attachmentThumb.src = attachment.dataUrl;
      refs.attachmentThumb.alt = attachment.fileName || 'Imagen adjunta';
      refs.attachmentName.textContent = attachment.fileName || 'imagen';
      refs.attachmentSize.textContent = `${formatBytes(attachment.size)} · lista para publicar`;
    } else {
      refs.attachmentThumb.removeAttribute('src');
      refs.attachmentThumb.alt = '';
      refs.attachmentName.textContent = '';
      refs.attachmentSize.textContent = '';
    }
    updateFormUi();
  }

  function resetForm() {
    refs.form?.reset();
    refs.file.value = '';
    setFormError('');
    setAttachment(null);
    if (refs.counter) refs.counter.textContent = '';
    updateFormUi();
  }

  function updateFormUi() {
    if (!refs.form) return;
    const busy = publishing;
    const textLength = refs.body.value.length;
    const maxBody = Number(limits.maxBodyLength) || FALLBACK_LIMITS.maxBodyLength;
    refs.title.disabled = busy;
    refs.body.disabled = busy;
    refs.attach.disabled = busy;
    refs.publish.disabled = busy;
    refs.publish.classList.toggle('is-busy', busy);
    refs.form.classList.toggle('is-busy', busy);
    if (refs.counter) {
      refs.counter.textContent = textLength > 0 ? `${textLength} / ${maxBody}` : '';
    }
    refs.title.maxLength = Number(limits.maxTitleLength) || FALLBACK_LIMITS.maxTitleLength;
    refs.body.maxLength = maxBody;
    const maxBytes = Number(limits.maxImageBytes) || FALLBACK_LIMITS.maxImageBytes;
    if (refs.fileHint) {
      refs.fileHint.textContent = `Opcional · JPEG, PNG, GIF o WebP · máx. ${formatBytes(maxBytes)}`;
    }
    if (refs.file) {
      refs.file.accept = (limits.imageMimeTypes || FALLBACK_LIMITS.imageMimeTypes).join(',');
    }
  }

  /* ───────────────────────────── Render: feed ───────────────────────────── */

  function imageButtonHtml(item) {
    const cached = imageUrls.get(item.id);
    const name = item.image.fileName || 'Imagen de la noticia';
    return `
      <button
        type="button"
        class="noticias-image-btn${cached ? ' is-loaded' : ''}"
        data-news-image-open="${item.id}"
        aria-label="Ampliar imagen de la noticia «${escapeHtml(item.title)}»"
        title="${escapeHtml(`${name} · ${formatBytes(item.image.size)} · pulsa para ampliar`)}"
      >
        <img
          class="noticias-image"
          data-news-image="${item.id}"
          ${cached ? `src="${escapeHtml(cached)}"` : ''}
          alt="${escapeHtml(name)}"
          loading="lazy"
          draggable="false"
        />
        <span class="noticias-image-error">${icon('image', 18)}<span>No se pudo cargar la imagen</span></span>
      </button>`;
  }

  function newsCardHtml(item) {
    const date = formatDate(item.createdAt);
    return `
      <article class="noticias-card" data-news-id="${item.id}">
        <header class="noticias-card-head">
          <span class="noticias-card-avatar" aria-hidden="true">${icon('newspaper', 17)}</span>
          <div class="noticias-card-byline">
            <strong>${escapeHtml(item.authorName || 'Administración de la plataforma')}</strong>
            <span>${icon('clock', 12)}${escapeHtml(date)}</span>
          </div>
          <span class="noticias-chip">Noticia</span>
        </header>
        <h3 class="noticias-card-title">${escapeHtml(item.title)}</h3>
        ${item.body ? `<p class="noticias-card-body">${escapeHtml(item.body)}</p>` : ''}
        ${item.image ? imageButtonHtml(item) : ''}
      </article>`;
  }

  function renderFeed() {
    if (!refs.feed) return;
    const signature = JSON.stringify({
      loading,
      listError,
      items: items.map((item) => [
        item.id,
        item.title,
        item.body,
        item.authorName,
        item.createdAt,
        Boolean(item.image),
        item.image?.fileName || '',
        imageUrls.has(item.id),
      ]),
    });
    if (signature === feedSignature) return;

    const scrollTop = refs.scroll?.scrollTop || 0;
    feedSignature = signature;

    let html = '';
    if (loading && items.length === 0) {
      html = `
        <div class="noticias-state">
          <span class="noticias-spinner" aria-hidden="true"></span>
          <strong>Cargando noticias…</strong>
          <span>Consultando las publicaciones de la plataforma.</span>
        </div>`;
    } else if (listError && items.length === 0) {
      html = `
        <div class="noticias-state noticias-state--error" role="alert">
          <span class="noticias-state-icon">${icon('alertTriangle', 20)}</span>
          <strong>No se pudieron cargar las noticias</strong>
          <span>${escapeHtml(listError)}</span>
          <button type="button" class="btn btn--secondary btn--sm" data-action="retry">Reintentar</button>
        </div>`;
    } else if (items.length === 0) {
      html = `
        <div class="noticias-state">
          <span class="noticias-state-icon">${icon('newspaper', 22)}</span>
          <strong>Todavía no hay noticias</strong>
          <span>${
            canPublish
              ? 'Publica la primera noticia desde el formulario de arriba. Todos los usuarios recibirán un aviso en Charlas.'
              : 'Cuando la administración de plataforma publique una noticia, aparecerá aquí.'
          }</span>
        </div>`;
    } else {
      html = items.map(newsCardHtml).join('');
    }

    refs.feed.innerHTML = html;
    if (refs.scroll) refs.scroll.scrollTop = scrollTop;
  }

  /* ───────────────────────────── Carga y publicación ───────────────────────────── */

  async function loadNews({ silent = false } = {}) {
    const seq = ++loadSeq;
    if (!silent || items.length === 0) {
      loading = true;
      renderFeed();
    }
    try {
      const result = await api.noticiasList();
      if (destroyed || seq !== loadSeq) return;
      items = Array.isArray(result?.items) ? result.items : [];
      if (result?.limits) limits = { ...FALLBACK_LIMITS, ...result.limits };
      if (typeof result?.canPublish === 'boolean') canPublish = result.canPublish;
      listError = '';
      loading = false;
      renderCompose();
      updateFormUi();
      renderFeed();
      hydrateImages();
    } catch (error) {
      if (destroyed || seq !== loadSeq) return;
      loading = false;
      if (error?.status !== 401) {
        listError = error?.message || 'No se pudieron cargar las noticias.';
      }
      renderFeed();
    }
  }

  async function handlePublish(event) {
    event.preventDefault();
    if (publishing || destroyed || !canPublish) return;

    const title = refs.title.value.trim();
    const text = refs.body.value.trim();
    if (!title) {
      setFormError('Escribe un título para la noticia.');
      refs.title.focus();
      return;
    }
    if (!text && !attachment) {
      setFormError('Escribe el mensaje de la noticia o adjunta una imagen.');
      refs.body.focus();
      return;
    }

    publishing = true;
    setFormError('');
    updateFormUi();
    try {
      const payload = { title, body: text };
      if (attachment) payload.image = { data: attachment.dataUrl, fileName: attachment.fileName };
      const result = await api.publishNoticia(payload);
      if (destroyed) return;

      if (result?.news) {
        items = [result.news, ...items.filter((item) => item.id !== result.news.id)];
        renderFeed();
        hydrateImages();
        loadNews({ silent: true });
      }
      resetForm();
      const notified = Number(result?.notified || 0);
      showToast(
        notified > 0
          ? `Noticia publicada. Se avisó a ${notified} ${notified === 1 ? 'persona' : 'personas'} en Charlas.`
          : 'Noticia publicada.',
        { title: 'Noticias', kind: 'success', icon: 'newspaper' },
      );
      if (refs.scroll) refs.scroll.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      if (destroyed) return;
      if (error?.status !== 401) {
        setFormError(error?.message || 'No se pudo publicar la noticia. Inténtalo de nuevo.');
      }
    } finally {
      publishing = false;
      if (!destroyed) updateFormUi();
    }
  }

  async function handleFileSelected() {
    const file = refs.file.files?.[0];
    refs.file.value = '';
    if (!file || destroyed) return;
    const maxBytes = Number(limits.maxImageBytes) || FALLBACK_LIMITS.maxImageBytes;
    const allowed = limits.imageMimeTypes || FALLBACK_LIMITS.imageMimeTypes;
    if (!allowed.includes(file.type)) {
      setFormError('Formato de imagen no admitido. Usa JPEG, PNG, GIF o WebP.');
      return;
    }
    if (file.size <= 0) {
      setFormError('La imagen seleccionada está vacía.');
      return;
    }
    if (file.size > maxBytes) {
      setFormError(
        `La imagen no puede superar los ${formatBytes(maxBytes)}. La seleccionada pesa ${formatBytes(file.size)}.`,
      );
      return;
    }
    const seq = ++attachSeq;
    try {
      const dataUrl = await fileToDataUrl(file);
      if (destroyed || seq !== attachSeq) return;
      setFormError('');
      setAttachment({
        dataUrl,
        fileName: file.name || 'imagen',
        size: file.size,
        type: file.type,
      });
    } catch (error) {
      if (destroyed || seq !== attachSeq) return;
      setFormError(error?.message || 'No se pudo leer la imagen seleccionada.');
    }
  }

  /* ───────────────────────────── Eventos ───────────────────────────── */

  refs.refresh?.addEventListener('click', async () => {
    refs.refresh.classList.add('is-spinning');
    await loadNews({ silent: items.length > 0 });
    if (!destroyed) refs.refresh.classList.remove('is-spinning');
  });

  refs.feed?.addEventListener('click', (event) => {
    const retry = event.target.closest('[data-action="retry"]');
    if (retry) {
      loadNews();
      return;
    }
    const open = event.target.closest('[data-news-image-open]');
    if (open) openLightbox(Number(open.dataset.newsImageOpen));
  });

  refs.form?.addEventListener('submit', handlePublish);
  refs.title?.addEventListener('input', () => setFormError(''));
  refs.body?.addEventListener('input', () => {
    setFormError('');
    updateFormUi();
  });
  refs.attach?.addEventListener('click', () => refs.file?.click());
  refs.file?.addEventListener('change', handleFileSelected);
  refs.attachmentRemove?.addEventListener('click', () => {
    attachSeq += 1;
    setFormError('');
    setAttachment(null);
    refs.attach?.focus({ preventScroll: true });
  });

  refs.lightboxClose?.addEventListener('click', closeLightbox);
  refs.lightbox?.addEventListener('click', (event) => {
    if (event.target === refs.lightbox) closeLightbox();
  });

  const onDocumentKeyDown = (event) => {
    if (event.key === 'Escape') closeLightbox();
  };
  document.addEventListener('keydown', onDocumentKeyDown);

  const onVisibilityChange = () => {
    if (destroyed || document.hidden || store.offline) return;
    if (items.length > 0) loadNews({ silent: true });
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  /* ───────────────────────────── Arranque ───────────────────────────── */

  renderCompose();
  updateFormUi();
  renderFeed();
  loadNews();

  pollTimer = setInterval(() => {
    if (destroyed || document.hidden || store.offline) return;
    loadNews({ silent: true });
  }, POLL_INTERVAL_MS);

  return {
    destroy() {
      destroyed = true;
      clearInterval(pollTimer);
      closeLightbox();
      clearImageCache();
      document.removeEventListener('keydown', onDocumentKeyDown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (root) root.innerHTML = '';
    },
  };
}

export const noticiasApp = {
  id: 'noticias',
  iconUrl: '/assets/icons/app-noticias.svg',
  mount: noticiasMount,
};
