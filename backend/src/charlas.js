/**
 * Charlas: mensajería interna directa 1:1 sobre SQL Server.
 *
 * Reglas de contacto:
 * - Cualquier usuario puede escribir a las personas de su misma empresa.
 * - Cualquier usuario puede escribir a la administración de plataforma.
 * - La administración de plataforma puede escribir a cualquier usuario activo
 *   de la plataforma, sin importar su empresa.
 * - No se puede escribir a uno mismo, ni a cuentas inactivas o inexistentes.
 * - No existe borrado de mensajes ni bloqueo de usuarios.
 */
import { getPool, sql } from './db.js';
import { HttpError, NotFoundError, ValidationError } from './errors.js';
import { CHARLA_BODY_MAX_LENGTH, CHARLA_IMAGE_MAX_BYTES } from './validation.js';

const MAX_MESSAGE_PAGE = 200;
const DEFAULT_MESSAGE_PAGE = 100;

export const CHARLA_LIMITS = Object.freeze({
  maxBodyLength: CHARLA_BODY_MAX_LENGTH,
  maxImageBytes: CHARLA_IMAGE_MAX_BYTES,
  imageMimeTypes: Object.freeze(['image/jpeg', 'image/png', 'image/gif', 'image/webp']),
});

const CONTACT_SELECT = `
  SELECT u.id, u.username, u.display_name, u.is_admin, u.active, u.company_id,
         c.name AS company_name, c.active AS company_active
  FROM dbo.users u
  LEFT JOIN dbo.companies c ON c.id = u.company_id
`;

const MESSAGE_SELECT = `
  SELECT m.id, m.sender_id, m.recipient_id,
         COALESCE(su.display_name, m.sender_name, N'') AS sender_name,
         COALESCE(ru.display_name, m.recipient_name, N'') AS recipient_name,
         m.body, m.image_mime, m.image_name, m.image_size,
         CASE WHEN m.image_data IS NULL THEN 0 ELSE 1 END AS has_image,
         m.created_at, m.read_at
  FROM dbo.charlas_messages m
  LEFT JOIN dbo.users su ON su.id = m.sender_id
  LEFT JOIN dbo.users ru ON ru.id = m.recipient_id
`;

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toPositiveId(raw, message = 'La persona indicada no existe.') {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new NotFoundError(message);
  return id;
}

function mapContactRow(row) {
  const companyId = row.company_id ?? null;
  const isAdmin = Boolean(row.is_admin);
  return {
    id: Number(row.id),
    username: row.username || '',
    displayName: row.display_name || 'Usuario',
    isAdmin,
    active: Boolean(row.active),
    companyId,
    companyName: row.company_name || null,
    companyActive: companyId === null ? null : Boolean(row.company_active),
    isPlatformAdmin: isAdmin && companyId === null,
    exists: true,
  };
}

function targetAvailable(target) {
  if (!target || !target.active) return false;
  if (target.companyId !== null) return target.companyActive !== false;
  return target.isPlatformAdmin;
}

function canMessageTarget(actor, target) {
  if (!actor || !target || actor.id === target.id) return false;
  if (!targetAvailable(target)) return false;
  if (actor.isPlatformAdmin) return true;
  if (target.isPlatformAdmin) return true;
  return target.companyId !== null && target.companyId === actor.companyId;
}

function publicContact(target, canSend) {
  return {
    id: target.id,
    username: target.exists === false ? '' : target.username,
    displayName: target.displayName,
    companyId: target.companyId ?? null,
    companyName: target.companyName || null,
    isPlatformAdmin: Boolean(target.isPlatformAdmin),
    active: Boolean(target.active),
    exists: target.exists !== false,
    canSend: Boolean(canSend),
  };
}

function mapMessage(row, actorId) {
  const mine = Number(row.sender_id) === actorId;
  const hasImage = Boolean(row.has_image);
  return {
    id: Number(row.id),
    senderId: Number(row.sender_id),
    recipientId: Number(row.recipient_id),
    senderName: row.sender_name || 'Usuario',
    recipientName: row.recipient_name || 'Usuario',
    body: row.body || '',
    mine,
    image: hasImage
      ? {
          url: `/api/charlas/messages/${Number(row.id)}/image`,
          mimeType: row.image_mime || 'application/octet-stream',
          fileName: row.image_name || 'imagen',
          size: Number(row.image_size || 0),
        }
      : null,
    createdAt: toIso(row.created_at),
    readAt: toIso(row.read_at),
  };
}

