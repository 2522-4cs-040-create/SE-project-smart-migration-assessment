import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import type { Assessment, Application, Pathway, ScoreConfig } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { AppError, conflict, forbidden, notFound, unprocessable } from '../lib/errors.js';
import type { AuthUser } from '../middleware/auth.js';
import { currentUser, requireRole } from '../middleware/auth.js';
import { canSeeApplication, idParam, loadAssignedApplication } from '../services/access.js';
import { transition } from '../services/workflow.js';
import { deriveInputs, type Profile } from '../domain/profile.js';
import { RulesSchema, WeightsSchema, scorePathway, type GateOutcome, type CriterionOutcome } from '../domain/scoring.js';
import { rankPathways } from '../domain/ranking.js';
import { isStale } from './pathways.js';

export const assessmentsRouter = Router();

/** Evidence categories that must be VERIFIED before a report can be drafted (FR-09). */
export const REQUIRED_EVIDENCE = ['IDENTITY', 'EDUCATION'] as const;

type FrozenConfig = ScoreConfig & { pathway: Pathway };

async function loadAssessment(user: AuthUser, id: string) {
  const a = await prisma.assessment.findUnique({ where: { id }, include: { application: true, profileRevision: true } });
  if (!a) throw notFound('Assessment');
  if (user.role === 'CUSTOMER' || !canSeeApplication(user, a.application)) throw notFound('Assessment');
  return a;
}

function requireAssignedReviewer(user: AuthUser, app: Application) {
  if (user.role !== 'REVIEWER') throw forbidden();
  if (app.reviewerId !== user.id) throw forbidden('This application is not assigned to you');
}

async function frozenConfigs(assessment: Assessment): Promise<FrozenConfig[]> {
  const ids = assessment.frozenConfigIds as string[];
  const configs = await prisma.scoreConfig.findMany({ where: { id: { in: ids } }, include: { pathway: true } });
  return configs.sort((a, b) => a.pathway.code.localeCompare(b.pathway.code));
}

function computeAll(
  configs: FrozenConfig[],
  profile: Partial<Profile>,
  asOf: Date,
  resolutions: Record<string, Record<string, 'PASS' | 'FAIL'>> = {},
) {
  return configs.map((c) => {
    const rules = RulesSchema.parse(c.rulesJson);
    const weights = WeightsSchema.parse(c.weightsJson);
    const inputs = deriveInputs(profile, asOf, rules.fxToUsd);
    return { config: c, inputs, result: scorePathway(rules, weights, inputs, resolutions[c.pathwayId] ?? {}) };
  });
}

// ------------------------------------------------------------ create (freeze versions)
assessmentsRouter.post('/applications/:id/assessments', requireRole('REVIEWER'), async (req, res) => {
  const user = currentUser(req);
  const app = await loadAssignedApplication(user, idParam(req));
  if (app.status !== 'ASSIGNED' && app.status !== 'IN_REVIEW') {
    throw conflict('INVALID_STATE', 'Assessment requires a paid, assigned application');
  }
  const active = await prisma.assessment.findFirst({
    where: { applicationId: app.id, status: { in: ['OPEN', 'CALCULATED'] } },
  });
  if (active) throw conflict('ASSESSMENT_EXISTS', 'An active assessment already exists', { assessmentId: active.id });

  const revision = await prisma.profileRevision.findFirst({
    where: { applicationId: app.id, submittedAt: { not: null } },
    orderBy: { version: 'desc' },
  });
  if (!revision) throw conflict('NO_SUBMITTED_PROFILE', 'No submitted profile to assess');

  const pathways = await prisma.pathway.findMany({
    where: { active: true },
    include: { configs: { where: { publishedAt: { not: null } }, orderBy: { version: 'desc' }, take: 1 } },
  });
  const configIds = pathways.flatMap((p) => p.configs.map((c) => c.id));
  if (configIds.length === 0) throw unprocessable('NO_PUBLISHED_CONFIGS', 'No active pathway has a published score configuration');

  const assessment = await prisma.$transaction(async (tx) => {
    if (app.status === 'ASSIGNED') await transition(tx, app.id, 'ASSIGNED', 'IN_REVIEW', user.id);
    const a = await tx.assessment.create({
      data: {
        applicationId: app.id,
        profileRevisionId: revision.id,
        reviewerId: user.id,
        frozenConfigIds: configIds as Prisma.InputJsonValue,
      },
    });
    await audit(tx, user.id, 'ASSESSMENT_STARTED', 'assessment', a.id, {
      applicationId: app.id, profileVersion: revision.version, configIds,
    });
    return a;
  });
  res.status(201).json({ assessment });
});

