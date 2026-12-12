import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'TENANT_ISOLATION_VIOLATION'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'INVALID_TRANSITION'
  | 'INSUFFICIENT_STOCK'
  | 'RATE_LIMITED'
  | 'PLAN_LIMIT_EXCEEDED'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly referenceId: string;
  public readonly details?: unknown;

  constructor(code: ErrorCode, statusCode: number, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.referenceId = `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    this.details = details;
  }
}

export function logStructured(level: 'info' | 'warn' | 'error', event: string, meta: Record<string, unknown> = {}): void {
  const safeMeta = { ...meta };
  for (const sensitive of ['password', 'token', 'secret', 'passkey', 'authorization', 'pin']) {
    if (sensitive in safeMeta) {
      safeMeta[sensitive] = '[REDACTED]';
    }
  }
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...safeMeta,
  });
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export function errorHandlerMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    logStructured('warn', 'app_error', {
      referenceId: err.referenceId,
      code: err.code,
      statusCode: err.statusCode,
      message: err.message,
    });
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        referenceId: err.referenceId,
        details: err.details,
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    const referenceId = `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Input validation failed.',
        referenceId,
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
    return;
  }

  const referenceId = `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  logStructured('error', 'unhandled_error', {
    referenceId,
    message: err instanceof Error ? err.message : 'Unknown error',
  });
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred. Quote the reference ID when contacting support.',
      referenceId,
    },
  });
}