async function loadUserRow(rawId) {
  const id = toPositiveId(rawId);
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, id)
    .query(`${CONTACT_SELECT} WHERE u.id = @id;`);
  return result.recordset[0] || null;
}

async function hasHistoryBetween(actorId, counterpartId) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('me', sql.Int, actorId)
    .input('other', sql.Int, counterpartId)
    .query(`
      SELECT TOP (1) 1 AS found
      FROM dbo.charlas_messages
      WHERE (sender_id = @me AND recipient_id = @other)
         OR (sender_id = @other AND recipient_id = @me);
    `);
  return Boolean(result.recordset[0]);
}

/** Obtiene el destinatario y comprueba que el actor tenga permitido escribirle. */
async function resolveSendTarget(actor, rawRecipientId) {
  const recipientId = toPositiveId(
    Number.isInteger(Number(rawRecipientId)) ? rawRecipientId : NaN,
    'Selecciona una persona válida para enviar el mensaje.',
  );
  if (recipientId === actor.id) {
    throw new ValidationError('No puedes enviarte mensajes a ti mismo.', { field: 'recipientId' });
  }
  const row = await loadUserRow(recipientId);
  if (!row) {
    throw new NotFoundError('La persona seleccionada ya no existe.');
  }
  const target = mapContactRow(row);
  if (!targetAvailable(target)) {
    throw new ValidationError('La persona seleccionada no está activa en este momento.', {
      field: 'recipientId',
    });
  }
  if (!canMessageTarget(actor, target)) {
    throw new HttpError(
      403,
      'No puedes enviar mensajes a personas de otra empresa. Solo puedes hablar con tu empresa y con la administración de la plataforma.',
      'CHARLA_FORBIDDEN',
    );
  }
  return target;
}

async function unreadTotalFor(userId) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('me', sql.Int, userId)
    .query('SELECT COUNT(*) AS total FROM dbo.charlas_messages WHERE recipient_id = @me AND read_at IS NULL;');
  return Number(result.recordset[0]?.total || 0);
}

/**
 * Lista de conversaciones/contactos disponibles para el usuario, con el último
 * mensaje y los mensajes sin leer de cada persona.
 */
