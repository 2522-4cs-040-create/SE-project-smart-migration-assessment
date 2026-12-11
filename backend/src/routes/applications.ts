import { createHash } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { Prisma, ApplicationStatus } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { badRequest, conflict, notFound, unprocessable } from '../lib/errors.js';
import { PageQuery, paged } from '../lib/pagination.js';
import { currentUser, requireRole } from '../middleware/auth.js';
import { CUSTOMER_EDITABLE_STATUSES } from '../domain/statusMachine.js';
import { DraftProfileSchema, ProfileSchema } from '../domain/profile.js';
import { safeFileName, validateUpload } from '../domain/fileValidation.js';
import { idParam, loadAssignedApplication, loadOwnApplication, loadVisibleApplication } from '../services/access.js';
import { storage } from '../services/storage.js';
import { paymentAdapter } from '../services/paymentAdapter.js';
import { transition } from '../services/workflow.js';

export const applicationsRouter = Router();

const MAX_BYTES = Math.round(env.MAX_UPLOAD_MB * 1024 * 1024);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1, fields: 5 } });

const STATUS_VALUES = [
  'DRAFT', 'PAYMENT_PENDING', 'SUBMITTED', 'ASSIGNED', 'IN_REVIEW', 'NEEDS_INFORMATION', 'APPROVED', 'RELEASED',
] as const;

export const documentView = (d: {
  id: string; category: string; originalName: string; mime: string; size: number;
  verificationStatus: string; reason: string | null; uploadedAt: Date; verifiedAt: Date | null;
}) => ({
  id: d.id, category: d.category, originalName: d.originalName, mime: d.mime, size: d.size,
  verificationStatus: d.verificationStatus, reason: d.reason, uploadedAt: d.uploadedAt, verifiedAt: d.verifiedAt,
}); // storage_key is deliberately never exposed

async function latestRevision(applicationId: string, submittedOnly = false) {
  return prisma.profileRevision.findFirst({
    where: { applicationId, ...(submittedOnly ? { submittedAt: { not: null } } : {}) },
    orderBy: { version: 'desc' },
  });
}

// ---------------------------------------------------------------- list
applicationsRouter.get('/applications', async (req, res) => {
  const user = currentUser(req);
  const q = PageQuery.extend({ status: z.enum(STATUS_VALUES).optional() }).parse(req.query);
  const where: Prisma.ApplicationWhereInput = { ...(q.status ? { status: q.status } : {}) };
  if (user.role === 'CUSTOMER') where.customerId = user.id;
  if (user.role === 'REVIEWER') where.reviewerId = user.id;

  const [total, rows] = await Promise.all([
    prisma.application.count({ where }),
    prisma.application.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: {
        customer: { select: { id: true, fullName: true, email: true } },
        reviewer: { select: { id: true, fullName: true } },
        payments: { select: { status: true }, orderBy: { createdAt: 'desc' }, take: 1 },
        _count: { select: { documents: true } },
      },
    }),
  ]);
  const items = rows.map((a) => ({
    id: a.id,
    reference: a.reference,
    title: a.title,
    status: a.status,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    documentCount: a._count.documents,
    paymentStatus: a.payments[0]?.status ?? null,
    reviewer: a.reviewer,
    customer: user.role === 'CUSTOMER' ? undefined : a.customer,
  }));
  res.json(paged(items, total, q.page, q.pageSize));
});

// ---------------------------------------------------------------- create
const CreateSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  profile: DraftProfileSchema.optional(),
});

applicationsRouter.post('/applications', requireRole('CUSTOMER'), async (req, res) => {
  const user = currentUser(req);
  const body = CreateSchema.parse(req.body ?? {});
  const app = await prisma.$transaction(async (tx) => {
    const created = await tx.application.create({
      data: { customerId: user.id, ...(body.title ? { title: body.title } : {}) },
    });
    await tx.profileRevision.create({
      data: {
        applicationId: created.id,
        version: 1,
        profileJson: (body.profile ?? { fullName: user.fullName }) as Prisma.InputJsonValue,
      },
    });
    await audit(tx, user.id, 'APPLICATION_CREATED', 'application', created.id);
    return created;
  });
  res.status(201).json({ application: app });
});

