import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import type { AuthUser } from '../middleware/auth.js';
import { currentUser, requireRole } from '../middleware/auth.js';
import { canSeeApplication, idParam } from '../services/access.js';
import { transition } from '../services/workflow.js';

export const reportsRouter = Router();

async function loadReport(id: string) {
  const r = await prisma.report.findUnique({
    where: { id },
    include: {
      application: true,
      assessment: true,
      approver: { select: { id: true, fullName: true } },
      creator: { select: { id: true, fullName: true } },
    },
  });
  if (!r) throw notFound('Report');
  return r;
}

function requireAuthorizedApprover(user: AuthUser, reviewerId: string | null) {
  if (user.role !== 'REVIEWER') throw forbidden();
  if (reviewerId !== user.id) throw forbidden('This application is not assigned to you');
  if (!user.canApproveReports) throw forbidden('You are not authorized to approve or release reports');
}

// Customers only ever see released revisions of their own reports; drafts are hidden (404).
reportsRouter.get('/reports/:id', async (req, res) => {
  const user = currentUser(req);
  const r = await loadReport(idParam(req));
  if (!canSeeApplication(user, r.application)) throw notFound('Report');
  if (user.role === 'CUSTOMER' && r.releasedAt === null) throw notFound('Report');
  res.json({
    report: {
      id: r.id,
      revision: r.revision,
      status: r.status,
      content: r.contentJson,
      approvedBy: r.approver,
      approvedAt: r.approvedAt,
      releasedAt: r.releasedAt,
      createdAt: r.createdAt,
      createdBy: user.role === 'CUSTOMER' ? undefined : r.creator,
      application: { id: r.application.id, reference: r.application.reference, title: r.application.title },
    },
  });
});

reportsRouter.post('/reports/:id/approve', requireRole('REVIEWER'), async (req, res) => {
  const user = currentUser(req);
  z.object({ confirm: z.literal(true, { error: 'Explicit confirmation is required' }) }).parse(req.body);
  const r = await loadReport(idParam(req));
  requireAuthorizedApprover(user, r.application.reviewerId);
  if (r.status !== 'DRAFT') throw conflict('INVALID_STATE', `Report is ${r.status}; only drafts can be approved`);

  const normal = r.application.status === 'IN_REVIEW' && r.assessment.status === 'CALCULATED';
  const amendment = r.application.status === 'RELEASED' && r.assessment.status === 'FINALIZED';
  if (!normal && !amendment) throw conflict('INVALID_STATE', 'Report is no longer current (assessment changed)');

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    const upd = await tx.report.updateMany({
      where: { id: r.id, status: 'DRAFT' },
      data: { status: 'APPROVED', approvedBy: user.id, approvedAt: now },
    });
    if (upd.count !== 1) throw conflict('INVALID_STATE', 'Report changed concurrently');
    if (normal) {
      await tx.assessment.update({ where: { id: r.assessmentId }, data: { status: 'FINALIZED' } });
      await transition(tx, r.applicationId, 'IN_REVIEW', 'APPROVED', user.id, { reportId: r.id });
    }
    await audit(tx, user.id, 'REPORT_APPROVED', 'report', r.id, { revision: r.revision, at: now.toISOString() });
  });
  res.json({ ok: true });
});

reportsRouter.post('/reports/:id/release', requireRole('REVIEWER'), async (req, res) => {
  const user = currentUser(req);
  const r = await loadReport(idParam(req));
  requireAuthorizedApprover(user, r.application.reviewerId);
  if (r.status !== 'APPROVED') throw conflict('INVALID_STATE', 'Only an approved report can be released');
  if (r.application.status !== 'APPROVED' && r.application.status !== 'RELEASED') {
    throw conflict('INVALID_STATE', 'Application is not ready for release');
  }

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    await tx.report.updateMany({
      where: { applicationId: r.applicationId, status: 'RELEASED' },
      data: { status: 'SUPERSEDED' },
    });
    const upd = await tx.report.updateMany({
      where: { id: r.id, status: 'APPROVED' },
      data: { status: 'RELEASED', releasedAt: now },
    });
    if (upd.count !== 1) throw conflict('INVALID_STATE', 'Report changed concurrently');
    if (r.application.status === 'APPROVED') {
      await transition(tx, r.applicationId, 'APPROVED', 'RELEASED', user.id, { reportId: r.id });
    }
    await audit(tx, user.id, 'REPORT_RELEASED', 'report', r.id, { revision: r.revision });
  });
  res.json({ ok: true });
});
