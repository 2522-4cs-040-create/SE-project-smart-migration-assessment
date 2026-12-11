import type { Application } from '@prisma/client';
import type { AuthUser } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import { forbidden, notFound } from '../lib/errors.js';

/**
 * Object-level authorization for applications. Returns 404 (not 403) for
 * records the caller may not see, so other customers' IDs cannot be probed.
 */
export function canSeeApplication(user: AuthUser, app: Pick<Application, 'customerId' | 'reviewerId'>): boolean {
  if (user.role === 'BUSINESS_OWNER') return true;
  if (user.role === 'CUSTOMER') return app.customerId === user.id;
  return app.reviewerId === user.id;
}

export async function loadVisibleApplication(user: AuthUser, id: string): Promise<Application> {
  const app = await prisma.application.findUnique({ where: { id } });
  if (!app || !canSeeApplication(user, app)) throw notFound('Application');
  return app;
}

export async function loadOwnApplication(user: AuthUser, id: string): Promise<Application> {
  if (user.role !== 'CUSTOMER') throw forbidden();
  const app = await prisma.application.findUnique({ where: { id } });
  if (!app || app.customerId !== user.id) throw notFound('Application');
  return app;
}

export async function loadAssignedApplication(user: AuthUser, id: string): Promise<Application> {
  if (user.role !== 'REVIEWER') throw forbidden();
  const app = await prisma.application.findUnique({ where: { id } });
  if (!app) throw notFound('Application');
  if (app.reviewerId !== user.id) throw forbidden('This application is not assigned to you');
  return app;
}

export const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Route param as a validated UUID; malformed ids are simply "not found". */
export function idParam(req: { params: Record<string, string | string[] | undefined> }, name = 'id'): string {
  const v = req.params[name];
  if (typeof v !== 'string' || !isUuid(v)) throw notFound();
  return v;
}

export function strParam(req: { params: Record<string, string | string[] | undefined> }, name: string): string {
  const v = req.params[name];
  if (typeof v !== 'string' || v.length > 200) throw notFound();
  return v;
}
