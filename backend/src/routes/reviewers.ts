import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { AppError, notFound } from '../lib/errors.js';
import { currentUser, requireRole } from '../middleware/auth.js';
import { idParam } from '../services/access.js';

export const reviewersRouter = Router();
reviewersRouter.use('/reviewers', requireRole('BUSINESS_OWNER'));

const select = { id: true, email: true, fullName: true, active: true, canApproveReports: true, createdAt: true } as const;

reviewersRouter.get('/reviewers', async (_req, res) => {
  const reviewers = await prisma.user.findMany({ where: { role: 'REVIEWER' }, select, orderBy: { fullName: 'asc' } });
  const counts = await prisma.application.groupBy({
    by: ['reviewerId'],
    where: { reviewerId: { not: null }, status: { in: ['ASSIGNED', 'IN_REVIEW', 'NEEDS_INFORMATION', 'APPROVED'] } },
    _count: { _all: true },
  });
  res.json({
    items: reviewers.map((r) => ({ ...r, activeCases: counts.find((c) => c.reviewerId === r.id)?._count._all ?? 0 })),
  });
});

const ProvisionSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(10, 'Use at least 10 characters').max(128).regex(/[A-Za-z]/).regex(/[0-9]/),
  canApproveReports: z.boolean().default(false),
});

reviewersRouter.post('/reviewers', async (req, res) => {
  const user = currentUser(req);
  const body = ProvisionSchema.parse(req.body);
  if (await prisma.user.findUnique({ where: { email: body.email } })) {
    throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
  }
  const passwordHash = await bcrypt.hash(body.password, 12);
  const reviewer = await prisma.$transaction(async (tx) => {
    const r = await tx.user.create({
      data: { email: body.email, fullName: body.fullName, passwordHash, role: 'REVIEWER', canApproveReports: body.canApproveReports },
      select,
    });
    await audit(tx, user.id, 'REVIEWER_PROVISIONED', 'user', r.id, { canApproveReports: r.canApproveReports });
    return r;
  });
  res.status(201).json({ reviewer });
});

reviewersRouter.patch('/reviewers/:id', async (req, res) => {
  const user = currentUser(req);
  const body = z.object({ active: z.boolean().optional(), canApproveReports: z.boolean().optional() }).parse(req.body);
  const target = await prisma.user.findUnique({ where: { id: idParam(req) } });
  if (!target || target.role !== 'REVIEWER') throw notFound('Reviewer');
  const reviewer = await prisma.$transaction(async (tx) => {
    const r = await tx.user.update({ where: { id: target.id }, data: body, select });
    await audit(tx, user.id, 'REVIEWER_UPDATED', 'user', r.id, body);
    return r;
  });
  res.json({ reviewer });
});
