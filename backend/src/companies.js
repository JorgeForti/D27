/**
 * Repositorio de empresas (plataforma multiempresa) sobre SQL Server.
 *
 * Al registrar una empresa se crea, en la misma transacción, su cuenta
 * administradora inicial con todos los accesos activos del catálogo
 * (`dbo.permissions`). Si falla la creación del administrador (por ejemplo,
 * porque el usuario ya existe), la empresa tampoco se guarda.
 */
import { getPool, sql } from './db.js';
import { HttpError } from './errors.js';
import { listPermissionIds } from './permissions.js';
import { hashPassword } from './security.js';
import { getUser } from './users.js';

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapCompany(row) {
  return {
    id: row.id,
    name: row.name,
    reference: row.reference,
    address: row.address,
    city: row.city,
    region: row.region || '',
    country: row.country || '',
    website: row.website || '',
    phone: row.phone,
    email: row.email,
    taxId: row.tax_id,
    generalInfo: row.general_info,
    active: Boolean(row.active),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    userCount: row.user_count !== undefined ? Number(row.user_count) : undefined,
    adminCount: row.admin_count !== undefined ? Number(row.admin_count) : undefined,
  };
}

function translateCompanySqlError(error) {
  if (error?.name === 'HttpError' || typeof error?.status === 'number') return error;
  if (error?.number === 2627 || error?.number === 2601) {
    const message = String(error.message || '');
    if (message.includes('UQ_companies_reference')) {
      return new HttpError(409, 'Ya existe una empresa registrada con esa referencia.', 'COMPANY_REFERENCE_TAKEN');
    }
    if (message.includes('UQ_companies_tax_id')) {
      return new HttpError(409, 'Ya existe una empresa registrada con esa identificación fiscal.', 'COMPANY_TAX_ID_TAKEN');
    }
    if (message.includes('UQ_users_username')) {
      return new HttpError(409, 'Ya existe un usuario con ese nombre de usuario.', 'USERNAME_TAKEN');
    }
    return new HttpError(409, 'Ya existe un registro con esos datos.', 'COMPANY_CONFLICT');
  }
  return error;
}

/** Lista todas las empresas con el número de usuarios y administradores activos. */
export async function listCompanies() {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT c.*,
      (SELECT COUNT(*) FROM dbo.users u WHERE u.company_id = c.id) AS user_count,
      (SELECT COUNT(*) FROM dbo.users u WHERE u.company_id = c.id AND u.is_admin = 1 AND u.active = 1) AS admin_count
    FROM dbo.companies c
    ORDER BY c.name ASC, c.id ASC;
  `);
  return result.recordset.map(mapCompany);
}

export async function getCompany(id) {
  const companyId = Number(id);
  if (!Number.isInteger(companyId) || companyId <= 0) {
    throw new HttpError(404, 'La empresa indicada no existe.', 'NOT_FOUND');
  }
  const pool = await getPool();
  const result = await pool.request().input('id', sql.Int, companyId).query(`
    SELECT c.*,
      (SELECT COUNT(*) FROM dbo.users u WHERE u.company_id = c.id) AS user_count,
      (SELECT COUNT(*) FROM dbo.users u WHERE u.company_id = c.id AND u.is_admin = 1 AND u.active = 1) AS admin_count
    FROM dbo.companies c
    WHERE c.id = @id;
  `);
  const row = result.recordset[0];
  if (!row) throw new HttpError(404, 'La empresa indicada no existe.', 'NOT_FOUND');
  return mapCompany(row);
}

/**
 * Registra una empresa y su cuenta administradora inicial (con todos los
 * accesos activos del catálogo). Devuelve { company, admin }.
 */
export async function createCompany({ company, admin }) {
  const pool = await getPool();
  const catalogIds = await listPermissionIds();
  const passwordHash = await hashPassword(admin.password);
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  let companyId;
  let adminId;
  let companyRow;
  try {
    const companyResult = await new sql.Request(transaction)
      .input('name', company.name)
      .input('reference', company.reference)
      .input('address', company.address)
      .input('city', company.city)
      .input('region', company.region)
      .input('country', company.country)
      .input('website', company.website)
      .input('phone', company.phone)
      .input('email', company.email)
      .input('taxId', company.taxId)
      .input('generalInfo', company.generalInfo)
      .query(`
        INSERT INTO dbo.companies (
          name, reference, address, city, region, country, website, phone, email, tax_id, general_info
        )
        OUTPUT INSERTED.*
        VALUES (
          @name, @reference, @address, @city, @region, @country, @website, @phone, @email, @taxId, @generalInfo
        );
      `);
    companyRow = companyResult.recordset[0];
    companyId = companyRow.id;

    const adminResult = await new sql.Request(transaction)
      .input('username', admin.username)
      .input('displayName', admin.displayName)
      .input('passwordHash', passwordHash)
      .input('companyId', sql.Int, companyId)
      .query(`
        INSERT INTO dbo.users (username, display_name, password_hash, company_id, is_admin, active)
        OUTPUT INSERTED.id
        VALUES (@username, @displayName, @passwordHash, @companyId, 1, 1);
      `);
    adminId = adminResult.recordset[0].id;

    // El administrador recibe todos los accesos permitidos del catálogo en BD.
    for (const permission of catalogIds) {
      await new sql.Request(transaction)
        .input('userId', sql.Int, adminId)
        .input('permission', permission)
        .query('INSERT INTO dbo.user_permissions (user_id, permission) VALUES (@userId, @permission);');
    }

    await transaction.commit();
  } catch (error) {
    await transaction.rollback().catch(() => {});
    throw translateCompanySqlError(error);
  }

  return {
    company: mapCompany({ ...companyRow, user_count: 1, admin_count: 1 }),
    admin: await getUser(adminId),
  };
}
