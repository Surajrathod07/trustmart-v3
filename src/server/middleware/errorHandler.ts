import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

import { getPgErrorCode, isSchemaMissingError } from '../auth/schemaError.ts';

export class AppError extends Error {
  statusCode: number;
  code?: string;

  constructor(message: string, statusCode = 400, code?: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    res.status(400).json({
      error: firstIssue?.message || 'Invalid request input.',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
    });
    return;
  }

  // Handle PostgreSQL unique violation cleanly (including Drizzle-wrapped cause)
  if (getPgErrorCode(err) === '23505') {
    res.status(409).json({
      error: 'A record with this unique identifier already exists.',
    });
    return;
  }

  // Handle unmigrated V4 schema cleanly without exposing SQL queries
  if (isSchemaMissingError(err)) {
    res.status(503).json({
      error:
        'TrustMart V4 database migration (0002_trustmart_v4_auth_rbac.sql) has not been applied to this database yet.',
      code: 'V4_SCHEMA_MIGRATION_REQUIRED',
    });
    return;
  }

  console.error('Unhandled server error:', err instanceof Error ? err.message : 'Unknown error');
  res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
}
