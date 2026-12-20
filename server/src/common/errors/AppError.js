// Typed application error. Every expected failure is thrown as an AppError
// and turned into the same JSON shape by the central error middleware.
export class AppError extends Error {
  /**
   * @param {number} statusCode HTTP status
   * @param {string} code       stable machine-readable code, e.g. INVALID_CREDENTIALS
   * @param {string} message    safe, human-readable message
   * @param {unknown} [details] optional extra info (e.g. validation issues)
   */
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    if (details !== undefined) this.details = details;
  }

  static badRequest(code, message, details) {
    return new AppError(400, code, message, details);
  }
  static unauthorized(code = 'UNAUTHORIZED', message = 'Authentication required') {
    return new AppError(401, code, message);
  }
  static forbidden(code = 'FORBIDDEN', message = 'Not allowed') {
    return new AppError(403, code, message);
  }
  static notFound(code = 'NOT_FOUND', message = 'Resource not found') {
    return new AppError(404, code, message);
  }
  static conflict(code, message) {
    return new AppError(409, code, message);
  }
  static tooManyRequests(message = 'Too many requests, please try again later', details) {
    return new AppError(429, 'RATE_LIMITED', message, details);
  }
}
