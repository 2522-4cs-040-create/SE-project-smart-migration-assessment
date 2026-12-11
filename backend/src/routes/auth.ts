import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { AppError, forbidden } from '../lib/errors.js';
import { authenticate, clearSession, currentUser, issueSession } from '../middleware/auth.js';
import { issueCsrf } from '../middleware/csrf.js';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later', details: null },
});

const email = z.string().trim().toLowerCase().email().max(254);
const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');

const SignupSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email,
  password,
  role: z.string().optional(), // only to reject privilege escalation explicitly
});
const LoginSchema = z.object({ email, password: z.string().min(1).max(128) });

// Constant-time-ish dummy hash so unknown emails take as long as wrong passwords.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-1', 10);

export const publicUser = (u: {
  id: string;
  email: string;
  fullName: string;
  role: string;
  canApproveReports: boolean;
}) => ({ id: u.id, email: u.email, fullName: u.fullName, role: u.role, canApproveReports: u.canApproveReports });

authRouter.get('/csrf', (_req, res) => {
  res.json({ csrfToken: issueCsrf(res) });
});

authRouter.post('/signup', authLimiter, async (req, res) => {
  const body = SignupSchema.parse(req.body);
  if (body.role !== undefined && body.role !== 'CUSTOMER') {
    throw forbidden('Public signup can only create customer accounts');
  }
  const exists = await prisma.user.findUnique({ where: { email: body.email } });
  if (exists) throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
  const passwordHash = await bcrypt.hash(body.password, 12);
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: { email: body.email, fullName: body.fullName, passwordHash, role: 'CUSTOMER' },
    });
    await audit(tx, created.id, 'USER_SIGNUP', 'user', created.id);
    return created;
  });
  issueSession(res, user);
  res.status(201).json({ user: publicUser(user) });
});

authRouter.post('/login', authLimiter, async (req, res) => {
  const body = LoginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  const ok = await bcrypt.compare(body.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok || !user.active) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  await prisma.$transaction((tx) => audit(tx, user.id, 'USER_LOGIN', 'user', user.id));
  issueSession(res, user);
  res.json({ user: publicUser(user) });
});

authRouter.post('/logout', (_req, res) => {
  clearSession(res);
  res.status(204).end();
});

authRouter.get('/me', authenticate, (req, res) => {
  res.json({ user: publicUser(currentUser(req)) });
});
