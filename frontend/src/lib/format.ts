import type { AppStatus } from '../api/types';

export const STATUS_LABEL: Record<AppStatus, string> = {
  DRAFT: 'Draft',
  PAYMENT_PENDING: 'Awaiting payment',
  SUBMITTED: 'Submitted',
  ASSIGNED: 'Assigned',
  IN_REVIEW: 'In review',
  NEEDS_INFORMATION: 'Needs information',
  APPROVED: 'Approved',
  RELEASED: 'Report released',
};

export const STATUS_ORDER: AppStatus[] = ['DRAFT', 'PAYMENT_PENDING', 'SUBMITTED', 'ASSIGNED', 'IN_REVIEW', 'APPROVED', 'RELEASED'];

export const money = (minor: number, currency: string) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(minor / 100);

export const date = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString() : '—');
export const dateTime = (v: string | null | undefined) => (v ? new Date(v).toLocaleString() : '—');

export const EDUCATION_LABEL: Record<string, string> = {
  HIGH_SCHOOL: 'High school', DIPLOMA: 'Diploma / vocational', BACHELORS: "Bachelor's degree", MASTERS: "Master's degree", PHD: 'Doctorate (PhD)',
};

export const CATEGORY_LABEL: Record<string, string> = {
  IDENTITY: 'Identity (passport/ID)', EDUCATION: 'Education', EMPLOYMENT: 'Employment', LANGUAGE: 'Language test', FUNDS: 'Proof of funds', OTHER: 'Other',
};

export const sizeText = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`);
