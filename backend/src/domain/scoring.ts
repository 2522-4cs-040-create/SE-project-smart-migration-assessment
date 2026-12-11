import { z } from 'zod';
import type { ScoringInputs } from './profile.js';

/**
 * Scoring engine. Weights and thresholds are DEMONSTRATION values configured by
 * the business owner — not government points and not a visa probability.
 */
export const CRITERIA = ['education', 'experience', 'age', 'language', 'funds'] as const;
export type CriterionKey = (typeof CRITERIA)[number];

const unit = z.number().min(0).max(1);

const MapCriterion = z.object({
  field: z.string().min(1),
  type: z.literal('map'),
  map: z.record(z.string(), unit),
});

const BandsCriterion = z.object({
  field: z.string().min(1),
  type: z.literal('bands'),
  bands: z
    .array(z.object({ min: z.number(), value: unit }))
    .min(1)
    .refine((b) => b.every((x, i) => i === 0 || x.min > b[i - 1].min), 'Band minimums must be strictly ascending'),
});

export const CriterionSchema = z.discriminatedUnion('type', [MapCriterion, BandsCriterion]);

export const GateSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(1).max(200),
  field: z.string().min(1),
  op: z.enum(['gte', 'lte', 'eq', 'in']),
  value: z.union([z.number(), z.string(), z.array(z.string()).min(1)]),
});

export const RulesSchema = z.object({
  label: z.string().max(300).optional(),
  gates: z
    .array(GateSchema)
    .max(20)
    .refine((g) => new Set(g.map((x) => x.id)).size === g.length, 'Gate ids must be unique'),
  criteria: z.object({
    education: CriterionSchema,
    experience: CriterionSchema,
    age: CriterionSchema,
    language: CriterionSchema,
    funds: CriterionSchema,
  }),
  fxToUsd: z.record(z.string().length(3), z.number().positive()).default({ USD: 1 }),
});

export const WeightsSchema = z
  .object({
    education: z.number().int().min(0).max(100),
    experience: z.number().int().min(0).max(100),
    age: z.number().int().min(0).max(100),
    language: z.number().int().min(0).max(100),
    funds: z.number().int().min(0).max(100),
  })
  .strict()
  .refine((w) => CRITERIA.reduce((s, k) => s + w[k], 0) === 100, {
    message: 'Weights must be whole numbers that sum to exactly 100',
  });

export type Rules = z.infer<typeof RulesSchema>;
export type Weights = z.infer<typeof WeightsSchema>;
export type Gate = z.infer<typeof GateSchema>;
export type GateResult = 'PASS' | 'FAIL' | 'UNKNOWN';
export type Eligibility = 'ELIGIBLE' | 'INELIGIBLE' | 'UNKNOWN';

export interface GateOutcome {
  id: string;
  label: string;
  result: GateResult;
  resolvedBy: 'AUTO' | 'REVIEWER';
}

export interface CriterionOutcome {
  key: CriterionKey;
  weight: number;
  input: string | number | null;
  normalized: number;
  points: number;
  reason: string;
}

export interface PathwayResult {
  eligibility: Eligibility;
  total: number;
  gates: GateOutcome[];
  criteria: CriterionOutcome[];
  reasons: string[];
}

const norm = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : v);

export function evaluateGate(gate: Gate, inputs: ScoringInputs): GateResult {
  const raw = inputs[gate.field];
  if (raw === null || raw === undefined) return 'UNKNOWN';
  switch (gate.op) {
    case 'gte':
      return typeof raw === 'number' && typeof gate.value === 'number' ? (raw >= gate.value ? 'PASS' : 'FAIL') : 'UNKNOWN';
    case 'lte':
      return typeof raw === 'number' && typeof gate.value === 'number' ? (raw <= gate.value ? 'PASS' : 'FAIL') : 'UNKNOWN';
    case 'eq':
      return norm(raw) === norm(gate.value) ? 'PASS' : 'FAIL';
    case 'in':
      return Array.isArray(gate.value) && gate.value.map(norm).includes(norm(raw)) ? 'PASS' : 'FAIL';
  }
}

export function normalizeCriterion(
  criterion: z.infer<typeof CriterionSchema>,
  inputs: ScoringInputs,
): { input: string | number | null; normalized: number; reason: string } {
  const input = inputs[criterion.field] ?? null;
  if (input === null) return { input, normalized: 0, reason: `No verified value for ${criterion.field}; scored 0` };
  if (criterion.type === 'map') {
    const key = String(input);
    const value = criterion.map[key];
    if (value === undefined) return { input, normalized: 0, reason: `Value "${key}" is not in the rule table; scored 0` };
    return { input, normalized: value, reason: `${key} → ${value}` };
  }
  if (typeof input !== 'number') return { input, normalized: 0, reason: `Expected a number for ${criterion.field}; scored 0` };
  let chosen: { min: number; value: number } | undefined;
  for (const band of criterion.bands) if (input >= band.min) chosen = band;
  if (!chosen) return { input, normalized: 0, reason: `${input} is below the lowest band (${criterion.bands[0].min}); scored 0` };
  return { input, normalized: chosen.value, reason: `${input} ≥ ${chosen.min} → ${chosen.value}` };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Score one pathway. `resolutions` lets the reviewer decide gates that are
 * UNKNOWN from the data; they cannot override a gate that passed or failed.
 */
export function scorePathway(
  rules: Rules,
  weights: Weights,
  inputs: ScoringInputs,
  resolutions: Record<string, 'PASS' | 'FAIL'> = {},
): PathwayResult {
  const reasons: string[] = [];
  const gates: GateOutcome[] = rules.gates.map((gate) => {
    const auto = evaluateGate(gate, inputs);
    if (auto === 'UNKNOWN' && resolutions[gate.id]) {
      reasons.push(`Reviewer resolved "${gate.label}" as ${resolutions[gate.id]}`);
      return { id: gate.id, label: gate.label, result: resolutions[gate.id], resolvedBy: 'REVIEWER' };
    }
    return { id: gate.id, label: gate.label, result: auto, resolvedBy: 'AUTO' };
  });

  for (const g of gates) {
    if (g.result === 'FAIL') reasons.push(`Does not meet: ${g.label}`);
    if (g.result === 'UNKNOWN') reasons.push(`Needs reviewer resolution: ${g.label}`);
  }

  const eligibility: Eligibility = gates.some((g) => g.result === 'FAIL')
    ? 'INELIGIBLE'
    : gates.some((g) => g.result === 'UNKNOWN')
      ? 'UNKNOWN'
      : 'ELIGIBLE';

  const criteria: CriterionOutcome[] = CRITERIA.map((key) => {
    const { input, normalized, reason } = normalizeCriterion(rules.criteria[key], inputs);
    return { key, weight: weights[key], input, normalized, points: round2(weights[key] * normalized), reason };
  });

  const total = round2(criteria.reduce((sum, c) => sum + c.weight * c.normalized, 0));
  if (eligibility === 'ELIGIBLE') reasons.unshift('Meets all eligibility gates in this rule version');
  return { eligibility, total, gates, criteria, reasons };
}
