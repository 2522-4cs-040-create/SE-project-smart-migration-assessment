import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import { currentUser, requireRole } from '../middleware/auth.js';
import { RulesSchema, WeightsSchema } from '../domain/scoring.js';
import { idParam } from '../services/access.js';

export const pathwaysRouter = Router();

pathwaysRouter.use(['/pathways', '/configs'], requireRole('REVIEWER', 'BUSINESS_OWNER'));

export function isStale(checkedAt: Date | null, now = new Date()): boolean {
  if (!checkedAt) return true;
  return now.getTime() - checkedAt.getTime() > env.PATHWAY_STALE_DAYS * 24 * 60 * 60 * 1000;
}

pathwaysRouter.get('/pathways', async (_req, res) => {
  const rows = await prisma.pathway.findMany({
    orderBy: [{ destination: 'asc' }, { code: 'asc' }],
    include: { configs: { select: { id: true, version: true, publishedAt: true }, orderBy: { version: 'desc' } } },
  });
  res.json({
    items: rows.map((p) => {
      const published = p.configs.find((c) => c.publishedAt);
      return {
        id: p.id, code: p.code, destination: p.destination, name: p.name, description: p.description,
        active: p.active, sourceUrl: p.sourceUrl, checkedAt: p.checkedAt, stale: isStale(p.checkedAt),
        latestPublished: published ?? null,
        draftCount: p.configs.filter((c) => !c.publishedAt).length,
        versionCount: p.configs.length,
      };
    }),
  });
});

const PathwaySchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Use 2–20 letters, digits or dashes'),
  destination: z.string().trim().min(2).max(60),
  name: z.string().trim().min(3).max(150),
  description: z.string().trim().max(1000).default(''),
  sourceUrl: z.string().trim().url().startsWith('https://', 'Official source must use https'),
  checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

pathwaysRouter.post('/pathways', requireRole('BUSINESS_OWNER'), async (req, res) => {
  const user = currentUser(req);
  const body = PathwaySchema.parse(req.body);
  const created = await prisma.$transaction(async (tx) => {
    const p = await tx.pathway.create({
      data: { ...body, checkedAt: body.checkedAt ? new Date(`${body.checkedAt}T00:00:00Z`) : null },
    });
    await audit(tx, user.id, 'PATHWAY_CREATED', 'pathway', p.id, { code: p.code });
    return p;
  });
  res.status(201).json({ pathway: created });
});

const PathwayPatchSchema = z.object({
  active: z.boolean().optional(),
  sourceUrl: PathwaySchema.shape.sourceUrl.optional(),
  checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  description: z.string().trim().max(1000).optional(),
});

pathwaysRouter.patch('/pathways/:id', requireRole('BUSINESS_OWNER'), async (req, res) => {
  const user = currentUser(req);
  const body = PathwayPatchSchema.parse(req.body);
  const existing = await prisma.pathway.findUnique({ where: { id: idParam(req) } });
  if (!existing) throw notFound('Pathway');
  const updated = await prisma.$transaction(async (tx) => {
    const p = await tx.pathway.update({
      where: { id: existing.id },
      data: {
        ...body,
        checkedAt: body.checkedAt === undefined ? undefined : body.checkedAt ? new Date(`${body.checkedAt}T00:00:00Z`) : null,
      },
    });
    await audit(tx, user.id, 'PATHWAY_UPDATED', 'pathway', p.id, body);
    return p;
  });
  res.json({ pathway: updated });
});

pathwaysRouter.get('/pathways/:id/configs', async (req, res) => {
  const pathway = await prisma.pathway.findUnique({ where: { id: idParam(req) } });
  if (!pathway) throw notFound('Pathway');
  const configs = await prisma.scoreConfig.findMany({
    where: { pathwayId: pathway.id },
    orderBy: { version: 'desc' },
    include: { creator: { select: { fullName: true } } },
  });
  res.json({ pathway, items: configs });
});

const ConfigSchema = z.object({ rules: RulesSchema, weights: WeightsSchema });

pathwaysRouter.post('/pathways/:id/configs', requireRole('BUSINESS_OWNER'), async (req, res) => {
  const user = currentUser(req);
  const body = ConfigSchema.parse(req.body); // invalid weights → 400 VALIDATION_ERROR
  const pathway = await prisma.pathway.findUnique({ where: { id: idParam(req) } });
  if (!pathway) throw notFound('Pathway');
  const created = await prisma.$transaction(async (tx) => {
    const last = await tx.scoreConfig.findFirst({ where: { pathwayId: pathway.id }, orderBy: { version: 'desc' } });
    const c = await tx.scoreConfig.create({
      data: {
        pathwayId: pathway.id,
        version: (last?.version ?? 0) + 1,
        rulesJson: body.rules as Prisma.InputJsonValue,
        weightsJson: body.weights as Prisma.InputJsonValue,
        createdBy: user.id,
      },
    });
    await audit(tx, user.id, 'CONFIG_DRAFTED', 'score_config', c.id, { pathwayId: pathway.id, version: c.version });
    return c;
  });
  res.status(201).json({ config: created });
});

pathwaysRouter.post('/configs/:id/publish', requireRole('BUSINESS_OWNER'), async (req, res) => {
  const user = currentUser(req);
  const config = await prisma.scoreConfig.findUnique({ where: { id: idParam(req) } });
  if (!config) throw notFound('Score configuration');
  if (config.publishedAt) throw conflict('ALREADY_PUBLISHED', 'This version is already published and immutable');
  // Re-validate before publishing.
  RulesSchema.parse(config.rulesJson);
  WeightsSchema.parse(config.weightsJson);
  const published = await prisma.$transaction(async (tx) => {
    const c = await tx.scoreConfig.update({ where: { id: config.id }, data: { publishedAt: new Date() } });
    await audit(tx, user.id, 'CONFIG_PUBLISHED', 'score_config', c.id, { pathwayId: c.pathwayId, version: c.version });
    return c;
  });
  res.json({ config: published });
});