assessmentsRouter.get('/applications/:id/assessments', requireRole('REVIEWER', 'BUSINESS_OWNER'), async (req, res) => {
  const user = currentUser(req);
  const app = await prisma.application.findUnique({ where: { id: idParam(req) } });
  if (!app || !canSeeApplication(user, app)) throw notFound('Application');
  const items = await prisma.assessment.findMany({
    where: { applicationId: app.id },
    orderBy: { createdAt: 'desc' },
    include: {
      profileRevision: { select: { version: true } },
      scores: { include: { pathway: { select: { code: true, destination: true, name: true } } } },
    },
  });
  res.json({ items });
});

// ------------------------------------------------------------ detail + gate preview
assessmentsRouter.get('/assessments/:id', requireRole('REVIEWER', 'BUSINESS_OWNER'), async (req, res) => {
  const user = currentUser(req);
  const a = await loadAssessment(user, idParam(req));
  const configs = await frozenConfigs(a);
  const profile = a.profileRevision.profileJson as Partial<Profile>;
  const preview = computeAll(configs, profile, a.profileRevision.submittedAt ?? a.createdAt);
  const [scores, documents, reports] = await Promise.all([
    prisma.pathwayScore.findMany({ where: { assessmentId: a.id }, include: { pathway: true } }),
    prisma.document.findMany({ where: { applicationId: a.applicationId }, orderBy: { uploadedAt: 'asc' } }),
    prisma.report.findMany({ where: { assessmentId: a.id }, orderBy: { revision: 'desc' } }),
  ]);
  res.json({
    assessment: {
      id: a.id, status: a.status, notes: a.notes, createdAt: a.createdAt, updatedAt: a.updatedAt,
      applicationId: a.applicationId, applicationStatus: a.application.status, reviewerId: a.reviewerId,
    },
    profile: { version: a.profileRevision.version, submittedAt: a.profileRevision.submittedAt, data: profile },
    pathways: preview.map(({ config, inputs, result }) => ({
      pathwayId: config.pathwayId, code: config.pathway.code, destination: config.pathway.destination,
      name: config.pathway.name, sourceUrl: config.pathway.sourceUrl, checkedAt: config.pathway.checkedAt,
      stale: isStale(config.pathway.checkedAt), configId: config.id, configVersion: config.version,
      rulesLabel: (config.rulesJson as { label?: string }).label ?? null,
      inputs, autoGates: result.gates,
    })),
    scores: scores.map((s) => ({ ...s, total: Number(s.total) })),
    evidence: {
      documents: documents.map((d) => ({
        id: d.id, category: d.category, originalName: d.originalName, verificationStatus: d.verificationStatus, reason: d.reason,
      })),
      required: REQUIRED_EVIDENCE,
    },
    reports: reports.map((r) => ({ id: r.id, revision: r.revision, status: r.status, approvedAt: r.approvedAt, releasedAt: r.releasedAt })),
  });
});

// ------------------------------------------------------------ calculate (server-side totals)
const CalculateSchema = z.object({
  notes: z.string().trim().max(4000).optional(),
  pathways: z
    .array(
      z.object({
        pathwayId: z.string().uuid(),
        gateResolutions: z.record(z.string(), z.enum(['PASS', 'FAIL'])).default({}),
        notes: z.string().trim().max(2000).optional(),
        evidenceDocumentIds: z.array(z.string().uuid()).max(50).default([]),
      }),
    )
    .default([]),
});

