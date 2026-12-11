import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

// HTTP-level guards that do not need a database.
const app = createApp();

describe('HTTP security guards (no database)', () => {
  it('health endpoint responds', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
  });

  it('rejects state-changing requests without a CSRF token', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'a@b.com', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_FAILED');
  });

  it('requires authentication for protected routes', async () => {
    const res = await request(app).get('/api/v1/applications');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('rejects an invalid JWT cookie', async () => {
    const res = await request(app).get('/api/v1/dashboard').set('Cookie', 'access_token=forged.token.value');
    expect(res.status).toBe(401);
  });

  it('T06: webhook with an invalid signature is rejected before any processing', async () => {
    const res = await request(app)
      .post('/api/v1/payments/webhook')
      .set('x-pathway-signature', 'sha256=deadbeef')
      .send({ eventId: 'evt_12345678', providerReference: 'sim_x', status: 'succeeded', amountMinor: 5000, currency: 'USD' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_SIGNATURE');
  });

  it('returns standardized errors for unknown routes', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(Object.keys(res.body).sort()).toEqual(['code', 'details', 'message']);
  });
});
