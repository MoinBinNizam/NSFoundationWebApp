import { Request, Response, NextFunction } from 'express';

export interface AppError extends Error {
  statusCode?: number;
  isOperational?: boolean;
  code?: number;
  path?: string;
  errors?: Record<string, { message?: string }>;
}

/**
 * Centralized error-handling middleware.
 * - Returns structured JSON.
 * - Normalizes Mongoose CastError / ValidationError / duplicate-key errors to clean 400/409 responses.
 * - Hides stack traces in production.
 * - Never leaks credentials, secrets, or internal paths.
 */
export function errorHandler(
  err: AppError,
  _req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void {
  const isProduction = process.env.NODE_ENV === 'production';

  let statusCode = err.statusCode ?? 500;
  let resolvedMessage = err.message || 'An unexpected error occurred.';
  let isOperational = Boolean(err.isOperational);

  if (err.name === 'CastError') {
    statusCode = 400;
    resolvedMessage = `Invalid ${err.path || 'record ID'} format.`;
    isOperational = true;
  } else if (err.name === 'ValidationError' && err.errors) {
    statusCode = 400;
    const messages = Object.values(err.errors).map((item) => item?.message).filter(Boolean);
    resolvedMessage = messages.length ? messages.join(' ') : 'Invalid input data.';
    isOperational = true;
  } else if (err.code === 11000) {
    statusCode = 409;
    resolvedMessage = 'A record with this unique value already exists.';
    isOperational = true;
  }

  const safeMessage = isProduction && !isOperational
    ? 'An unexpected error occurred. Please contact an administrator with the request ID.'
    : resolvedMessage;
  const body: Record<string, unknown> = {
    status: 'error',
    message: safeMessage,
  };

  // Only expose stack traces in non-production environments
  if (!isProduction && err.stack) {
    body.stack = err.stack;
  }

  res.status(statusCode).json(body);
}

/**
 * Helper to create a structured operational error with an HTTP status code.
 */
export function createError(message: string, statusCode = 500): AppError {
  const error: AppError = new Error(message);
  error.statusCode = statusCode;
  error.isOperational = true;
  return error;
}
