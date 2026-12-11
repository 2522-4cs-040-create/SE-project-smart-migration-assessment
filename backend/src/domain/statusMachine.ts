import type { ApplicationStatus } from '@prisma/client';

/** Allowed application status transitions (CLAUDE.md §6). */
export const TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  DRAFT: ['PAYMENT_PENDING'],
  PAYMENT_PENDING: ['SUBMITTED'], // only via confirmed payment; failed payments stay PAYMENT_PENDING
  SUBMITTED: ['ASSIGNED'],
  ASSIGNED: ['IN_REVIEW'],
  IN_REVIEW: ['NEEDS_INFORMATION', 'APPROVED'],
  NEEDS_INFORMATION: ['IN_REVIEW'],
  APPROVED: ['RELEASED'],
  RELEASED: [],
};

export function canTransition(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Statuses in which an assessment may exist / be worked on (requires confirmed payment). */
export const ASSESSABLE_STATUSES: readonly ApplicationStatus[] = ['ASSIGNED', 'IN_REVIEW'];

/** Statuses in which the customer may edit profile data and evidence. */
export const CUSTOMER_EDITABLE_STATUSES: readonly ApplicationStatus[] = ['DRAFT', 'NEEDS_INFORMATION'];
