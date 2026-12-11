import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { isProduction } from '../config/env.js';
import { AppError } from '../lib/errors.js';

/**
 * Double-submit cookie CSRF protection. The SPA reads the non-HttpOnly
 * `csrf_token` cookie (or GET /auth/csrf) and echoes it in `x-csrf-token`.
 * Combined with SameSite=Lax auth cookies.
 */
export const CSRF_COOKIE = 'csrf_token';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
const EXEMPT = new Set(['/api/v1/payments/webhook']); // authenticated by HMAC signature instead

export function issueCsrf(res: Response): string {
  const token = randomBytes(32).toString('hex');
  res.cookie(CSRF_COOKIE, token, { httpOnly: false, secure: isProduction, sameSite: 'lax', path: '/' });
  return token;
}

export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE.has(req.method) || EXEMPT.has(req.path)) return next();
  const cookie = req.cookies?.[CSRF_COOKIE];
  const header = req.get('x-csrf-token');
  if (
    typeof cookie !== 'string' ||
    typeof header !== 'string' ||
    cookie.length !== header.length ||
    !timingSafeEqual(Buffer.from(cookie), Buffer.from(header))
  ) {
    throw new AppError(403, 'CSRF_FAILED', 'Missing or invalid CSRF token');
  }
  next();
}