// ---------------------------------------------------------------- detail
applicationsRouter.get('/applications/:id', async (req, res) => {
  const user = currentUser(req);
  const app = await loadVisibleApplication(user, idParam(req));
  const isCustomer = user.role === 'CUSTOMER';

  const [full, revisions, profile, timelineRows] = await Promise.all([
    prisma.application.findUniqueOrThrow({
      where: { id: app.id },
      include: {
        customer: { select: { id: true, fullName: true, email: true } },
        reviewer: { select: { id: true, fullName: true, email: true } },
        documents: { orderBy: { uploadedAt: 'asc' } },
        payments: { orderBy: { createdAt: 'desc' } },
        reports: {
          where: isCustomer ? { releasedAt: { not: null } } : {},
          orderBy: { revision: 'desc' },
          select: { id: true, revision: true, status: true, approvedAt: true, releasedAt: true, assessmentId: true },
        },
        assessments: isCustomer
          ? false
          : { orderBy: { createdAt: 'desc' }, select: { id: true, status: true, createdAt: true, profileRevisionId: true } },
      },
    }),
    prisma.profileRevision.findMany({
      where: { applicationId: app.id, ...(isCustomer ? {} : { submittedAt: { not: null } }) },
      orderBy: { version: 'desc' },
      select: { id: true, version: true, submittedAt: true, createdAt: true },
    }),
    latestRevision(app.id, !isCustomer),
    prisma.auditLog.findMany({
      where: { entityType: 'application', entityId: app.id, action: { in: ['STATUS_CHANGE', 'APPLICATION_CREATED'] } },
      orderBy: { createdAt: 'asc' },
      select: { action: true, metadata: true, createdAt: true },
    }),
  ]);

  res.json({
    application: {
      id: full.id,
      reference: full.reference,
      title: full.title,
      status: full.status,
      correctionNote: full.correctionNote,
      createdAt: full.createdAt,
      updatedAt: full.updatedAt,
      customer: full.customer,
      reviewer: full.reviewer,
    },
    profile: profile
      ? {
          id: profile.id,
          version: profile.version,
          data: profile.profileJson,
          submittedAt: profile.submittedAt,
          editable: isCustomer && CUSTOMER_EDITABLE_STATUSES.includes(full.status),
        }
      : null,
    revisions,
    documents: full.documents.map(documentView),
    payments: full.payments.map((p) => ({
      id: p.id, provider: p.provider, providerReference: p.providerReference, amountMinor: p.amountMinor,
      currency: p.currency, status: p.status, failureReason: p.failureReason, createdAt: p.createdAt,
      confirmedAt: p.confirmedAt,
    })),
    reports: full.reports,
    assessments: isCustomer ? undefined : full.assessments,
    timeline: timelineRows.map((t) => {
      const m = t.metadata as { from?: string; to?: string };
      return t.action === 'APPLICATION_CREATED'
        ? { at: t.createdAt, from: null, to: 'DRAFT' }
        : { at: t.createdAt, from: m.from ?? null, to: m.to ?? null };
    }),
    fee: { amountMinor: env.ASSESSMENT_FEE_MINOR, currency: env.ASSESSMENT_FEE_CURRENCY, mode: 'SIMULATED' },
  });
});

// ---------------------------------------------------------------- edit draft / correction
const PatchSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  profile: DraftProfileSchema.optional(),
});

