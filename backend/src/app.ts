import fs from 'node:fs';
import path from 'node:path';
import express, { Router, type Request } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { authenticate } from './middleware/auth.js';
import { csrfProtection } from './middleware/csrf.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { authRouter } from './routes/auth.js';
import { dashboardRouter } from './routes/dashboard.js';
import { applicationsRouter } from './routes/applications.js';
import { documentsRouter } from './routes/documents.js';
import { paymentWebhookRouter, paymentsRouter } from './routes/payments.js';
import { pathwaysRouter } from './routes/pathways.js';
import { assessmentsRouter } from './routes/assessments.js';
import { reportsRouter } from './routes/reports.js';
import { reviewersRouter } from './routes/reviewers.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true }));
  app.use(
    express.json({
      limit: '1mb',
      // Keep the exact bytes for webhook HMAC verification.
      verify: (req, _res, buf) => {
        (req as Request).rawBody = Buffer.from(buf);
      },
    }),
  );
  app.use(cookieParser());
  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: env.NODE_ENV === 'test' ? 10_000 : 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { code: 'RATE_LIMITED', message: 'Too many requests', details: null },
    }),
  );
  app.use(csrfProtection);

  const api = Router();
  api.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  // Public routes: signup/login, verified payment callback.
  api.use('/auth', authRouter);
  api.use(paymentWebhookRouter);
  api.use(paymentsRouter); // each route authenticates itself
  // Everything below requires a valid session.
  api.use(authenticate);
  api.use('/dashboard', dashboardRouter);
  api.use(applicationsRouter);
  api.use(documentsRouter);
  api.use(pathwaysRouter);
  api.use(assessmentsRouter);
  api.use(reportsRouter);
  api.use(reviewersRouter);

  app.use('/api/v1', api);

  // Optional single-service hosting (e.g. Render staging): serve the built SPA
  // from the same origin so SameSite=Lax auth + CSRF cookies keep working.
  if (env.FRONTEND_DIST) {
    const distDir = path.resolve(env.FRONTEND_DIST);
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(distDir, { index: false, maxAge: '1h' }));
      app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
        res.sendFile(indexHtml);
      });
    } else {
      console.warn('FRONTEND_DIST is set but index.html was not found; serving API only.');
    }
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
