import { createHmac, timingSafeEqual } from 'node:crypto';

/** HMAC-SHA256 signature over the raw request body: header `x-pathway-signature: sha256=<hex>`. */
export function signPayload(rawBody: string | Buffer, secret: string): string {
  return 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function verifySignature(rawBody: Buffer | undefined, header: string | undefined, secret: string): boolean {
  if (!rawBody || !header) return false;
  const expected = Buffer.from(signPayload(rawBody, secret));
  const given = Buffer.from(header);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
