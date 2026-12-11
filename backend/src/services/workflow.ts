import type { ApplicationStatus, Prisma } from '@prisma/client';
import { canTransition } from '../domain/statusMachine.js';
import type { Tx } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { conflict } from '../lib/errors.js';

/**
 * Transaction-safe status change: the UPDATE only matches if the row is still in
 * `from`, so concurrent requests cannot both succeed. Every transition is audited.
 */
export async function transition(
  tx: Tx,
  applicationId: string,
  from: ApplicationStatus,
  to: ApplicationStatus,
  actorId: string | null,
  metadata: Record<string, unknown> = {},
  extra: Prisma.ApplicationUncheckedUpdateManyInput = {},
): Promise<void> {
  if (!canTransition(from, to)) {
    throw conflict('INVALID_TRANSITION', `Cannot move an application from ${from} to ${to}`);
  }
  const res = await tx.application.updateMany({
    where: { id: applicationId, status: from },
    data: { ...extra, status: to },
  });
  if (res.count !== 1) {
    throw conflict('INVALID_TRANSITION', `Application is no longer in status ${from}`);
  }
  await audit(tx, actorId, 'STATUS_CHANGE', 'application', applicationId, { from, to, ...metadata });
}
