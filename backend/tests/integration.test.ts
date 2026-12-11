/**
 * End-to-end API tests against a real PostgreSQL database.
 * Runs only when TEST_DATABASE_URL is set. THE DATABASE IS WIPED: point it at a
 * disposable local database, never at your Supabase project.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signPayload } from '../src/domain/paymentSignature.js';

const DB = process.env.TEST_DATABASE_URL;
const PASSWORD = 'Demo@12345';
const PDF = Buffer.from('%PDF-1.4\n%demo\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

describe.skipIf(!DB)('integration (real database)', () => {
  let app: import('express').Express;
  let db: pg.Client;

  type Client = Awaited<ReturnType<typeof client>>;
  async function client() {
    const agent = request.agent(app);
    const csrf = (await agent.get('/api/v1/auth/csrf')).body.csrfToken as string;
    return {
      get: (u: string) => agent.get(`/api/v1${u}`),
      post: (u: string, body: object = {}) => agent.post(`/api/v1${u}`).set('x-csrf-token', csrf).send(body),
      patch: (u: string, body: object = {}) => agent.patch(`/api/v1${u}`).set('x-csrf-token', csrf).send(body),
      upload: (u: string, buf: Buffer, filename: string, contentType: string, category: string) =>
        agent.post(`/api/v1${u}`).set('x-csrf-token', csrf).field('category', category).attach('file', buf, { filename, contentType }),
    };
  }
  async function login(email: string): Promise<Client> {
    const c = await client();
    const res = await c.post('/auth/login', { email, password: PASSWORD });
    expect(res.status).toBe(200);
    return c;
  }

  let customer: Client, customer2: Client, owner: Client, reviewer: Client, reviewer2: Client;
  let appId: string;
  let reviewerId: string;

  beforeAll(async () => {
    db = new pg.Client({ connectionString: DB });
    await db.connect();
    await db.query('drop schema if exists public cascade; create schema public;');
    for (const f of ['schema.sql', 'seed.sql']) {
      await db.query(await readFile(path.resolve(process.cwd(), '../supabase', f), 'utf8'));
    }
    app = (await import('../src/app.js')).createApp();
    [customer, customer2, owner, reviewer, reviewer2] = await Promise.all([
      login('customer@example.com'), login('customer2@example.com'), login('owner@example.com'),
      login('reviewer@example.com'), login('reviewer2@example.com'),
    ]);
    reviewerId = (await db.query(`select id from users where email='reviewer@example.com'`)).rows[0].id;
  });

  afterAll(async () => {
    await db?.end();
    const { prisma } = await import('../src/lib/prisma.js');
    await prisma.$disconnect();
  });

  it('T01 signup/login: creates CUSTOMER, never returns password, rejects bad credentials', async () => {
    const c = await client();
    const res = await c.post('/auth/signup', { fullName: 'New Person', email: '  New.Person@Example.com ', password: 'Passw0rd!' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'new.person@example.com', role: 'CUSTOMER' });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
    expect((await (await client()).post('/auth/signup', { fullName: 'Dup', email: 'NEW.PERSON@example.com', password: 'Passw0rd!' })).status).toBe(409);
    const bad = await (await client()).post('/auth/login', { email: 'new.person@example.com', password: 'wrong-pass1' });
    expect(bad.status).toBe(401);
    const me = await c.get('/auth/me');
    expect(me.body.user.role).toBe('CUSTOMER');
  });

  it('T02 privilege escalation: public owner signup and customer admin actions are denied', async () => {
    const res = await (await client()).post('/auth/signup', { fullName: 'Evil', email: 'evil@example.com', password: 'Passw0rd!', role: 'BUSINESS_OWNER' });
    expect(res.status).toBe(403);
    expect((await customer.post('/reviewers', { fullName: 'X', email: 'x@example.com', password: 'Passw0rd123' })).status).toBe(403);
    expect((await customer.get('/payments')).status).toBe(403);
    expect((await reviewer.post('/pathways', {})).status).toBe(403);
    expect((await customer.get('/pathways')).status).toBe(403);
  });

  it('T04 multiple applications: same customer gets independent records', async () => {
    const list = await customer.get('/applications');
    expect(list.body.items).toHaveLength(1);
    appId = list.body.items[0].id;
    const a = await customer.post('/applications', { title: 'Second plan' });
    const b = await customer.post('/applications', { title: 'Third plan' });
    expect(a.status).toBe(201);
    expect(a.body.application.id).not.toBe(b.body.application.id);
    await customer.upload(`/applications/${a.body.application.id}/documents`, PDF, 'a.pdf', 'application/pdf', 'OTHER');
    const da = await customer.get(`/applications/${a.body.application.id}`);
    const db2 = await customer.get(`/applications/${b.body.application.id}`);
    expect(da.body.documents).toHaveLength(1);
    expect(db2.body.documents).toHaveLength(0);
    expect((await customer.get('/applications')).body.total).toBe(3);
  });

  it('T05 invalid uploads: wrong type, spoofed content and oversize are rejected', async () => {
    const txt = await customer.upload(`/applications/${appId}/documents`, Buffer.from('hello'), 'x.txt', 'text/plain', 'OTHER');
    expect(txt.status).toBe(422);
    const spoof = await customer.upload(`/applications/${appId}/documents`, Buffer.from('MZ....'), 'x.pdf', 'application/pdf', 'OTHER');
    expect(spoof.body.code).toBe('CONTENT_MISMATCH');
    const big = await customer.upload(`/applications/${appId}/documents`, Buffer.concat([PDF, Buffer.alloc(1.5 * 1024 * 1024)]), 'big.pdf', 'application/pdf', 'OTHER');
    expect(big.status).toBe(413);
  });

  it('customer uploads evidence and submits; profile snapshot is frozen', async () => {
    const id = await customer.upload(`/applications/${appId}/documents`, PDF, 'passport.pdf', 'application/pdf', 'IDENTITY');
    expect(id.status).toBe(201);
    expect(id.body.document).not.toHaveProperty('storageKey');
    const edu = await customer.upload(`/applications/${appId}/documents`, PNG, 'degree.png', 'image/png', 'EDUCATION');
    expect(edu.status).toBe(201);
    const sub = await customer.post(`/applications/${appId}/submit`);
    expect(sub.status).toBe(200);
    const detail = await customer.get(`/applications/${appId}`);
    expect(detail.body.application.status).toBe('PAYMENT_PENDING');
    expect(detail.body.profile.submittedAt).not.toBeNull();
    await expect(db.query(`update profile_revisions set profile_json='{}' where application_id=$1`, [appId])).rejects.toThrow(/immutable/);
  });

  it('T03 cross-customer access is denied for applications and documents', async () => {
    expect((await customer2.get(`/applications/${appId}`)).status).toBe(404);
    const docId = (await customer.get(`/applications/${appId}`)).body.documents[0].id;
    expect((await customer2.get(`/documents/${docId}/download`)).status).toBe(404);
    expect((await customer.get(`/documents/${docId}/download`)).status).toBe(200);
    expect((await customer2.patch(`/applications/${appId}`, { title: 'hijack' })).status).toBe(404);
    expect((await customer2.get('/applications')).body.items.every((a: { id: string }) => a.id !== appId)).toBe(true);
  });

  it('T07 unpaid application cannot be assigned or assessed', async () => {
    const res = await owner.post(`/applications/${appId}/assign`, { reviewerId });
    expect(res.status).toBe(409);
  });

  it('T06 payments: failure keeps PAYMENT_PENDING; duplicate/forged callbacks never double-credit', async () => {
    const c1 = await customer.post(`/applications/${appId}/checkout`);
    expect(c1.status).toBe(201);
    expect(c1.body.payment).toMatchObject({ amountMinor: 5000, currency: 'USD', mode: 'SIMULATED' });
    expect((await customer.post(`/payments/${c1.body.payment.providerReference}/simulate`, { outcome: 'failure' })).body.outcome).toBe('FAILED');
    expect((await customer.get(`/applications/${appId}`)).body.application.status).toBe('PAYMENT_PENDING');

    const c2 = await customer.post(`/applications/${appId}/checkout`);
    const ref = c2.body.payment.providerReference;
    const event = { eventId: 'evt_integration_1', providerReference: ref, status: 'succeeded', amountMinor: 5000, currency: 'USD' };
    const raw = JSON.stringify(event);
    const send = (body: string, sig: string) =>
      request(app).post('/api/v1/payments/webhook').set('content-type', 'application/json').set('x-pathway-signature', sig).send(body);

    expect((await send(raw, 'sha256=00')).status).toBe(401);
    const tampered = JSON.stringify({ ...event, amountMinor: 1 });
    expect((await send(tampered, signPayload(raw, 'test-only-webhook-secret-0123456789'))).status).toBe(401);

    const sig = signPayload(raw, 'test-only-webhook-secret-0123456789');
    expect((await send(raw, sig)).body.outcome).toBe('CONFIRMED');
    expect((await send(raw, sig)).body.outcome).toBe('DUPLICATE');
    const again = JSON.stringify({ ...event, eventId: 'evt_integration_2' });
    expect((await send(again, signPayload(again, 'test-only-webhook-secret-0123456789'))).body.outcome).toBe('DUPLICATE');

    const rows = await db.query(`select status from payments where application_id=$1 order by created_at`, [appId]);
    expect(rows.rows.map((r) => r.status)).toEqual(['FAILED', 'SUCCEEDED']);
    const audits = await db.query(`select count(*)::int n from audit_logs where action='STATUS_CHANGE' and entity_id=$1 and metadata->>'to'='SUBMITTED'`, [appId]);
    expect(audits.rows[0].n).toBe(1);
    expect((await customer.get(`/applications/${appId}`)).body.application.status).toBe('SUBMITTED');
  });

  it('wrong amount from the provider is rejected (server confirms amount/currency)', async () => {
    const other = (await customer.get('/applications')).body.items.find((a: { title: string }) => a.title === 'Second plan');
    await customer.patch(`/applications/${other.id}`, {
      profile: {
        fullName: 'Ayesha Customer', dateOfBirth: '1992-03-15', nationality: 'Pakistan', countryOfResidence: 'Pakistan',
        educationLevel: 'MASTERS', occupation: 'Engineer', workYears: 2, languageTest: 'NONE', languageScore: null,
        availableFunds: 1000, fundsCurrency: 'USD', jobOffer: 'UNSURE', consent: true,
      },
    });
    expect((await customer.post(`/applications/${other.id}/submit`)).status).toBe(200);
    const ref = (await customer.post(`/applications/${other.id}/checkout`)).body.payment.providerReference;
    const raw = JSON.stringify({ eventId: 'evt_mismatch_1', providerReference: ref, status: 'succeeded', amountMinor: 100, currency: 'USD' });
    const res = await request(app).post('/api/v1/payments/webhook').set('content-type', 'application/json')
      .set('x-pathway-signature', signPayload(raw, 'test-only-webhook-secret-0123456789')).send(raw);
    expect(res.body.outcome).toBe('REJECTED_MISMATCH');
    expect((await customer.get(`/applications/${other.id}`)).body.application.status).toBe('PAYMENT_PENDING');
  });

  let assessmentId: string;

  it('T08 assignment: only owner assigns; unassigned reviewer is denied', async () => {
    expect((await reviewer.post(`/applications/${appId}/assign`, { reviewerId })).status).toBe(403);
    expect((await owner.post(`/applications/${appId}/assign`, { reviewerId })).status).toBe(200);
    expect((await reviewer2.get(`/applications/${appId}`)).status).toBe(404);
    expect((await reviewer2.post(`/applications/${appId}/assessments`)).status).toBe(403);
    const docId = (await reviewer.get(`/applications/${appId}`)).body.documents[0].id;
    expect((await reviewer2.patch(`/documents/${docId}/verification`, { status: 'VERIFIED' })).status).toBe(403);
    expect((await reviewer.get('/applications')).body.items.map((a: { id: string }) => a.id)).toEqual([appId]);
    expect((await reviewer2.get('/applications')).body.items).toHaveLength(0);
  });

  it('assessment freezes versions, calculates on server (fixture = 81) and gates the report on evidence', async () => {
    const res = await reviewer.post(`/applications/${appId}/assessments`);
    expect(res.status).toBe(201);
    assessmentId = res.body.assessment.id;
    expect((await reviewer.get(`/applications/${appId}`)).body.application.status).toBe('IN_REVIEW');

    const calc = await reviewer.post(`/assessments/${assessmentId}/calculate`, { notes: 'First pass' });
    expect(calc.status).toBe(200);
    const ca = calc.body.results.find((r: { code: string }) => r.code === 'CA-FSW');
    expect(ca.total).toBe(81);
    expect(ca.eligibility).toBe('ELIGIBLE');
    expect(calc.body.results.find((r: { code: string }) => r.code === 'DE-BLUE').eligibility).toBe('INELIGIBLE');

    const blocked = await reviewer.post(`/assessments/${assessmentId}/report`);
    expect(blocked.status).toBe(422);
    expect(blocked.body.code).toBe('EVIDENCE_UNRESOLVED');

    const docs = (await reviewer.get(`/applications/${appId}`)).body.documents;
    expect((await reviewer.patch(`/documents/${docs[0].id}/verification`, { status: 'REJECTED' })).status).toBe(400);
    for (const d of docs) expect((await reviewer.patch(`/documents/${d.id}/verification`, { status: 'VERIFIED' })).status).toBe(200);
  });

  it('T14 corrections: new profile revision invalidates the draft assessment', async () => {
    expect((await reviewer.post(`/applications/${appId}/request-information`, { message: 'Please upload your latest IELTS result.' })).status).toBe(200);
    const d = await customer.get(`/applications/${appId}`);
    expect(d.body.application.status).toBe('NEEDS_INFORMATION');
    expect(d.body.application.correctionNote).toMatch(/IELTS/);
    expect((await customer.patch(`/applications/${appId}`, { profile: { languageScore: 7 } })).status).toBe(200);
    expect((await customer.upload(`/applications/${appId}/documents`, PDF, 'ielts.pdf', 'application/pdf', 'LANGUAGE')).status).toBe(201);
    expect((await customer.post(`/applications/${appId}/submit`)).status).toBe(200);

    const after = await reviewer.get(`/applications/${appId}`);
    expect(after.body.application.status).toBe('IN_REVIEW');
    expect(after.body.assessments.find((a: { id: string }) => a.id === assessmentId).status).toBe('INVALIDATED');
    const versions = await db.query(`select version from profile_revisions where application_id=$1 and submitted_at is not null order by version`, [appId]);
    expect(versions.rows.map((r) => r.version)).toEqual([1, 2]);
    expect((await reviewer.post(`/assessments/${assessmentId}/calculate`)).status).toBe(409);
  });

  let reportId: string;

  it('T10 ranking via API: distinct destinations, ineligible excluded, stable tie-break', async () => {
    const res = await reviewer.post(`/applications/${appId}/assessments`);
    assessmentId = res.body.assessment.id;
    const docs = (await reviewer.get(`/applications/${appId}`)).body.documents;
    for (const d of docs.filter((x: { verificationStatus: string }) => x.verificationStatus === 'PENDING')) {
      await reviewer.patch(`/documents/${d.id}/verification`, { status: 'VERIFIED' });
    }
    const calc = await reviewer.post(`/assessments/${assessmentId}/calculate`, { notes: 'Updated language result verified.' });
    // AU-189 84 and CA-FSW 84 tie → code order; DE-OPP 82; DE-BLUE ineligible.
    expect(calc.body.ranking.recommendations.map((r: { code: string; total: number }) => [r.code, r.total])).toEqual([
      ['AU-189', 84], ['CA-FSW', 84], ['DE-OPP', 82],
    ]);
    expect(calc.body.ranking.excluded.map((e: { code: string }) => e.code)).toEqual(['DE-BLUE']);

    const rep = await reviewer.post(`/assessments/${assessmentId}/report`, { summary: 'Strong skilled-worker profile.' });
    expect(rep.status).toBe(201);
    reportId = rep.body.report.id;
    expect(rep.body.report.contentJson.recommendations).toHaveLength(3);
    expect(rep.body.report.contentJson.disclaimer).toMatch(/not a probability of visa approval/);
  });

  it('T12 approval gate: draft hidden from customer; explicit authorized approval then release', async () => {
    expect((await customer.get(`/reports/${reportId}`)).status).toBe(404);
    expect((await reviewer2.post(`/reports/${reportId}/approve`, { confirm: true })).status).toBe(403);
    expect((await reviewer.post(`/reports/${reportId}/release`)).status).toBe(409);
    expect((await reviewer.post(`/reports/${reportId}/approve`, {})).status).toBe(400);
    expect((await reviewer.post(`/reports/${reportId}/approve`, { confirm: true })).status).toBe(200);
    expect((await customer.get(`/reports/${reportId}`)).status).toBe(404);
    expect((await reviewer.post(`/reports/${reportId}/release`)).status).toBe(200);

    const seen = await customer.get(`/reports/${reportId}`);
    expect(seen.status).toBe(200);
    expect(seen.body.report.status).toBe('RELEASED');
    expect(seen.body.report.approvedBy.fullName).toBe('Sara Reviewer');
    expect((await customer2.get(`/reports/${reportId}`)).status).toBe(404);
    expect((await customer.get(`/applications/${appId}`)).body.application.status).toBe('RELEASED');
    await expect(db.query(`update reports set content_json='{}' where id=$1`, [reportId])).rejects.toThrow(/immutable/);
  });

  it('T11 publishing a new config version does not alter historical scores', async () => {
    const pathways = (await owner.get('/pathways')).body.items;
    const ca = pathways.find((p: { code: string }) => p.code === 'CA-FSW');
    const v1 = (await owner.get(`/pathways/${ca.id}/configs`)).body.items[0];
    const bad = await owner.post(`/pathways/${ca.id}/configs`, { rules: v1.rulesJson, weights: { education: 50, experience: 50, age: 50, language: 0, funds: 0 } });
    expect(bad.status).toBe(400);
    const draft = await owner.post(`/pathways/${ca.id}/configs`, { rules: v1.rulesJson, weights: { education: 10, experience: 40, age: 10, language: 20, funds: 20 } });
    expect(draft.status).toBe(201);
    expect(draft.body.config.version).toBe(2);
    expect((await owner.post(`/configs/${draft.body.config.id}/publish`)).status).toBe(200);
    expect((await owner.post(`/configs/${draft.body.config.id}/publish`)).status).toBe(409);
    await expect(db.query(`update score_configs set weights_json='{}' where id=$1`, [v1.id])).rejects.toThrow(/immutable/);

    const a = await reviewer.get(`/assessments/${assessmentId}`);
    const caScore = a.body.scores.find((s: { pathway: { code: string } }) => s.pathway.code === 'CA-FSW');
    expect(caScore.total).toBe(84);
    expect(caScore.scoreConfigId).toBe(v1.id);
    const report = await customer.get(`/reports/${reportId}`);
    expect(report.body.report.content.recommendations.find((r: { code: string }) => r.code === 'CA-FSW').total).toBe(84);
  });

  it('T13 dashboards: role counts match the database', async () => {
    const counts = (await db.query(`select status, count(*)::int n from applications group by status`)).rows;
    const n = (s: string) => counts.find((c) => c.status === s)?.n ?? 0;
    const total = counts.reduce((s, c) => s + c.n, 0);
    const o = (await owner.get('/dashboard')).body;
    expect(o.totals.total).toBe(total);
    expect(o.totals.completed).toBe(n('RELEASED'));
    expect(o.totals.pending).toBe(n('SUBMITTED'));
    expect(o.totals.confirmedPayments).toBe(1);
    expect(o.reviewerWorkload.find((r: { email: string }) => r.email === 'reviewer@example.com').completed).toBe(1);

    const cu = (await customer.get('/dashboard')).body;
    expect(cu.totals.total).toBe(3);
    expect(cu.totals.completed).toBe(1);
    expect(cu.releasedReports).toHaveLength(1);
    const cu2 = (await customer2.get('/dashboard')).body;
    expect(cu2.totals.total).toBe(1);
    expect(cu2.releasedReports).toHaveLength(0);
    const rv = (await reviewer.get('/dashboard')).body;
    expect(rv.totals).toMatchObject({ assigned: 1, completed: 1, pending: 0 });
  });

  it('T15 end-to-end: brand-new customer from signup through payment, assessment and release', async () => {
    const c = await client();
    expect((await c.post('/auth/signup', { fullName: 'Zara Demo', email: 'zara@example.com', password: 'Passw0rd!' })).status).toBe(201);
    const created = await c.post('/applications', { title: 'E2E plan' });
    const id = created.body.application.id;
    expect((await c.post(`/applications/${id}/submit`)).body.code).toBe('PROFILE_INCOMPLETE');
    await c.patch(`/applications/${id}`, {
      profile: {
        fullName: 'Zara Demo', dateOfBirth: '1996-06-01', nationality: 'India', countryOfResidence: 'UAE',
        educationLevel: 'MASTERS', fieldOfStudy: 'Data Science', occupation: 'Analyst', workYears: 3,
        languageTest: 'IELTS', languageScore: 8, availableFunds: 25000, fundsCurrency: 'EUR',
        preferredDestinations: ['Germany'], jobOffer: 'YES', jobOfferCountry: 'Germany', notes: '', consent: true,
      },
    });
    await c.upload(`/applications/${id}/documents`, PDF, 'id.pdf', 'application/pdf', 'IDENTITY');
    await c.upload(`/applications/${id}/documents`, PDF, 'degree.pdf', 'application/pdf', 'EDUCATION');
    expect((await c.post(`/applications/${id}/submit`)).status).toBe(200);
    const ref = (await c.post(`/applications/${id}/checkout`)).body.payment.providerReference;
    expect((await c.post(`/payments/${ref}/simulate`, { outcome: 'success' })).body.outcome).toBe('CONFIRMED');
    expect((await owner.post(`/applications/${id}/assign`, { reviewerId })).status).toBe(200);
    const aid = (await reviewer.post(`/applications/${id}/assessments`)).body.assessment.id;
    for (const d of (await reviewer.get(`/applications/${id}`)).body.documents) {
      await reviewer.patch(`/documents/${d.id}/verification`, { status: 'VERIFIED' });
    }
    const calc = await reviewer.post(`/assessments/${aid}/calculate`);
    // New assessments freeze the LATEST published configs: CA-FSW v2 (from T11) now gives 87.
    // AU 90 > DE-OPP 89.5 > CA 87; DE-BLUE (88) loses to the better Germany pathway.
    expect(calc.body.ranking.recommendations.map((r: { code: string; total: number }) => [r.code, r.total])).toEqual([
      ['AU-189', 90], ['DE-OPP', 89.5], ['CA-FSW', 87],
    ]);
    expect(calc.body.ranking.excluded[0]).toMatchObject({ code: 'DE-BLUE', eligibility: 'ELIGIBLE' });
    const rid = (await reviewer.post(`/assessments/${aid}/report`)).body.report.id;
    await reviewer.post(`/reports/${rid}/approve`, { confirm: true });
    await reviewer.post(`/reports/${rid}/release`);
    const final = await c.get(`/reports/${rid}`);
    expect(final.status).toBe(200);
    const timeline = (await c.get(`/applications/${id}`)).body.timeline.map((t: { to: string }) => t.to);
    expect(timeline).toEqual(['DRAFT', 'PAYMENT_PENDING', 'SUBMITTED', 'ASSIGNED', 'IN_REVIEW', 'APPROVED', 'RELEASED']);
  });
});
