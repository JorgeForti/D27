/**
 * Noticias: publicaciones de la administración de plataforma sobre SQL Server.
 *
 * Reglas:
 * - Solo la administración de plataforma puede publicar (el resto solo lee).
 * - Cada noticia lleva título, mensaje y una imagen opcional de hasta 2 MB.
 * - Al publicar, en la misma transacción se inserta un mensaje automático en
 *   Charlas para cada usuario activo (la administración no se autoenvía).
 * - Cualquier usuario autenticado puede listar las noticias y ver sus imágenes.
 */
import { getPool, sql } from './db.js';
import { HttpError, NotFoundError } from './errors.js';
import {
  NEWS_BODY_MAX_LENGTH,
  NEWS_IMAGE_MAX_BYTES,
  NEWS_TITLE_MAX_LENGTH,
} from './validation.js';

const MAX_NEWS_PAGE = 200;

export const NEWS_LIMITS = Object.freeze({
  maxTitleLength: NEWS_TITLE_MAX_LENGTH,
  maxBodyLength: NEWS_BODY_MAX_LENGTH,
  maxImageBytes: NEWS_IMAGE_MAX_BYTES,
  imageMimeTypes: Object.freeze(['image/jpeg', 'image/png', 'image/gif', 'image/webp']),
});

const NEWS_SELECT = `
  SELECT n.id, n.author_id, n.author_name, n.title, n.body,
         n.image_mime, n.image_name, n.image_size,
         CASE WHEN n.image_data IS NULL THEN 0 ELSE 1 END AS has_image,
         n.created_at
  FROM dbo.news n
`;

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toPositiveId(raw, message = 'La noticia indicada no existe.') {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new NotFoundError(message);
  return id;
}

function mapNews(row) {
  const hasImage = Boolean(row.has_image);
  return {
    id: Number(row.id),
    authorId: Number(row.author_id),
    authorName: row.author_name || 'Administración de la plataforma',
    title: row.title || '',
    body: row.body || '',
    image: hasImage
      ? {
          url: `/api/noticias/${Number(row.id)}/image`,
          mimeType: row.image_mime || 'application/octet-stream',
          fileName: row.image_name || 'imagen',
          size: Number(row.image_size || 0),
        }
      : null,
    createdAt: toIso(row.created_at),
  };
}

/** Lista las noticias visibles para cualquier usuario autenticado (más recientes primero). */
export async function listNews(actor) {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT TOP (${MAX_NEWS_PAGE}) *
    FROM (${NEWS_SELECT}) recent
    ORDER BY recent.created_at DESC, recent.id DESC;
  `);
  return {
    items: result.recordset.map(mapNews),
    limits: NEWS_LIMITS,
    canPublish: Boolean(actor?.isPlatformAdmin),
  };
}

function buildAnnouncementBody(title, body) {
  const lines = [`Nueva noticia publicada: «${title}».`];
  const flat = String(body || '').replace(/\s+/g, ' ').trim();
  if (flat) {
    const excerpt = flat.length > 180 ? `${flat.slice(0, 180).trimEnd()}…` : flat;
    lines.push(excerpt);
  }
  lines.push('Ábrela en la aplicación Noticias.');
  return lines.join('\n');
}

/**
 * Publica una noticia y avisa por Charlas a todos los usuarios activos.
 * Todo ocurre en una única transacción: si falla el aviso, no se guarda la noticia.
 */
export async function publishNews(actor, data) {
  if (!actor?.isPlatformAdmin) {
    throw new HttpError(
      403,
      'Solo la administración de plataforma puede publicar noticias.',
      'FORBIDDEN',
    );
  }
  const image = data.image || null;
  const authorName = actor.displayName || 'Administración de la plataforma';
  const announcement = buildAnnouncementBody(data.title, data.body);

  const pool = await getPool();
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  let newsId;
  let notified = 0;
  try {
    const inserted = await new sql.Request(transaction)
      .input('authorId', sql.Int, actor.id)
      .input('authorName', sql.NVarChar(120), authorName)
      .input('title', sql.NVarChar(NEWS_TITLE_MAX_LENGTH), data.title)
      .input('body', sql.NVarChar(NEWS_BODY_MAX_LENGTH), data.body || '')
      .input('imageData', sql.VarBinary(sql.MAX), image ? image.data : null)
      .input('imageMime', sql.NVarChar(40), image ? image.mimeType : null)
      .input('imageName', sql.NVarChar(160), image ? image.fileName : null)
      .input('imageSize', sql.Int, image ? image.size : null)
      .query(`
        INSERT INTO dbo.news
          (author_id, author_name, title, body, image_data, image_mime, image_name, image_size)
        OUTPUT INSERTED.id
        VALUES
          (@authorId, @authorName, @title, @body, @imageData, @imageMime, @imageName, @imageSize);
      `);
    newsId = Number(inserted.recordset[0].id);

    // Aviso automático en Charlas, enviado como la propia administración.
    const broadcast = await new sql.Request(transaction)
      .input('senderId', sql.Int, actor.id)
      .input('senderName', sql.NVarChar(120), authorName)
      .input('messageBody', sql.NVarChar(2000), announcement)
      .query(`
        INSERT INTO dbo.charlas_messages
          (sender_id, recipient_id, sender_name, recipient_name, body)
        SELECT @senderId, u.id, @senderName, COALESCE(u.display_name, N'Usuario'), @messageBody
        FROM dbo.users u
        LEFT JOIN dbo.companies c ON c.id = u.company_id
        WHERE u.active = 1
          AND u.id <> @senderId
          AND (u.company_id IS NULL OR c.active = 1);
        SELECT @@ROWCOUNT AS notified;
      `);
    notified = Number(broadcast.recordset[0]?.notified || 0);

    await transaction.commit();
  } catch (error) {
    await transaction.rollback().catch(() => {});
    throw error;
  }

  const stored = await pool
    .request()
    .input('id', sql.BigInt, newsId)
    .query(`${NEWS_SELECT} WHERE n.id = @id;`);
  return { news: mapNews(stored.recordset[0]), notified };
}

/** Devuelve los bytes de la imagen de una noticia (accesible para cualquier sesión). */
export async function getNewsImage(actor, rawNewsId) {
  const newsId = toPositiveId(rawNewsId);
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.BigInt, newsId)
    .query(`
      SELECT id, image_data, image_mime, image_name, image_size
      FROM dbo.news
      WHERE id = @id;
    `);
  const row = result.recordset[0];
  if (!row) throw new NotFoundError('La noticia indicada no existe.');
  if (!row.image_data) throw new NotFoundError('La noticia no tiene imagen.');
  return {
    data: row.image_data,
    mimeType: row.image_mime || 'application/octet-stream',
    fileName: row.image_name || 'imagen',
    size: Number(row.image_size || row.image_data.length || 0),
  };
}
