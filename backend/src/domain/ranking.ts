import type { Eligibility } from './scoring.js';

export interface RankablePathway {
  pathwayId: string;
  code: string; // stable pathway identifier used for deterministic tie-breaks
  destination: string;
  name: string;
  eligibility: Eligibility;
  total: number;
  reasons: string[];
}

export interface Ranked<T extends RankablePathway> {
  recommendations: (T & { rank: number })[];
  excluded: (T & { exclusionReason: string })[];
  shortfallExplanation: string | null;
}

export const MAX_RECOMMENDATIONS = 3;

/**
 * Deterministic ranking (FR-12): eligible only, total desc then pathway code asc;
 * keep the best pathway per destination; return at most three destinations.
 */
export function rankPathways<T extends RankablePathway>(items: T[]): Ranked<T> {
  const eligible = items
    .filter((p) => p.eligibility === 'ELIGIBLE')
    .sort((a, b) => b.total - a.total || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));

  const recommendations: (T & { rank: number })[] = [];
  const excluded: (T & { exclusionReason: string })[] = [];
  const seen = new Set<string>();

  for (const p of eligible) {
    const dest = p.destination.trim().toLowerCase();
    if (seen.has(dest)) {
      excluded.push({ ...p, exclusionReason: `A higher-ranked ${p.destination} pathway is already recommended` });
    } else if (recommendations.length >= MAX_RECOMMENDATIONS) {
      excluded.push({ ...p, exclusionReason: `Eligible, but outside the top ${MAX_RECOMMENDATIONS} destinations` });
    } else {
      seen.add(dest);
      recommendations.push({ ...p, rank: recommendations.length + 1 });
    }
  }

  for (const p of items) {
    if (p.eligibility === 'INELIGIBLE') {
      const failed = p.reasons.filter((r) => r.startsWith('Does not meet')).join('; ');
      excluded.push({ ...p, exclusionReason: failed || 'Did not meet eligibility gates' });
    } else if (p.eligibility === 'UNKNOWN') {
      excluded.push({ ...p, exclusionReason: 'Eligibility unresolved' });
    }
  }

  let shortfallExplanation: string | null = null;
  if (recommendations.length < MAX_RECOMMENDATIONS) {
    shortfallExplanation =
      recommendations.length === 0
        ? 'No assessed pathway met its eligibility gates, so no destination is recommended. See the exclusions for the specific requirements that were not met.'
        : `Only ${recommendations.length} distinct destination(s) had an eligible pathway. Other pathways were excluded for the reasons listed; we do not add destinations that do not meet the rules.`;
  }
  return { recommendations, excluded, shortfallExplanation };
}
