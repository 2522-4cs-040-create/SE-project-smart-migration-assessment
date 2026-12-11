import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { PageQuery, paged } from '../lib/pagination.js';
import { authenticate, currentUser, requireRole } from '../middleware/auth.js';
import { signPayload, verifySignature } from '../domain/paymentSignature.js';
import { WebhookPayloadSchema, processPaymentEvent } from '../services/payments.js';
import { strParam } from '../services/access.js';

/** Public: provider callback, authenticated by HMAC signature over the raw body. */
export const paymentWebhookRouter = Router();

paymentWebhookRouter.post('/payments/webhook', async (req, res) => {
  if (!verifySignature(req.rawBody, req.get('x-pathway-signature'), env.PAYMENT_WEBHOOK_SECRET)) {
    throw new AppError(401, 'INVALID_SIGNATURE', 'Webhook signature verification failed');
  }
  const payload = WebhookPayloadSchema.parse(req.body);
  const outcome = await processPaymentEvent(payload);
  res.json({ received: true, outcome });
});

export const paymentsRouter = Router();

// Customer: view own checkout session.
paymentsRouter.get('/payments/by-reference/:reference', authenticate, async (req, res) => {
  const user = currentUser(req);
  const p = await prisma.payment.findUnique({
    where: { providerReference: strParam(req, 'reference') },
    include: { application: { select: { id: true, reference: true, title: true, customerId: true, status: true } } },
  });
  if (!p || (user.role === 'CUSTOMER' && p.application.customerId !== user.id) || user.role === 'REVIEWER') {
    throw notFound('Payment');
  }
  res.json({
    payment: {
      id: p.id, providerReference: p.providerReference, amountMinor: p.amountMinor, currency: p.currency,
      status: p.status, failureReason: p.failureReason, mode: p.provider,
      application: { id: p.application.id, reference: p.application.reference, title: p.application.title, status: p.application.status },
    },
  });
});

/**
 * SIMULATED provider page action. The server builds and signs the provider event
 * itself and runs it through the exact same verified webhook path.
 */
paymentsRouter.post('/payments/:reference/simulate', authenticate, requireRole('CUSTOMER'), async (req, res) => {
  const user = currentUser(req);
  const { outcome } = z.object({ outcome: z.enum(['success', 'failure']) }).parse(req.body);
  const p = await prisma.payment.findUnique({
    where: { providerReference: strParam(req, 'reference') },
    include: { application: { select: { customerId: true } } },
  });
  if (!p || p.application.customerId !== user.id) throw notFound('Payment');
  if (p.provider !== 'SIMULATED') throw new AppError(400, 'NOT_SIMULATED', 'Only simulated payments can be completed here');

  const payload = {
    eventId: `evt_${randomBytes(12).toString('hex')}`,
    providerReference: p.providerReference,
    status: outcome === 'success' ? ('succeeded' as const) : ('failed' as const),
    amountMinor: p.amountMinor,
    currency: p.currency,
    ...(outcome === 'failure' ? { failureReason: 'Simulated card decline' } : {}),
  };
  const raw = Buffer.from(JSON.stringify(payload));
  // Defense in depth: verify our own signature exactly as the public webhook does.
  if (!verifySignature(raw, signPayload(raw, env.PAYMENT_WEBHOOK_SECRET), env.PAYMENT_WEBHOOK_SECRET)) {
    throw new AppError(500, 'SIGNING_FAILED', 'Could not sign simulated event');
  }
  const result = await processPaymentEvent(payload);
  res.json({ outcome: result });
});

// Owner oversight.
paymentsRouter.get('/payments', authenticate, requireRole('BUSINESS_OWNER'), async (req, res) => {
  const q = PageQuery.extend({ status: z.enum(['PENDING', 'SUCCEEDED', 'FAILED']).optional() }).parse(req.query);
  const where = q.status ? { status: q.status } : {};
  const [total, rows] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: { application: { select: { id: true, reference: true, customer: { select: { fullName: true, email: true } } } } },
    }),
  ]);
  res.json(
    paged(
      rows.map((p) => ({
        id: p.id, provider: p.provider, providerReference: p.providerReference, amountMinor: p.amountMinor,
        currency: p.currency, status: p.status, failureReason: p.failureReason, createdAt: p.createdAt,
        confirmedAt: p.confirmedAt, application: { id: p.application.id, reference: p.application.reference },
        customer: p.application.customer,
      })),
      total, q.page, q.pageSize,
    ),
  );
});
