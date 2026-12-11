import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { notFound } from '../lib/errors.js';
import { transition } from './workflow.js';

export const WebhookPayloadSchema = z.object({
  eventId: z.string().min(8).max(100),
  providerReference: z.string().min(4).max(100),
  status: z.enum(['succeeded', 'failed']),
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
  failureReason: z.string().max(200).optional(),
});
export type WebhookPayload = z.infer<typeof WebhookPayloadSchema>;

export type PaymentOutcome = 'CONFIRMED' | 'FAILED' | 'DUPLICATE' | 'REJECTED_MISMATCH';

/**
 * Apply a VERIFIED provider event. Idempotent: the same event id, or any event
 * for an already-settled payment, never credits twice (FR-07).
 */
export async function processPaymentEvent(payload: WebhookPayload): Promise<PaymentOutcome> {
  try {
    return await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({ where: { providerReference: payload.providerReference } });
      if (!payment) throw notFound('Payment');

      const seen = await tx.paymentEvent.findUnique({ where: { providerEventId: payload.eventId } });
      if (seen) return 'DUPLICATE';
      await tx.paymentEvent.create({
        data: { providerEventId: payload.eventId, paymentId: payment.id, payload: payload as Prisma.InputJsonValue },
      });

      if (payment.status !== 'PENDING') {
        await audit(tx, null, 'PAYMENT_EVENT_IGNORED', 'payment', payment.id, { reason: 'already settled', status: payment.status });
        return 'DUPLICATE';
      }

      if (payload.status === 'failed') {
        await tx.payment.updateMany({
          where: { id: payment.id, status: 'PENDING' },
          data: { status: 'FAILED', failureReason: payload.failureReason ?? 'Declined by provider' },
        });
        await audit(tx, null, 'PAYMENT_FAILED', 'payment', payment.id, { applicationId: payment.applicationId });
        return 'FAILED'; // application stays PAYMENT_PENDING
      }

      // Server-side confirmation of amount, currency and reference.
      const matches =
        payload.amountMinor === payment.amountMinor &&
        payload.currency.toUpperCase() === payment.currency &&
        payment.amountMinor === env.ASSESSMENT_FEE_MINOR &&
        payment.currency === env.ASSESSMENT_FEE_CURRENCY;
      if (!matches) {
        await tx.payment.updateMany({
          where: { id: payment.id, status: 'PENDING' },
          data: { status: 'FAILED', failureReason: 'Amount or currency mismatch' },
        });
        await audit(tx, null, 'PAYMENT_MISMATCH', 'payment', payment.id, {
          expected: { amountMinor: payment.amountMinor, currency: payment.currency },
          received: { amountMinor: payload.amountMinor, currency: payload.currency },
        });
        return 'REJECTED_MISMATCH';
      }

      const updated = await tx.payment.updateMany({
        where: { id: payment.id, status: 'PENDING' },
        data: { status: 'SUCCEEDED', confirmedAt: new Date() },
      });
      if (updated.count !== 1) return 'DUPLICATE';
      await audit(tx, null, 'PAYMENT_CONFIRMED', 'payment', payment.id, { applicationId: payment.applicationId });

      const app = await tx.application.findUniqueOrThrow({ where: { id: payment.applicationId } });
      if (app.status === 'PAYMENT_PENDING') {
        await transition(tx, app.id, 'PAYMENT_PENDING', 'SUBMITTED', null, { paymentId: payment.id });
      } else {
        // Paid twice via separate checkouts: keep one status, flag for manual refund.
        await audit(tx, null, 'PAYMENT_EXTRA_FLAGGED', 'payment', payment.id, { applicationStatus: app.status });
      }
      return 'CONFIRMED';
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return 'DUPLICATE';
    throw err;
  }
}
