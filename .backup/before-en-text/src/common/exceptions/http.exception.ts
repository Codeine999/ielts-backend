export class HttpException extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;
  public readonly details?: unknown;

  constructor(statusCode: number, errorCode: string, message: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.details = details;
  }
}

export class BadRequestException extends HttpException {
  constructor(message = 'Bad Request', details?: unknown, errorCode = 'BAD_REQUEST') {
    super(400, errorCode, message, details);
  }
}

export class UnauthorizedException extends HttpException {
  constructor(message = 'Unauthorized', details?: unknown, errorCode = 'UNAUTHORIZED') {
    super(401, errorCode, message, details);
  }
}

export class PaymentRequiredException extends HttpException {
  constructor(message = 'Insufficient AI credits or Pro subscription required', details?: unknown) {
    super(402, 'PAYMENT_REQUIRED', message, details);
  }
}

export class ForbiddenException extends HttpException {
  constructor(message = 'Forbidden', details?: unknown, errorCode = 'FORBIDDEN') {
    super(403, errorCode, message, details);
  }
}

export class NotFoundException extends HttpException {
  constructor(message = 'Resource not found', details?: unknown, errorCode = 'NOT_FOUND') {
    super(404, errorCode, message, details);
  }
}

export class ConflictException extends HttpException {
  constructor(message = 'Resource conflict', details?: unknown, errorCode = 'CONFLICT') {
    super(409, errorCode, message, details);
  }
}

export class NotImplementedException extends HttpException {
  constructor(message = 'Not available yet', details?: unknown, errorCode = 'NOT_IMPLEMENTED') {
    super(501, errorCode, message, details);
  }
}

export class TooManyRequestsException extends HttpException {
  public readonly retryAfterSeconds: number;

  constructor(message = 'Too many requests, please slow down', retryAfterSeconds = 60) {
    super(429, 'TOO_MANY_REQUESTS', message, { retryAfterSeconds });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
