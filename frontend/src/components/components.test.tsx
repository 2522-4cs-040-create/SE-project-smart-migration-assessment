import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Pill } from './ui';
import { ReportView, StatusTimeline } from './shared';
import type { ApplicationDetail, ReportContent } from '../api/types';

const report: ReportContent = {
  applicationReference: 'PA-001001', applicantName: 'Test Person', profileVersion: 2, generatedAt: '2026-12-01T00:00:00Z',
  disclaimer: 'Not a probability of visa approval.', reviewerSummary: 'Good fit.',
  recommendations: [{
    rank: 1, pathwayId: 'p1', code: 'CA-FSW', destination: 'Canada', name: 'Federal Skilled Worker', eligibility: 'ELIGIBLE', total: 81,
    reasons: ['Meets all eligibility gates in this rule version'], gates: [], reviewerNotes: null,
    criteria: [{ key: 'education', weight: 25, input: 'BACHELORS', normalized: 0.8, points: 20, reason: 'BACHELORS → 0.8' }],
    sourceUrl: 'https://www.canada.ca/', checkedAt: null, stale: true, configVersion: 1, rulesLabel: 'DEMO',
  }],
  exclusions: [{ code: 'DE-BLUE', destination: 'Germany', name: 'EU Blue Card', eligibility: 'INELIGIBLE', total: 70, reason: 'Does not meet: job offer' }],
  shortfallExplanation: 'Only 1 distinct destination(s) had an eligible pathway.',
  missingEvidence: [], limitations: ['Demo rules.'], sources: [{ destination: 'Canada', pathway: 'FSW', url: 'https://www.canada.ca/', checkedAt: null, stale: true, configVersion: 1 }],
};

describe('ReportView', () => {
  it('shows scores, the disclaimer, the shortfall explanation and exclusions', () => {
    render(<ReportView content={report} status="RELEASED" revision={1} />);
    expect(screen.getByText('Not a probability of visa approval.')).toBeInTheDocument();
    expect(screen.getByText(/Only 1 distinct destination/)).toBeInTheDocument();
    expect(screen.getByLabelText('Score 81 out of 100')).toBeInTheDocument();
    expect(screen.getByText('Does not meet: job offer')).toBeInTheDocument();
  });
});

describe('StatusTimeline', () => {
  it('marks the current step', () => {
    const detail = { application: { status: 'IN_REVIEW' }, timeline: [] } as unknown as ApplicationDetail;
    render(<MemoryRouter><StatusTimeline detail={detail} /></MemoryRouter>);
    expect(screen.getByText('5. In review').closest('li')).toHaveAttribute('aria-current', 'step');
  });
});

describe('Pill', () => {
  it('renders friendly status labels', () => {
    render(<Pill status="PAYMENT_PENDING" />);
    expect(screen.getByText('Awaiting payment')).toBeInTheDocument();
  });
});
