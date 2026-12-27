export class HttpError extends Error {
  constructor(status, message, code = 'ERROR', details = undefined) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends HttpError {
  constructor(message, details) {
    super(422, message, 'VALIDATION_ERROR', details);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends HttpError {
  constructor(message = 'Recurso no encontrado.') {
    super(404, message, 'NOT_FOUND');
    this.name = 'NotFoundError';
  }
}

export class DatabaseUnavailableError extends HttpError {
  constructor() {
    super(
      503,
      'No se pudo conectar con SQL Server. Comprueba que el servidor esté iniciado (npm run db:up) y revisa la configuración de tu archivo .env.',
      'DB_UNAVAILABLE',
    );
    this.name = 'DatabaseUnavailableError';
  }
}