export async function listConversations(actor) {
  const pool = await getPool();

  const [usersResult, latestResult, unreadResult] = await Promise.all([
    pool
      .request()
      .input('me', sql.Int, actor.id)
      .query(`${CONTACT_SELECT} WHERE u.id <> @me ORDER BY u.display_name ASC, u.id ASC;`),
    pool.request().input('me', sql.Int, actor.id).query(`
      WITH pairs AS (
        SELECT m.id, m.sender_id, m.recipient_id,
               CASE WHEN m.sender_id = @me THEN m.recipient_id ELSE m.sender_id END AS counterpart_id,
               m.sender_name, m.recipient_name, m.body, m.image_mime, m.image_name, m.image_size,
               CASE WHEN m.image_data IS NULL THEN 0 ELSE 1 END AS has_image,
               m.created_at, m.read_at
        FROM dbo.charlas_messages m
        WHERE m.sender_id = @me OR m.recipient_id = @me
      ),
      ranked AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY counterpart_id ORDER BY created_at DESC, id DESC) AS rn
        FROM pairs
      )
      SELECT * FROM ranked WHERE rn = 1;
    `),
    pool
      .request()
      .input('me', sql.Int, actor.id)
      .query(`
        SELECT sender_id, COUNT(*) AS unread_count
        FROM dbo.charlas_messages
        WHERE recipient_id = @me AND read_at IS NULL
        GROUP BY sender_id;
      `),
  ]);

  const allUsers = new Map();
  for (const row of usersResult.recordset) {
    const contact = mapContactRow(row);
    allUsers.set(contact.id, contact);
  }

  const latestByUser = new Map();
  for (const row of latestResult.recordset) {
    latestByUser.set(Number(row.counterpart_id), row);
  }

  const unreadByUser = new Map();
  for (const row of unreadResult.recordset) {
    unreadByUser.set(Number(row.sender_id), Number(row.unread_count || 0));
  }

  const entries = new Map();

  // Contactos disponibles para iniciar una conversación.
  for (const contact of allUsers.values()) {
    if (!canMessageTarget(actor, contact)) continue;
    entries.set(contact.id, {
      user: publicContact(contact, true),
      unreadCount: 0,
      lastMessage: null,
    });
  }

  // Conversaciones con historial (incluye cuentas desactivadas o eliminadas).
  for (const [counterpartId, row] of latestByUser.entries()) {
    if (!entries.has(counterpartId)) {
      const existing = allUsers.get(counterpartId);
      if (existing) {
        entries.set(counterpartId, {
          user: publicContact(existing, canMessageTarget(actor, existing)),
          unreadCount: 0,
          lastMessage: null,
        });
      } else {
        const deletedName =
          Number(row.sender_id) === counterpartId
            ? row.sender_name || 'Usuario eliminado'
            : row.recipient_name || 'Usuario eliminado';
        entries.set(counterpartId, {
          user: {
            id: counterpartId,
            username: '',
            displayName: deletedName,
            companyId: null,
            companyName: null,
            isPlatformAdmin: false,
            active: false,
            exists: false,
            canSend: false,
          },
          unreadCount: 0,
          lastMessage: null,
        });
      }
    }
    const entry = entries.get(counterpartId);
    entry.unreadCount = unreadByUser.get(counterpartId) || 0;
    const mine = Number(row.sender_id) === actor.id;
    entry.lastMessage = {
      id: Number(row.id),
      senderId: Number(row.sender_id),
      mine,
      body: row.body || '',
      hasImage: Boolean(row.has_image),
      imageMime: row.image_mime || null,
      createdAt: toIso(row.created_at),
      readAt: toIso(row.read_at),
    };
  }

  const conversations = [...entries.values()].sort((a, b) => {
    const aTime = a.lastMessage?.createdAt || '';
    const bTime = b.lastMessage?.createdAt || '';
    if (aTime && bTime && aTime !== bTime) return bTime.localeCompare(aTime);
    if (aTime && !bTime) return -1;
    if (!aTime && bTime) return 1;
    return a.user.displayName.localeCompare(b.user.displayName, 'es', { sensitivity: 'base' });
  });

  const totalUnread = conversations.reduce((sum, item) => sum + item.unreadCount, 0);
  return { conversations, totalUnread, limits: CHARLA_LIMITS };
}

/** Resumen ligero para el indicador de no leídos del Dock y notificaciones. */
export async function getUnreadSummary(actor) {
  const pool = await getPool();
  const result = await pool.request().input('me', sql.Int, actor.id).query(`
    SELECT g.sender_id AS user_id, g.unread_count, m.id AS message_id, m.body,
           CASE WHEN m.image_data IS NULL THEN 0 ELSE 1 END AS has_image,
           m.created_at,
           COALESCE(su.display_name, m.sender_name, N'Usuario') AS sender_name
    FROM (
      SELECT sender_id, COUNT(*) AS unread_count, MAX(id) AS last_id
      FROM dbo.charlas_messages
      WHERE recipient_id = @me AND read_at IS NULL
      GROUP BY sender_id
    ) g
    JOIN dbo.charlas_messages m ON m.id = g.last_id
    LEFT JOIN dbo.users su ON su.id = g.sender_id
    ORDER BY m.created_at DESC, m.id DESC;
  `);
  const items = result.recordset.map((row) => ({
    userId: Number(row.user_id),
    senderName: row.sender_name || 'Usuario',
    unreadCount: Number(row.unread_count || 0),
    latestMessage: {
      id: Number(row.message_id),
      body: row.body || '',
      hasImage: Boolean(row.has_image),
      createdAt: toIso(row.created_at),
    },
  }));
  const totalUnread = items.reduce((sum, item) => sum + item.unreadCount, 0);
  return { totalUnread, items };
}

const DAILY_MESSAGE_LIMIT = 100;

function parseDayBound(raw, field) {
  if (raw === undefined || raw === null || raw === '') return null;
  const date = new Date(String(raw));
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError('El rango de fechas de los mensajes no es válido.', { field });
  }
  return date;
}

/**
 * Mensajes del día del usuario (enviados y recibidos) para el widget del
 * escritorio. El frontend envía `from`/`to` con los límites de su día local;
 * si faltan, se usa el día UTC en curso. Devuelve los más recientes primero.
 */