assessmentsRouter.post('/assessments/:id/calculate', requireRole('REVIEWER'), async (req, res) => {
  const user = currentUser(req);
  const a = await loadAssessment(user, idParam(req));
  requireAssignedReviewer(user, a.application);
  if (a.application.status !== 'IN_REVIEW') throw conflict('INVALID_STATE', 'Application is not in review');
  if (a.status !== 'OPEN' && a.status !== 'CALCULATED') {
    throw conflict('ASSESSMENT_CLOSED', `Assessment is ${a.status} and cannot be recalculated`);
  }
  const body = CalculateSchema.parse(req.body ?? {});
  const configs = await frozenConfigs(a);
  const byPathway = new Map(body.pathways.map((p) => [p.pathwayId, p]));
  for (const id of byPathway.keys()) {
    if (!configs.some((c) => c.pathwayId === id)) throw unprocessable('UNKNOWN_PATHWAY', 'Pathway is not part of this assessment');
  }
  const evidenceIds = body.pathways.flatMap((p) => p.evidenceDocumentIds);
  if (evidenceIds.length) {
    const owned = await prisma.document.count({ where: { id: { in: evidenceIds }, applicationId: a.applicationId } });
    if (owned !== new Set(evidenceIds).size) throw unprocessable('INVALID_EVIDENCE', 'Evidence must belong to this application');
  }

  const resolutions = Object.fromEntries(body.pathways.map((p) => [p.pathwayId, p.gateResolutions]));
  const computed = computeAll(
    configs,
    a.profileRevision.profileJson as Partial<Profile>,
    a.profileRevision.submittedAt ?? a.createdAt,
    resolutions,
  );

  await prisma.$transaction(async (tx) => {
    await tx.pathwayScore.deleteMany({ where: { assessmentId: a.id } });
    for (const { config, inputs, result } of computed) {
      const extra = byPathway.get(config.pathwayId);
      await tx.pathwayScore.create({
        data: {
          assessmentId: a.id,
          scoreConfigId: config.id,
          pathwayId: config.pathwayId,
          eligibility: result.eligibility,
          total: new Prisma.Decimal(result.total),
          breakdownJson: { inputs, gates: result.gates, criteria: result.criteria } as unknown as Prisma.InputJsonValue,
          reasons: result.reasons as Prisma.InputJsonValue,
          reviewerNotes: extra?.notes ?? null,
          evidenceDocumentIds: (extra?.evidenceDocumentIds ?? []) as Prisma.InputJsonValue,
        },
      });
    }
    await tx.assessment.update({ where: { id: a.id }, data: { status: 'CALCULATED', notes: body.notes ?? a.notes } });
    await audit(tx, user.id, 'ASSESSMENT_CALCULATED', 'assessment', a.id, {
      results: computed.map((c) => ({ code: c.config.pathway.code, eligibility: c.result.eligibility, total: c.result.total })),
    });
  });

  const ranking = rankPathways(
    computed.map(({ config, result }) => ({
      pathwayId: config.pathwayId, code: config.pathway.code, destination: config.pathway.destination,
      name: config.pathway.name, eligibility: result.eligibility, total: result.total, reasons: result.reasons,
    })),
  );
  res.json({
    results: computed.map(({ config, result }) => ({ pathwayId: config.pathwayId, code: config.pathway.code, ...result })),
    ranking,
  });
});