applicationsRouter.patch('/applications/:id', requireRole('CUSTOMER'), async (req, res) => {
  const user = currentUser(req);
  const app = await loadOwnApplication(user, idParam(req));
  if (!CUSTOMER_EDITABLE_STATUSES.includes(app.status)) {
    throw conflict('NOT_EDITABLE', 'This application can no longer be edited');
  }
  const body = PatchSchema.parse(req.body);
  await prisma.$transaction(async (tx) => {
    if (body.title) await tx.application.update({ where: { id: app.id }, data: { title: body.title } });
    if (body.profile) {
      const latest = await tx.profileRevision.findFirstOrThrow({
        where: { applicationId: app.id },
        orderBy: { version: 'desc' },
      });
      const merged = { ...(latest.profileJson as object), ...body.profile } as Prisma.InputJsonValue;
      if (latest.submittedAt === null) {
        await tx.profileRevision.update({ where: { id: latest.id }, data: { profileJson: merged } });
      } else {
        // Corrections never mutate a submitted snapshot — they create a new revision.
        await tx.profileRevision.create({
          data: { applicationId: app.id, version: latest.version + 1, profileJson: merged },
        });
        await audit(tx, user.id, 'PROFILE_REVISION_CREATED', 'application', app.id, { version: latest.version + 1 });
      }
    }
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- submit / resubmit
applicationsRouter.post('/applications/:id/submit', requireRole('CUSTOMER'), async (req, res) => {
  const user = currentUser(req);
  const app = await loadOwnApplication(user, idParam(req));
  if (!CUSTOMER_EDITABLE_STATUSES.includes(app.status)) {
    throw conflict('INVALID_TRANSITION', `Cannot submit an application in status ${app.status}`);
  }
  const latest = await latestRevision(app.id);
  if (!latest) throw notFound('Profile');
  const parsed = ProfileSchema.safeParse(latest.profileJson);
  if (!parsed.success) {
    throw unprocessable(
      'PROFILE_INCOMPLETE',
      'Complete all required profile fields before submitting',
      parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  const docCount = await prisma.document.count({ where: { applicationId: app.id } });
  if (docCount === 0) throw unprocessable('EVIDENCE_REQUIRED', 'Upload at least one supporting document');

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // Freeze the snapshot. If the latest is already submitted (evidence-only correction),
    // a new revision is still created so every resubmission is traceable.
    let revisionId = latest.id;
    if (latest.submittedAt === null) {
      await tx.profileRevision.update({
        where: { id: latest.id },
        data: { profileJson: parsed.data as Prisma.InputJsonValue, submittedAt: now },
      });
    } else {
      const created = await tx.profileRevision.create({
        data: { applicationId: app.id, version: latest.version + 1, profileJson: parsed.data as Prisma.InputJsonValue, submittedAt: now },
      });
      revisionId = created.id;
    }

    if (app.status === 'DRAFT') {
      await transition(tx, app.id, 'DRAFT', 'PAYMENT_PENDING', user.id, { profileRevisionId: revisionId });
    } else {
      // NEEDS_INFORMATION → IN_REVIEW: invalidate draft scores and unreleased reports.
      const invalidated = await tx.assessment.updateMany({
        where: { applicationId: app.id, status: { in: ['OPEN', 'CALCULATED'] } },
        data: { status: 'INVALIDATED' },
      });
      await tx.report.updateMany({
        where: { applicationId: app.id, status: { in: ['DRAFT', 'APPROVED'] }, releasedAt: null },
        data: { status: 'SUPERSEDED' },
      });
      await transition(
        tx, app.id, 'NEEDS_INFORMATION', 'IN_REVIEW', user.id,
        { profileRevisionId: revisionId, invalidatedAssessments: invalidated.count },
        { correctionNote: null },
      );
    }
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- evidence upload
const CATEGORIES = ['IDENTITY', 'EDUCATION', 'EMPLOYMENT', 'LANGUAGE', 'FUNDS', 'OTHER'] as const;

applicationsRouter.post(
  '/applications/:id/documents',
  requireRole('CUSTOMER'),
  upload.single('file'),
  async (req, res) => {
    const user = currentUser(req);
    const app = await loadOwnApplication(user, idParam(req));
    if (!CUSTOMER_EDITABLE_STATUSES.includes(app.status)) {
      throw conflict('NOT_EDITABLE', 'Evidence can only be added to drafts or when corrections are requested');
    }
    if (!req.file) throw badRequest('Attach a file in the "file" field');
    const category = z.enum(CATEGORIES).default('OTHER').parse(req.body?.category || undefined);
    const check = validateUpload(req.file.buffer, req.file.mimetype, MAX_BYTES);
    if (!check.ok) throw unprocessable(check.code, check.message);

    const ext = check.mime === 'application/pdf' ? 'pdf' : check.mime === 'image/png' ? 'png' : 'jpg';
    const key = await storage.put(req.file.buffer, ext);
    try {
      const doc = await prisma.$transaction(async (tx) => {
        const created = await tx.document.create({
          data: {
            applicationId: app.id,
            category,
            originalName: safeFileName(req.file!.originalname),
            storageKey: key,
            mime: check.mime,
            size: req.file!.size,
            sha256: createHash('sha256').update(req.file!.buffer).digest('hex'),
          },
        });
        await audit(tx, user.id, 'DOCUMENT_UPLOADED', 'document', created.id, { applicationId: app.id, category });
        return created;
      });
      res.status(201).json({ document: documentView(doc) });
    } catch (err) {
      await storage.remove(key);
      throw err;
    }
  },
);

// ---------------------------------------------------------------- checkout
applicationsRouter.post('/applications/:id/checkout', requireRole('CUSTOMER'), async (req, res) => {
  const user = currentUser(req);
  const app = await loadOwnApplication(user, idParam(req));
  if (app.status !== 'PAYMENT_PENDING') {
    throw conflict('INVALID_STATE', 'Payment can only be started after the application is submitted for payment');
  }
  const session = await paymentAdapter.createCheckout({ applicationId: app.id });
  const payment = await prisma.$transaction(async (tx) => {
    const p = await tx.payment.create({
      data: {
        applicationId: app.id,
        provider: session.provider,
        providerReference: session.providerReference,
        amountMinor: session.amountMinor,
        currency: session.currency,
      },
    });
    await audit(tx, user.id, 'PAYMENT_INITIATED', 'payment', p.id, { applicationId: app.id });
    return p;
  });
  res.status(201).json({
    payment: {
      id: payment.id,
      providerReference: payment.providerReference,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      status: payment.status,
      mode: 'SIMULATED',
    },
    checkoutUrl: session.checkoutUrl,
  });
});

// ---------------------------------------------------------------- assign (owner)
applicationsRouter.post('/applications/:id/assign', requireRole('BUSINESS_OWNER'), async (req, res) => {
  const user = currentUser(req);
  const { reviewerId } = z.object({ reviewerId: z.string().uuid() }).parse(req.body);
  const app = await prisma.application.findUnique({ where: { id: idParam(req) } });
  if (!app) throw notFound('Application');
  const reviewer = await prisma.user.findUnique({ where: { id: reviewerId } });
  if (!reviewer || reviewer.role !== 'REVIEWER' || !reviewer.active) {
    throw badRequest('Choose an active reviewer');
  }
  const REASSIGNABLE: ApplicationStatus[] = ['ASSIGNED', 'IN_REVIEW', 'NEEDS_INFORMATION'];
  await prisma.$transaction(async (tx) => {
    if (app.status === 'SUBMITTED') {
      await transition(tx, app.id, 'SUBMITTED', 'ASSIGNED', user.id, { reviewerId }, { reviewerId });
    } else if (REASSIGNABLE.includes(app.status)) {
      await tx.application.update({ where: { id: app.id }, data: { reviewerId } });
      await audit(tx, user.id, 'REVIEWER_REASSIGNED', 'application', app.id, { from: app.reviewerId, to: reviewerId });
    } else {
      throw conflict(
        'INVALID_STATE',
        app.status === 'DRAFT' || app.status === 'PAYMENT_PENDING'
          ? 'Only paid, submitted applications can be assigned'
          : `Cannot assign an application in status ${app.status}`,
      );
    }
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- request information (reviewer)
applicationsRouter.post('/applications/:id/request-information', requireRole('REVIEWER'), async (req, res) => {
  const user = currentUser(req);
  const app = await loadAssignedApplication(user, idParam(req));
  const { message } = z.object({ message: z.string().trim().min(5).max(2000) }).parse(req.body);
  if (app.status !== 'IN_REVIEW') throw conflict('INVALID_TRANSITION', 'Start the review before requesting information');
  await prisma.$transaction((tx) =>
    transition(tx, app.id, 'IN_REVIEW', 'NEEDS_INFORMATION', user.id, { message }, { correctionNote: message }),
  );
  res.json({ ok: true });
});