export async function getTodayMessages(actor, { from, to } = {}) {
  const now = new Date();
  const defaultStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const defaultEnd = new Date(defaultStart.getTime() + 24 * 60 * 60 * 1000);
  const start = parseDayBound(from, 'from') || defaultStart;
  const end = parseDayBound(to, 'to') || defaultEnd;
  if (start >= end) {
    throw new ValidationError('El rango de fechas de los mensajes no es válido.', { field: 'from' });
  }

  const pool = await getPool();
  const result = await pool
    .request()
    .input('me', sql.Int, actor.id)
    .input('from', sql.DateTime2(3), start)
    .input('to', sql.DateTime2(3), end)
    .query(`
      SELECT TOP (${DAILY_MESSAGE_LIMIT})
             m.id, m.sender_id, m.recipient_id,
             COALESCE(su.display_name, m.sender_name, N'') AS sender_name,
             COALESCE(ru.display_name, m.recipient_name, N'') AS recipient_name,
             m.body, m.image_mime, m.image_name, m.image_size,
             CASE WHEN m.image_data IS NULL THEN 0 ELSE 1 END AS has_image,
             m.created_at, m.read_at,
             COUNT(*) OVER() AS total_count
      FROM dbo.charlas_messages m
      LEFT JOIN dbo.users su ON su.id = m.sender_id
      LEFT JOIN dbo.users ru ON ru.id = m.recipient_id
      WHERE (m.sender_id = @me OR m.recipient_id = @me)
        AND m.created_at >= @from AND m.created_at < @to
      ORDER BY m.created_at DESC, m.id DESC;
    `);

  const items = result.recordset.map((row) => {
    const message = mapMessage(row, actor.id);
    return {
      ...message,
      hasImage: Boolean(message.image),
      counterpartId: message.mine ? message.recipientId : message.senderId,
      counterpartName: message.mine ? message.recipientName : message.senderName,
    };
  });
  return {
    items,
    total: Number(result.recordset[0]?.total_count || 0),
    date: start.toISOString().slice(0, 10),
  };
}

/** Historial de mensajes entre el usuario y una persona concreta. */
export async function listMessages(actor, rawCounterpartId, { afterId, limit } = {}) {
  const counterpartId = toPositiveId(rawCounterpartId, 'La persona indicada no existe.');
  if (counterpartId === actor.id) {
    throw new ValidationError('No puedes abrir una conversación contigo mismo.');
  }

  const row = await loadUserRow(counterpartId);
  const existing = row ? mapContactRow(row) : null;
  const allowed = existing && canMessageTarget(actor, existing);
  if (!allowed && !(await hasHistoryBetween(actor.id, counterpartId))) {
    if (!existing) throw new NotFoundError('La persona indicada no existe.');
    throw new HttpError(403, 'No tienes acceso a esta conversación.', 'CHARLA_FORBIDDEN');
  }

  let pageSize = Number(limit);
  if (!Number.isInteger(pageSize) || pageSize <= 0) pageSize = DEFAULT_MESSAGE_PAGE;
  pageSize = Math.min(pageSize, MAX_MESSAGE_PAGE);

  let after = null;
  if (afterId !== undefined && afterId !== null && afterId !== '') {
    after = Number(afterId);
    if (!Number.isInteger(after) || after < 0) {
      throw new ValidationError('El identificador de mensaje no es válido.', { field: 'afterId' });
    }
  }

  const pool = await getPool();
  const request = pool
    .request()
    .input('me', sql.Int, actor.id)
    .input('other', sql.Int, counterpartId)
    .input('limit', sql.Int, pageSize);
  let rows;
  if (after !== null) {
    request.input('afterId', sql.BigInt, after);
    const result = await request.query(`
      SELECT TOP (@limit) *
      FROM (${MESSAGE_SELECT} WHERE (m.sender_id = @me AND m.recipient_id = @other)
                                  OR (m.sender_id = @other AND m.recipient_id = @me)) recent
      WHERE recent.id > @afterId
      ORDER BY recent.id ASC;
    `);
    rows = result.recordset;
  } else {
    const result = await request.query(`
      SELECT TOP (@limit) *
      FROM (${MESSAGE_SELECT} WHERE (m.sender_id = @me AND m.recipient_id = @other)
                                  OR (m.sender_id = @other AND m.recipient_id = @me)) recent
      ORDER BY recent.id DESC;
    `);
    rows = result.recordset.reverse();
  }

  let counterpart;
  if (existing) {
    counterpart = publicContact(existing, canMessageTarget(actor, existing));
  } else {
    // Cuenta eliminada: recuperar el nombre desde la instantánea del historial.
    const snapshot = await pool
      .request()
      .input('me', sql.Int, actor.id)
      .input('other', sql.Int, counterpartId)
      .query(`
        SELECT TOP (1)
          CASE WHEN sender_id = @other THEN sender_name ELSE recipient_name END AS display_name
        FROM dbo.charlas_messages
        WHERE (sender_id = @me AND recipient_id = @other)
           OR (sender_id = @other AND recipient_id = @me)
        ORDER BY id DESC;
      `);
    counterpart = {
      id: counterpartId,
      username: '',
      displayName: snapshot.recordset[0]?.display_name || 'Usuario eliminado',
      companyId: null,
      companyName: null,
      isPlatformAdmin: false,
      active: false,
      exists: false,
      canSend: false,
    };
  }

  return {
    counterpart,
    messages: rows.map((item) => mapMessage(item, actor.id)),
    totalUnread: await unreadTotalFor(actor.id),
    limits: CHARLA_LIMITS,
  };
}

