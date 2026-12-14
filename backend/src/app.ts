import express, { Router, type Request } from 'express';
import helmetImport from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimitImport from 'express-rate-limit';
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

// helmet and express-rate-limit ship CommonJS-only type declarations. Depending on
// the compiler's interop mode (local tsc vs. Vercel's builder) the default import
// is either the function itself or a namespace wrapping it under `.default`.
type Unwrap<T> = T extends { default: infer D } ? D : T;
const unwrapDefault = <T>(mod: T): Unwrap<T> =>
  ((mod as { default?: unknown }).default ?? mod) as Unwrap<T>;
const helmet = unwrapDefault(helmetImport);
const rateLimit = unwrapDefault(rateLimitImport);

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
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
