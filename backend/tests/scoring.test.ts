import { describe, expect, it } from 'vitest';
import { RulesSchema, WeightsSchema, evaluateGate, scorePathway, type Rules } from '../src/domain/scoring.js';
import { ageOn, deriveInputs, type ScoringInputs } from '../src/domain/profile.js';

export const demoRules: Rules = RulesSchema.parse({
  label: 'test',
  gates: [
    { id: 'language_min', label: 'Language ≥ 6', field: 'languageScore', op: 'gte', value: 6 },
    { id: 'job_offer', label: 'Job offer in Germany', field: 'jobOfferCountry', op: 'eq', value: 'Germany' },
  ],
  criteria: {
    education: { field: 'educationLevel', type: 'map', map: { HIGH_SCHOOL: 0.3, DIPLOMA: 0.5, BACHELORS: 0.8, MASTERS: 0.9, PHD: 1 } },
    experience: { field: 'workYears', type: 'bands', bands: [{ min: 0, value: 0.2 }, { min: 1, value: 0.5 }, { min: 3, value: 0.8 }, { min: 5, value: 1 }] },
    age: { field: 'age', type: 'bands', bands: [{ min: 18, value: 0.8 }, { min: 25, value: 1 }, { min: 33, value: 0.8 }, { min: 40, value: 0.5 }, { min: 45, value: 0.2 }] },
    language: { field: 'languageScore', type: 'bands', bands: [{ min: 0, value: 0 }, { min: 5, value: 0.5 }, { min: 6, value: 0.75 }, { min: 7, value: 0.9 }, { min: 8, value: 1 }] },
    funds: { field: 'fundsUsd', type: 'bands', bands: [{ min: 0, value: 0 }, { min: 5000, value: 0.3 }, { min: 10000, value: 0.6 }, { min: 20000, value: 0.8 }, { min: 30000, value: 1 }] },
  },
  fxToUsd: { USD: 1, EUR: 1.08 },
});
const weights = WeightsSchema.parse({ education: 25, experience: 25, age: 15, language: 20, funds: 15 });

const fixture: ScoringInputs = {
  age: 34, educationLevel: 'BACHELORS', workYears: 5, languageScore: 6.5, fundsUsd: 15000,
  jobOfferCountry: 'Germany', nationality: 'X', countryOfResidence: 'Y',
};

describe('T09 scoring fixture', () => {
  it('25×0.8 + 25×1 + 15×0.8 + 20×0.75 + 15×0.6 = 81', () => {
    const r = scorePathway(demoRules, weights, fixture);
    expect(r.criteria.map((c) => c.normalized)).toEqual([0.8, 1, 0.8, 0.75, 0.6]);
    expect(r.total).toBe(81);
    expect(r.eligibility).toBe('ELIGIBLE');
  });

  it('rejects weights that do not sum to 100, negatives, decimals or extra keys', () => {
    expect(WeightsSchema.safeParse({ education: 25, experience: 25, age: 15, language: 20, funds: 10 }).success).toBe(false);
    expect(WeightsSchema.safeParse({ education: 50, experience: 25, age: -5, language: 20, funds: 10 }).success).toBe(false);
    expect(WeightsSchema.safeParse({ education: 25.5, experience: 24.5, age: 15, language: 20, funds: 15 }).success).toBe(false);
    expect(WeightsSchema.safeParse({ education: 25, experience: 25, age: 15, language: 20, funds: 15, bonus: 0 }).success).toBe(false);
  });

  it('rejects malformed rules (non-ascending bands, value > 1)', () => {
    const bad = structuredClone(demoRules) as unknown as { criteria: { funds: { bands: unknown[] } } };
    bad.criteria.funds.bands = [{ min: 10, value: 0.5 }, { min: 5, value: 0.6 }];
    expect(RulesSchema.safeParse(bad).success).toBe(false);
    const bad2 = structuredClone(demoRules) as unknown as { criteria: { education: { map: Record<string, number> } } };
    bad2.criteria.education.map.PHD = 1.5;
    expect(RulesSchema.safeParse(bad2).success).toBe(false);
  });
});

describe('eligibility gates', () => {
  it('missing data is UNKNOWN, never an automatic pass', () => {
    expect(evaluateGate(demoRules.gates[0], { ...fixture, languageScore: null })).toBe('UNKNOWN');
    const r = scorePathway(demoRules, weights, { ...fixture, languageScore: null });
    expect(r.eligibility).toBe('UNKNOWN');
  });

  it('reviewer can resolve UNKNOWN gates but cannot override a FAIL', () => {
    const resolved = scorePathway(demoRules, weights, { ...fixture, jobOfferCountry: null }, { job_offer: 'PASS' });
    expect(resolved.eligibility).toBe('ELIGIBLE');
    expect(resolved.gates[1].resolvedBy).toBe('REVIEWER');
    const failed = scorePathway(demoRules, weights, { ...fixture, languageScore: 5 }, { language_min: 'PASS' });
    expect(failed.eligibility).toBe('INELIGIBLE');
  });

  it('eq comparison is case-insensitive; empty string fails', () => {
    expect(evaluateGate(demoRules.gates[1], { ...fixture, jobOfferCountry: 'germany' })).toBe('PASS');
    expect(evaluateGate(demoRules.gates[1], { ...fixture, jobOfferCountry: '' })).toBe('FAIL');
  });
});

describe('profile derivation', () => {
  it('computes age as of the snapshot date (reproducible)', () => {
    expect(ageOn('1992-03-15', new Date('2026-03-14T00:00:00Z'))).toBe(33);
    expect(ageOn('1992-03-15', new Date('2026-03-15T00:00:00Z'))).toBe(34);
  });

  it('converts funds with versioned demo rates and marks unknown currencies as null', () => {
    const p = { dateOfBirth: '1992-03-15', availableFunds: 10000, fundsCurrency: 'EUR', jobOffer: 'UNSURE' as const };
    const inputs = deriveInputs(p, new Date('2026-12-01T00:00:00Z'), demoRules.fxToUsd);
    expect(inputs.fundsUsd).toBe(10800);
    expect(inputs.jobOfferCountry).toBeNull();
    expect(deriveInputs({ ...p, fundsCurrency: 'XYZ' }, new Date(), demoRules.fxToUsd).fundsUsd).toBeNull();
  });
});

describe('T11 config versions (pure)', () => {
  it('scoring with a frozen v1 is unaffected by a later v2', () => {
    const v2Weights = WeightsSchema.parse({ education: 10, experience: 40, age: 10, language: 20, funds: 20 }); // = 83
    const v1 = scorePathway(demoRules, weights, fixture).total;
    const v2 = scorePathway(demoRules, v2Weights, fixture).total;
    expect(v1).toBe(81);
    expect(v2).toBe(83);
    expect(scorePathway(demoRules, weights, fixture).total).toBe(81);
  });
});
