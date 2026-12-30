/**
 * Tareas: lista personal de tareas pendientes por usuario sobre SQL Server.
 *
 * Reglas:
 * - Cualquier usuario autenticado puede crear y gestionar sus propias tareas.
 * - Cada tarea tiene nombre, descripción opcional y fecha (AAAA-MM-DD).
 * - Solo el propietario puede verla o cambiar su estado (las ajenas responden 404).
 * - Las tareas pendientes se listan primero (por fecha) y las concluidas al final.
 */
import { getPool, sql } from './db.js';
import { NotFoundError, ValidationError } from './errors.js';

const TASK_SELECT = `
  SELECT t.id, t.user_id, t.title, t.description,
         CONVERT(char(10), t.due_date, 23) AS due_date,
         t.completed, t.completed_at, t.created_at, t.updated_at
  FROM dbo.tasks t
`;

const TASK_ORDER = `
  ORDER BY t.completed ASC,
           CASE WHEN t.completed = 0 THEN t.due_date END ASC,
           CASE WHEN t.completed = 1 THEN t.completed_at END DESC,
           t.id DESC
`;

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toPositiveId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new NotFoundError('La tarea indicada no existe.');
  }
  return id;
}

function mapTask(row) {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    title: row.title || '',
    description: row.description || '',
    dueDate: String(row.due_date || '').slice(0, 10),
    completed: Boolean(row.completed),
    completedAt: toIso(row.completed_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

async function loadTask(pool, userId, taskId) {
  const result = await pool
    .request()
    .input('id', sql.BigInt, taskId)
    .input('userId', sql.Int, userId)
    .query(`${TASK_SELECT} WHERE t.id = @id AND t.user_id = @userId;`);
  return result.recordset[0] || null;
}

/** Lista las tareas del usuario: pendientes por fecha y concluidas al final. */
export async function listTasks(actor) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, actor.id)
    .query(`${TASK_SELECT} WHERE t.user_id = @userId ${TASK_ORDER};`);
  const items = result.recordset.map(mapTask);
  const completed = items.filter((item) => item.completed).length;
  return {
    items,
    counts: { total: items.length, pending: items.length - completed, completed },
  };
}

/**
 * Resumen ligero para el indicador del Dock y el widget del escritorio:
 * pendientes, concluidas, cuántas están vencidas o vencen hoy y la lista de
 * tareas pendientes con fecha de hoy (en orden de registro descendente).
 */
export async function getTaskSummary(actor) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, actor.id)
    .query(`
      SELECT COUNT(*) AS total,
             COALESCE(SUM(CASE WHEN completed = 0 THEN 1 ELSE 0 END), 0) AS pending,
             COALESCE(SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END), 0) AS completed,
             COALESCE(SUM(CASE WHEN completed = 0 AND due_date < CONVERT(date, GETDATE()) THEN 1 ELSE 0 END), 0) AS overdue,
             COALESCE(SUM(CASE WHEN completed = 0 AND due_date = CONVERT(date, GETDATE()) THEN 1 ELSE 0 END), 0) AS due_today
      FROM dbo.tasks
      WHERE user_id = @userId;

      SELECT t.id, t.title, t.description,
             CONVERT(char(10), t.due_date, 23) AS due_date
      FROM dbo.tasks t
      WHERE t.user_id = @userId
        AND t.completed = 0
        AND t.due_date = CONVERT(date, GETDATE())
      ORDER BY t.id DESC;
    `);
  const row = result.recordsets[0]?.[0] || {};
  const todayRows = result.recordsets[1] || [];
  return {
    total: Number(row.total || 0),
    pending: Number(row.pending || 0),
    completed: Number(row.completed || 0),
    overdue: Number(row.overdue || 0),
    dueToday: Number(row.due_today || 0),
    today: todayRows.map((item) => ({
      id: Number(item.id),
      title: item.title || '',
      description: item.description || '',
      dueDate: String(item.due_date || '').slice(0, 10),
    })),
  };
}

/** Crea una tarea pendiente para el usuario. */
export async function createTask(actor, data) {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('userId', sql.Int, actor.id)
    .input('title', sql.NVarChar(140), data.title)
    .input('description', sql.NVarChar(1000), data.description || '')
    .input('dueDate', sql.VarChar(10), data.dueDate)
    .query(`
      INSERT INTO dbo.tasks (user_id, title, description, due_date)
      OUTPUT INSERTED.id
      VALUES (@userId, @title, @description, CONVERT(date, @dueDate, 23));
    `);
  const taskId = Number(result.recordset[0].id);
  const row = await loadTask(pool, actor.id, taskId);
  return { task: mapTask(row) };
}

/** Marca una tarea como concluida o pendiente de nuevo (solo su propietario). */
export async function updateTask(actor, rawTaskId, patch) {
  const taskId = toPositiveId(rawTaskId);
  if (typeof patch?.completed !== 'boolean') {
    throw new ValidationError('Indica si la tarea está concluida.', { field: 'completed' });
  }
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.BigInt, taskId)
    .input('userId', sql.Int, actor.id)
    .input('completed', sql.Bit, patch.completed ? 1 : 0)
    .query(`
      UPDATE dbo.tasks
      SET completed = @completed,
          completed_at = CASE WHEN @completed = 1 THEN SYSUTCDATETIME() ELSE NULL END,
          updated_at = SYSUTCDATETIME()
      OUTPUT INSERTED.id
      WHERE id = @id AND user_id = @userId;
    `);
  if (result.recordset.length === 0) {
    throw new NotFoundError('La tarea indicada no existe.');
  }
  const row = await loadTask(pool, actor.id, taskId);
  return { task: mapTask(row) };
}