// ------------------------------------------------------------ draft report
assessmentsRouter.post('/assessments/:id/report', requireRole('REVIEWER'), async (req, res) => {
  const user = currentUser(req);
  const a = await loadAssessment(user, idParam(req));
  requireAssignedReviewer(user, a.application);
  const { summary } = z.object({ summary: z.string().trim().max(4000).optional() }).parse(req.body ?? {});

  const normal = a.status === 'CALCULATED' && a.application.status === 'IN_REVIEW';
  const amendment = a.status === 'FINALIZED' && a.application.status === 'RELEASED';
  if (!normal && !amendment) {
    throw conflict('INVALID_STATE', 'Calculate scores during review before drafting a report');
  }

  const scores = await prisma.pathwayScore.findMany({
    where: { assessmentId: a.id },
    include: { pathway: true, scoreConfig: true },
  });
  if (scores.length === 0) throw conflict('NOT_CALCULATED', 'Calculate scores first');
  const unknown = scores.filter((s) => s.eligibility === 'UNKNOWN');
  if (unknown.length) {
    throw unprocessable('ELIGIBILITY_UNRESOLVED', 'Resolve all unknown eligibility gates before drafting', {
      pathways: unknown.map((s) => s.pathway.code),
    });
  }

  // FR-09: evidence must be resolved.
  const docs = await prisma.document.findMany({ where: { applicationId: a.applicationId } });
  const pending = docs.filter((d) => d.verificationStatus === 'PENDING');
  if (pending.length) {
    throw unprocessable('EVIDENCE_UNRESOLVED', 'Verify or reject every document before drafting the report', {
      documents: pending.map((d) => d.originalName),
    });
  }
  const missing = REQUIRED_EVIDENCE.filter(
    (cat) => !docs.some((d) => d.category === cat && d.verificationStatus === 'VERIFIED'),
  );
  if (missing.length) {
    throw unprocessable('REQUIRED_EVIDENCE_MISSING', 'Required evidence is not verified — request information from the customer', {
      categories: missing,
    });
  }

  const profile = a.profileRevision.profileJson as Partial<Profile>;
  const items = scores.map((s) => {
    const breakdown = s.breakdownJson as unknown as { gates: GateOutcome[]; criteria: CriterionOutcome[] };
    return {
      pathwayId: s.pathwayId, code: s.pathway.code, destination: s.pathway.destination, name: s.pathway.name,
      eligibility: s.eligibility, total: Number(s.total), reasons: s.reasons as string[],
      gates: breakdown.gates, criteria: breakdown.criteria, reviewerNotes: s.reviewerNotes,
      sourceUrl: s.pathway.sourceUrl, checkedAt: s.pathway.checkedAt, stale: isStale(s.pathway.checkedAt),
      configVersion: s.scoreConfig.version,
      rulesLabel: (s.scoreConfig.rulesJson as { label?: string }).label ?? null,
    };
  });
  const ranking = rankPathways(items);

  const content = {
    applicationReference: a.application.reference,
    applicantName: profile.fullName ?? null,
    profileVersion: a.profileRevision.version,
    assessmentId: a.id,
    generatedAt: new Date().toISOString(),
    disclaimer:
      'This is a relocation suitability assessment, not legal advice and not a visa decision. Scores are internal ' +
      'demonstration suitability scores — they are not government points and not a probability of visa approval. ' +
      'Immigration rules change; always confirm with the official source before applying.',
    reviewerSummary: summary ?? a.notes ?? null,
    recommendations: ranking.recommendations,
    exclusions: ranking.excluded.map((e) => ({
      code: e.code, destination: e.destination, name: e.name, eligibility: e.eligibility, total: e.total, reason: e.exclusionReason,
    })),
    shortfallExplanation: ranking.shortfallExplanation,
    missingEvidence: docs
      .filter((d) => d.verificationStatus === 'REJECTED')
      .map((d) => ({ category: d.category, document: d.originalName, reason: d.reason })),
    limitations: [
      'Based only on the information and evidence provided in the submitted profile snapshot.',
      'Pathway rules used here are versioned demonstration rules; official criteria may differ or have changed.',
      'No visa application is filed by this service and no outcome is guaranteed.',
      ...(items.some((i) => i.stale) ? ['One or more pathway sources are due for re-verification (see sources).'] : []),
    ],
    sources: items.map((i) => ({
      destination: i.destination, pathway: i.name, url: i.sourceUrl, checkedAt: i.checkedAt, stale: i.stale, configVersion: i.configVersion,
    })),
  };

  const report = await prisma.$transaction(async (tx) => {
    await tx.report.updateMany({
      where: { applicationId: a.applicationId, status: { in: ['DRAFT', 'APPROVED'] }, releasedAt: null },
      data: { status: 'SUPERSEDED' },
    });
    const last = await tx.report.findFirst({ where: { applicationId: a.applicationId }, orderBy: { revision: 'desc' } });
    const r = await tx.report.create({
      data: {
        assessmentId: a.id,
        applicationId: a.applicationId,
        revision: (last?.revision ?? 0) + 1,
        contentJson: content as unknown as Prisma.InputJsonValue,
        createdBy: user.id,
      },
    });
    await audit(tx, user.id, amendment ? 'REPORT_AMENDMENT_DRAFTED' : 'REPORT_DRAFTED', 'report', r.id, {
      applicationId: a.applicationId, revision: r.revision,
    });
    return r;
  });
  res.status(201).json({ report });
});

// ------------------------------------------------------------ optional AI (not enabled)
assessmentsRouter.post('/assessments/:id/ai-draft', requireRole('REVIEWER'), () => {
  throw new AppError(501, 'NOT_IMPLEMENTED', 'Optional AI drafting is not enabled in this build');
});
