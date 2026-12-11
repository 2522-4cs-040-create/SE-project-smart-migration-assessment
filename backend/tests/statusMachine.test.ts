import { describe, expect, it } from 'vitest';
import { TRANSITIONS, canTransition } from '../src/domain/statusMachine.js';

describe('T07 workflow status machine', () => {
  it('follows DRAFT → PAYMENT_PENDING → SUBMITTED → ASSIGNED → IN_REVIEW → APPROVED → RELEASED', () => {
    const path = ['DRAFT', 'PAYMENT_PENDING', 'SUBMITTED', 'ASSIGNED', 'IN_REVIEW', 'APPROVED', 'RELEASED'] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i], path[i + 1])).toBe(true);
  });

  it('blocks unpaid applications from entering assessment', () => {
    expect(canTransition('DRAFT', 'SUBMITTED')).toBe(false);
    expect(canTransition('PAYMENT_PENDING', 'ASSIGNED')).toBe(false);
    expect(canTransition('PAYMENT_PENDING', 'IN_REVIEW')).toBe(false);
  });

  it('allows the NEEDS_INFORMATION loop only from/to IN_REVIEW', () => {
    expect(canTransition('IN_REVIEW', 'NEEDS_INFORMATION')).toBe(true);
    expect(canTransition('NEEDS_INFORMATION', 'IN_REVIEW')).toBe(true);
    expect(canTransition('ASSIGNED', 'NEEDS_INFORMATION')).toBe(false);
  });

  it('released is terminal and approval cannot be skipped', () => {
    expect(TRANSITIONS.RELEASED).toHaveLength(0);
    expect(canTransition('IN_REVIEW', 'RELEASED')).toBe(false);
  });
});