/** Envía un mensaje de texto y/o una imagen. No existe API de borrado. */
export async function sendMessage(actor, data) {
  const target = await resolveSendTarget(actor, data.recipientId);
  const image = data.image || null;
  const pool = await getPool();
  const result = await pool
    .request()
    .input('senderId', sql.Int, actor.id)
    .input('recipientId', sql.Int, target.id)
    .input('senderName', sql.NVarChar(120), actor.displayName || 'Usuario')
    .input('recipientName', sql.NVarChar(120), target.displayName || 'Usuario')
    .input('body', sql.NVarChar(2000), data.body || '')
    .input('imageData', sql.VarBinary(sql.MAX), image ? image.data : null)
    .input('imageMime', sql.NVarChar(40), image ? image.mimeType : null)
    .input('imageName', sql.NVarChar(160), image ? image.fileName : null)
    .input('imageSize', sql.Int, image ? image.size : null)
    .query(`
      INSERT INTO dbo.charlas_messages
        (sender_id, recipient_id, sender_name, recipient_name, body,
         image_data, image_mime, image_name, image_size)
      OUTPUT INSERTED.id
      VALUES
        (@senderId, @recipientId, @senderName, @recipientName, @body,
         @imageData, @imageMime, @imageName, @imageSize);
    `);

  const messageId = Number(result.recordset[0].id);
  const inserted = await pool
    .request()
    .input('id', sql.BigInt, messageId)
    .query(`${MESSAGE_SELECT} WHERE m.id = @id;`);
  const message = mapMessage(inserted.recordset[0], actor.id);
  return { message, recipient: publicContact(target, true) };
}

/** Marca como leídos los mensajes recibidos de una persona. */
export async function markConversationRead(actor, rawCounterpartId) {
  const counterpartId = toPositiveId(rawCounterpartId, 'La persona indicada no existe.');
  const pool = await getPool();
  const result = await pool
    .request()
    .input('me', sql.Int, actor.id)
    .input('other', sql.Int, counterpartId)
    .query(`
      UPDATE dbo.charlas_messages
      SET read_at = SYSUTCDATETIME()
      WHERE recipient_id = @me AND sender_id = @other AND read_at IS NULL;
      SELECT @@ROWCOUNT AS updated;
    `);
  const read = Number(result.recordset[0]?.updated || 0);
  return { read, totalUnread: await unreadTotalFor(actor.id) };
}

/** Devuelve los bytes de la imagen de un mensaje si el actor participa en él. */
export async function getMessageImage(actor, rawMessageId) {
  const messageId = toPositiveId(rawMessageId, 'La imagen indicada no existe.');
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.BigInt, messageId)
    .query(`
      SELECT id, sender_id, recipient_id, image_data, image_mime, image_name, image_size
      FROM dbo.charlas_messages
      WHERE id = @id;
    `);
  const row = result.recordset[0];
  const senderId = Number(row?.sender_id);
  const recipientId = Number(row?.recipient_id);
  if (!row || (senderId !== actor.id && recipientId !== actor.id)) {
    throw new NotFoundError('La imagen indicada no existe.');
  }
  if (!row.image_data) {
    throw new NotFoundError('El mensaje no tiene imagen.');
  }
  return {
    data: row.image_data,
    mimeType: row.image_mime || 'application/octet-stream',
    fileName: row.image_name || 'imagen',
    size: Number(row.image_size || row.image_data.length || 0),
  };
}
