import { z } from 'zod';

export const EDUCATION_LEVELS = ['HIGH_SCHOOL', 'DIPLOMA', 'BACHELORS', 'MASTERS', 'PHD'] as const;
export const LANGUAGE_TESTS = ['IELTS', 'TOEFL', 'PTE', 'CELPIP', 'GOETHE', 'OTHER', 'NONE'] as const;
export const JOB_OFFER = ['YES', 'NO', 'UNSURE'] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

/** Full profile required at submission. Collects only data needed for scoring. */
export const ProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    dateOfBirth: isoDate,
    nationality: z.string().trim().min(2).max(80),
    countryOfResidence: z.string().trim().min(2).max(80),
    educationLevel: z.enum(EDUCATION_LEVELS),
    fieldOfStudy: z.string().trim().max(120).default(''),
    occupation: z.string().trim().min(2).max(120),
    workYears: z.number().min(0).max(60),
    languageTest: z.enum(LANGUAGE_TESTS),
    /** Overall result expressed on an IELTS-equivalent 0–9 scale. Null when no test. */
    languageScore: z.number().min(0).max(9).nullable(),
    availableFunds: z.number().min(0).max(1_000_000_000),
    fundsCurrency: z.string().trim().length(3).toUpperCase(),
    preferredDestinations: z.array(z.string().trim().min(2).max(60)).max(10).default([]),
    jobOffer: z.enum(JOB_OFFER),
    jobOfferCountry: z.string().trim().max(60).default(''),
    notes: z.string().trim().max(2000).default(''),
    consent: z.literal(true, { error: 'Consent is required to submit' }),
  })
  .superRefine((p, ctx) => {
    const dob = new Date(`${p.dateOfBirth}T00:00:00Z`);
    if (Number.isNaN(dob.getTime()) || dob > new Date()) {
      ctx.addIssue({ code: 'custom', path: ['dateOfBirth'], message: 'Invalid date of birth' });
    }
    if (p.languageTest === 'NONE' && p.languageScore !== null) {
      ctx.addIssue({ code: 'custom', path: ['languageScore'], message: 'Leave empty when no test was taken' });
    }
    if (p.languageTest !== 'NONE' && p.languageScore === null) {
      ctx.addIssue({ code: 'custom', path: ['languageScore'], message: 'Language score is required' });
    }
    if (p.jobOffer === 'YES' && !p.jobOfferCountry) {
      ctx.addIssue({ code: 'custom', path: ['jobOfferCountry'], message: 'Country of the job offer is required' });
    }
  });

export type Profile = z.infer<typeof ProfileSchema>;

/** Drafts may be partial but every present field must still be well-formed. */
export const DraftProfileSchema = z
  .object({
    fullName: z.string().trim().max(120),
    dateOfBirth: z.union([isoDate, z.literal('')]),
    nationality: z.string().trim().max(80),
    countryOfResidence: z.string().trim().max(80),
    educationLevel: z.enum(EDUCATION_LEVELS),
    fieldOfStudy: z.string().trim().max(120),
    occupation: z.string().trim().max(120),
    workYears: z.number().min(0).max(60),
    languageTest: z.enum(LANGUAGE_TESTS),
    languageScore: z.number().min(0).max(9).nullable(),
    availableFunds: z.number().min(0).max(1_000_000_000),
    fundsCurrency: z.string().trim().max(3).toUpperCase(),
    preferredDestinations: z.array(z.string().trim().max(60)).max(10),
    jobOffer: z.enum(JOB_OFFER),
    jobOfferCountry: z.string().trim().max(60),
    notes: z.string().trim().max(2000),
    consent: z.boolean(),
  })
  .partial()
  .strict();

export type DraftProfile = z.infer<typeof DraftProfileSchema>;

/** Inputs the scoring engine reads. Values are null when unknown. */
export interface ScoringInputs {
  age: number | null;
  educationLevel: string | null;
  workYears: number | null;
  languageScore: number | null;
  fundsUsd: number | null;
  jobOfferCountry: string | null;
  nationality: string | null;
  countryOfResidence: string | null;
  [key: string]: string | number | null;
}

export function ageOn(dateOfBirth: string, asOf: Date): number | null {
  const dob = new Date(`${dateOfBirth}T00:00:00Z`);
  if (Number.isNaN(dob.getTime())) return null;
  let age = asOf.getUTCFullYear() - dob.getUTCFullYear();
  const m = asOf.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && asOf.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

/**
 * Derive scoring inputs from a submitted profile snapshot. Age is computed as of
 * the snapshot's submission time so results are reproducible later.
 */
export function deriveInputs(
  profile: Partial<Profile>,
  asOf: Date,
  fxToUsd: Record<string, number>,
): ScoringInputs {
  const rate = profile.fundsCurrency ? fxToUsd[profile.fundsCurrency] : undefined;
  let jobOfferCountry: string | null = null;
  if (profile.jobOffer === 'YES') jobOfferCountry = profile.jobOfferCountry || null;
  else if (profile.jobOffer === 'NO') jobOfferCountry = '';
  return {
    age: profile.dateOfBirth ? ageOn(profile.dateOfBirth, asOf) : null,
    educationLevel: profile.educationLevel ?? null,
    workYears: typeof profile.workYears === 'number' ? profile.workYears : null,
    languageScore: typeof profile.languageScore === 'number' ? profile.languageScore : null,
    fundsUsd:
      typeof profile.availableFunds === 'number' && rate !== undefined
        ? Math.round(profile.availableFunds * rate * 100) / 100
        : null,
    jobOfferCountry,
    nationality: profile.nationality ?? null,
    countryOfResidence: profile.countryOfResidence ?? null,
  };
}
