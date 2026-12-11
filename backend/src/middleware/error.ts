import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import multer from 'multer';
import { Prisma } from '@prisma/client';
import { AppError } from '../lib/errors.js';

/** Standardized error body: { code, message, details }. Never leaks stack traces. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.status).json({ code: err.code, message: err.message, details: err.details ?? null });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }
  if (err instanceof multer.MulterError) {
    const tooLarge = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooLarge ? 413 : 400).json({
      code: tooLarge ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR',
      message: tooLarge ? 'File exceeds the maximum upload size' : err.message,
      details: null,
    });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ code: 'INVALID_JSON', message: 'Malformed JSON body', details: null });
    return;
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    res.status(409).json({ code: 'CONFLICT', message: 'A record with these values already exists', details: null });
    return;
  }
  // Redacted log: method, path and error name only (no bodies, cookies or PII).
  console.error(`[error] ${req.method} ${req.path}:`, err instanceof Error ? `${err.name}: ${err.message}` : 'unknown');
  res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Something went wrong', details: null });
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ code: 'NOT_FOUND', message: 'Route not found', details: null });
}
