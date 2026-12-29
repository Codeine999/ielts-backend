import { Elysia } from 'elysia';
import { Prisma } from '../../generated/prisma/client';
import { env } from '../../config/env.config';
import { HttpException, TooManyRequestsException } from '../exceptions/http.exception';

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  timestamp: string;
}

/** Prisma 7 driver adapters report the violated constraint under meta.driverAdapterError. */
function violatedFields(error: Prisma.PrismaClientKnownRequestError): unknown {
  const adapterError = error.meta?.driverAdapterError as
    | { cause?: { constraint?: { fields?: string[]; index?: string } } }
    | undefined;
  const constraint = adapterError?.cause?.constraint;
  return constraint?.fields ?? constraint?.index;
}

export const httpExceptionFilter = new Elysia({ name: 'http-exception-filter' }).onError(
  { as: 'global' },
  ({ code, error, set }): ApiErrorResponse => {
    const timestamp = new Date().toISOString();

    if (error instanceof HttpException) {
      set.status = error.statusCode;
      if (error instanceof TooManyRequestsException) {
        set.headers['retry-after'] = String(error.retryAfterSeconds);
      }
      return {
        success: false,
        error: {
          code: error.errorCode,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
        timestamp,
      };
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        set.status = 409;
        return {
          success: false,
          error: {
            code: 'CONFLICT',
            message: 'A record with the provided unique field(s) already exists',
            details: { target: violatedFields(error) },
          },
          timestamp,
        };
      }

      if (error.code === 'P2025') {
        set.status = 404;
        return {
          success: false,
          error: {
            code: 'NOT_FOUND',
            message: 'Requested database record was not found',
          },
          timestamp,
        };
      }

      if (error.code === 'P2003') {
        set.status = 400;
        return {
          success: false,
          error: {
            code: 'FOREIGN_KEY_VIOLATION',
            message: 'Referenced related record does not exist',
            details: { field: violatedFields(error) },
          },
          timestamp,
        };
      }
    }

    if (code === 'VALIDATION') {
      set.status = 422;
      return {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          // Not error.all as is: its `value` repeats the request body, passwords included.
          details: error.all.map((issue) => {
            const { path, message } = issue as { path?: unknown; message?: string };
            return { path, message };
          }),
        },
        timestamp,
      };
    }

    if (code === 'NOT_FOUND') {
      set.status = 404;
      return {
        success: false,
        error: {
          code: 'ROUTE_NOT_FOUND',
          message: 'Endpoint not found',
        },
        timestamp,
      };
    }

    if (code === 'PARSE') {
      set.status = 400;
      return {
        success: false,
        error: {
          code: 'INVALID_JSON',
          message: 'Malformed request body',
        },
        timestamp,
      };
    }

    set.status = 500;
    const errMessage = error instanceof Error ? error.message : 'Internal Server Error';
    if (env.NODE_ENV !== 'test') {
      console.error('[UnhandledException]', error);
    }

    return {
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: env.NODE_ENV === 'production' ? 'An unexpected error occurred' : errMessage,
      },
      timestamp,
    };
  },
);
