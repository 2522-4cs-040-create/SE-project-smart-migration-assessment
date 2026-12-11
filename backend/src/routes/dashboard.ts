import { Router } from 'express';
import type { ApplicationStatus } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { currentUser } from '../middleware/auth.js';

export const dashboardRouter = Router();

const IN_PROGRESS: ApplicationStatus[] = ['ASSIGNED', 'IN_REVIEW', 'NEEDS_INFORMATION', 'APPROVED'];

async function countByStatus(where: object) {
  const rows = await prisma.application.groupBy({ by: ['status'], where, _count: { _all: true } });
  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.status] = r._count._all;
  return counts;
}
const sum = (c: Record<string, number>, keys: string[]) => keys.reduce((s, k) => s + (c[k] ?? 0), 0);

dashboardRouter.get('/', async (req, res) => {
  const user = currentUser(req);

  if (user.role === 'CUSTOMER') {
    const byStatus = await countByStatus({ customerId: user.id });
    const releasedReports = await prisma.report.findMany({
      where: { application: { customerId: user.id }, status: 'RELEASED' },
      select: { id: true, revision: true, releasedAt: true, application: { select: { id: true, reference: true, title: true } } },
      orderBy: { releasedAt: 'desc' },
    });
    res.json({
      role: user.role,
      totals: {
        total: Object.values(byStatus).reduce((a, b) => a + b, 0),
        draft: sum(byStatus, ['DRAFT']),
        awaitingPayment: sum(byStatus, ['PAYMENT_PENDING']),
        inProgress: sum(byStatus, ['SUBMITTED', ...IN_PROGRESS]),
        needsInformation: sum(byStatus, ['NEEDS_INFORMATION']),
        completed: sum(byStatus, ['RELEASED']),
      },
      byStatus,
      releasedReports,
    });
    return;
  }

  if (user.role === 'REVIEWER') {
    const byStatus = await countByStatus({ reviewerId: user.id });
    res.json({
      role: user.role,
      totals: {
        assigned: Object.values(byStatus).reduce((a, b) => a + b, 0),
        pending: sum(byStatus, IN_PROGRESS),
        awaitingCustomer: sum(byStatus, ['NEEDS_INFORMATION']),
        completed: sum(byStatus, ['RELEASED']),
      },
      byStatus,
    });
    return;
  }

  // BUSINESS_OWNER
  const byStatus = await countByStatus({});
  const payments = await prisma.payment.aggregate({
    where: { status: 'SUCCEEDED' },
    _count: { _all: true },
    _sum: { amountMinor: true },
  });
  const reviewers = await prisma.user.findMany({
    where: { role: 'REVIEWER' },
    select: { id: true, fullName: true, email: true, active: true },
    orderBy: { fullName: 'asc' },
  });
  const workloadRows = await prisma.application.groupBy({
    by: ['reviewerId', 'status'],
    where: { reviewerId: { not: null } },
    _count: { _all: true },
  });
  const workload = reviewers.map((r) => {
    const mine = workloadRows.filter((w) => w.reviewerId === r.id);
    return {
      ...r,
      active: mine.filter((w) => IN_PROGRESS.includes(w.status)).reduce((s, w) => s + w._count._all, 0),
      completed: mine.filter((w) => w.status === 'RELEASED').reduce((s, w) => s + w._count._all, 0),
    };
  });
  const activePathways = await prisma.pathway.count({ where: { active: true } });
  res.json({
    role: user.role,
    totals: {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      pending: sum(byStatus, ['SUBMITTED']),
      inProgress: sum(byStatus, IN_PROGRESS),
      completed: sum(byStatus, ['RELEASED']),
      draftOrUnpaid: sum(byStatus, ['DRAFT', 'PAYMENT_PENDING']),
      confirmedPayments: payments._count._all,
      confirmedRevenueMinor: payments._sum.amountMinor ?? 0,
      revenueCurrency: env.ASSESSMENT_FEE_CURRENCY,
      activePathways,
    },
    byStatus,
    reviewerWorkload: workload,
  });
});
