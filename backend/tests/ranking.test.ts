import { describe, expect, it } from 'vitest';
import { rankPathways, type RankablePathway } from '../src/domain/ranking.js';

const p = (code: string, destination: string, total: number, eligibility: RankablePathway['eligibility'] = 'ELIGIBLE'): RankablePathway => ({
  pathwayId: code, code, destination, name: code, total, eligibility,
  reasons: eligibility === 'INELIGIBLE' ? ['Does not meet: X'] : [],
});

describe('T10 ranking', () => {
  it('returns at most three distinct destinations, best pathway per destination', () => {
    const r = rankPathways([
      p('DE-OPP', 'Germany', 70), p('DE-BLUE', 'Germany', 85), p('CA-FSW', 'Canada', 80),
      p('AU-189', 'Australia', 75), p('NZ-SMC', 'New Zealand', 60),
    ]);
    expect(r.recommendations.map((x) => x.code)).toEqual(['DE-BLUE', 'CA-FSW', 'AU-189']);
    expect(r.recommendations.map((x) => x.rank)).toEqual([1, 2, 3]);
    expect(new Set(r.recommendations.map((x) => x.destination)).size).toBe(3);
    expect(r.excluded.find((x) => x.code === 'DE-OPP')?.exclusionReason).toMatch(/higher-ranked Germany/);
    expect(r.excluded.find((x) => x.code === 'NZ-SMC')?.exclusionReason).toMatch(/top 3/);
    expect(r.shortfallExplanation).toBeNull();
  });

  it('excludes ineligible and unknown pathways, even with higher scores', () => {
    const r = rankPathways([p('CA-FSW', 'Canada', 95, 'INELIGIBLE'), p('AU-189', 'Australia', 90, 'UNKNOWN'), p('DE-OPP', 'Germany', 50)]);
    expect(r.recommendations.map((x) => x.code)).toEqual(['DE-OPP']);
    expect(r.excluded.map((x) => x.code).sort()).toEqual(['AU-189', 'CA-FSW']);
    expect(r.shortfallExplanation).toMatch(/Only 1 distinct destination/);
  });

  it('breaks ties deterministically by pathway code regardless of input order', () => {
    const a = rankPathways([p('B-2', 'Beta', 80), p('A-1', 'Alpha', 80), p('C-3', 'Gamma', 80)]);
    const b = rankPathways([p('C-3', 'Gamma', 80), p('B-2', 'Beta', 80), p('A-1', 'Alpha', 80)]);
    expect(a.recommendations.map((x) => x.code)).toEqual(['A-1', 'B-2', 'C-3']);
    expect(b.recommendations.map((x) => x.code)).toEqual(['A-1', 'B-2', 'C-3']);
  });

  it('explains when nothing is eligible instead of inventing options', () => {
    const r = rankPathways([p('CA-FSW', 'Canada', 90, 'INELIGIBLE')]);
    expect(r.recommendations).toHaveLength(0);
    expect(r.shortfallExplanation).toMatch(/No assessed pathway/);
  });
});
