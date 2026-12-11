import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { currentUser, requireRole } from '../middleware/auth.js';
import { canSeeApplication, idParam } from '../services/access.js';
import { storage } from '../services/storage.js';
import { CUSTOMER_EDITABLE_STATUSES } from '../domain/statusMachine.js';
import { documentView } from './applications.js';

export const documentsRouter = Router();

async function loadDocument(id: string) {
  const doc = await prisma.document.findUnique({ where: { id }, include: { application: true } });
  if (!doc) throw notFound('Document');
  return doc;
}

// Authorized private download (customer owner, assigned reviewer, owner).
documentsRouter.get('/documents/:id/download', async (req, res) => {
  const user = currentUser(req);
  const doc = await loadDocument(idParam(req));
  if (!canSeeApplication(user, doc.application)) throw notFound('Document');
  const data = await storage.get(doc.storageKey);
  await prisma.$transaction((tx) => audit(tx, user.id, 'DOCUMENT_DOWNLOADED', 'document', doc.id));
  res.setHeader('Content-Type', doc.mime);
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.originalName)}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
});

const VerificationSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('VERIFIED'), reason: z.string().trim().max(500).optional() }),
  z.object({ status: z.literal('REJECTED'), reason: z.string().trim().min(3, 'A reason is required').max(500) }),
]);

// Assigned reviewer marks evidence verified/rejected with reason.
documentsRouter.patch('/documents/:id/verification', requireRole('REVIEWER'), async (req, res) => {
  const user = currentUser(req);
  const doc = await loadDocument(idParam(req));
  if (doc.application.reviewerId !== user.id) throw forbidden('This application is not assigned to you');
  if (!['ASSIGNED', 'IN_REVIEW'].includes(doc.application.status)) {
    throw conflict('INVALID_STATE', 'Evidence can only be verified while the case is under review');
  }
  const body = VerificationSchema.parse(req.body);
  const updated = await prisma.$transaction(async (tx) => {
    const d = await tx.document.update({
      where: { id: doc.id },
      data: {
        verificationStatus: body.status,
        reason: body.reason || null,
        verifiedBy: user.id,
        verifiedAt: new Date(),
      },
    });
    await audit(tx, user.id, `DOCUMENT_${body.status}`, 'document', doc.id, {
      applicationId: doc.applicationId,
      reason: body.reason ?? null,
    });
    return d;
  });
  res.json({ document: documentView(updated) });
});

// Customer removes unreviewed or rejected evidence while the application is editable.
documentsRouter.delete('/documents/:id', requireRole('CUSTOMER'), async (req, res) => {
  const user = currentUser(req);
  const doc = await loadDocument(idParam(req));
  if (doc.application.customerId !== user.id) throw notFound('Document');
  if (!CUSTOMER_EDITABLE_STATUSES.includes(doc.application.status) || doc.verificationStatus === 'VERIFIED') {
    throw conflict('NOT_EDITABLE', 'This document can no longer be removed');
  }
  await prisma.$transaction(async (tx) => {
    await tx.document.delete({ where: { id: doc.id } });
    await audit(tx, user.id, 'DOCUMENT_DELETED', 'document', doc.id, { applicationId: doc.applicationId });
  });
  await storage.remove(doc.storageKey);
  res.status(204).end();
});
