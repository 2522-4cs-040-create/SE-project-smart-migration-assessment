import { randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

/**
 * Payment provider adapter. The academic demo uses a clearly labeled SIMULATED
 * provider; swap in a real sandbox (e.g. Stripe test mode) by implementing this
 * interface and verifying that provider's webhook signature.
 */
export interface CheckoutSession {
  provider: string;
  providerReference: string;
  amountMinor: number;
  currency: string;
  checkoutUrl: string;
}

export interface PaymentAdapter {
  readonly name: string;
  createCheckout(input: { applicationId: string }): Promise<CheckoutSession>;
}

export const simulatedAdapter: PaymentAdapter = {
  name: 'SIMULATED',
  async createCheckout() {
    const providerReference = `sim_${randomBytes(12).toString('hex')}`;
    return {
      provider: 'SIMULATED',
      providerReference,
      // Amount and currency always come from server configuration, never the client.
      amountMinor: env.ASSESSMENT_FEE_MINOR,
      currency: env.ASSESSMENT_FEE_CURRENCY,
      checkoutUrl: `/checkout/${providerReference}`,
    };
  },
};

export const paymentAdapter: PaymentAdapter = simulatedAdapter;
