import { describe, expect, it } from 'vitest';
import { signPayload, verifySignature } from '../src/domain/paymentSignature.js';

describe('T06 webhook signatures', () => {
  const secret = 'unit-test-secret-123456';
  const body = Buffer.from(JSON.stringify({ eventId: 'evt_1', amountMinor: 5000 }));

  it('accepts a correct signature', () => {
    expect(verifySignature(body, signPayload(body, secret), secret)).toBe(true);
  });

  it('rejects missing, wrong-secret and tampered signatures', () => {
    expect(verifySignature(body, undefined, secret)).toBe(false);
    expect(verifySignature(body, signPayload(body, 'other-secret-abcdefgh'), secret)).toBe(false);
    const tampered = Buffer.from(JSON.stringify({ eventId: 'evt_1', amountMinor: 1 }));
    expect(verifySignature(tampered, signPayload(body, secret), secret)).toBe(false);
  });
});
