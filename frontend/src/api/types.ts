export type Role = 'CUSTOMER' | 'REVIEWER' | 'BUSINESS_OWNER';
export type AppStatus =
  | 'DRAFT' | 'PAYMENT_PENDING' | 'SUBMITTED' | 'ASSIGNED' | 'IN_REVIEW' | 'NEEDS_INFORMATION' | 'APPROVED' | 'RELEASED';

export interface User { id: string; email: string; fullName: string; role: Role; canApproveReports: boolean }

export interface Page<T> { items: T[]; page: number; pageSize: number; total: number; totalPages: number }

export interface ApplicationSummary {
  id: string; reference: string; title: string; status: AppStatus; createdAt: string; updatedAt: string;
  documentCount: number; paymentStatus: string | null;
  reviewer: { id: string; fullName: string } | null;
  customer?: { id: string; fullName: string; email: string };
}

export interface Profile {
  fullName?: string; dateOfBirth?: string; nationality?: string; countryOfResidence?: string;
  educationLevel?: string; fieldOfStudy?: string; occupation?: string; workYears?: number;
  languageTest?: string; languageScore?: number | null; availableFunds?: number; fundsCurrency?: string;
  preferredDestinations?: string[]; jobOffer?: string; jobOfferCountry?: string; notes?: string; consent?: boolean;
}

export interface DocumentInfo {
  id: string; category: string; originalName: string; mime: string; size: number;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED'; reason: string | null; uploadedAt: string; verifiedAt: string | null;
}

export interface PaymentInfo {
  id: string; provider: string; providerReference: string; amountMinor: number; currency: string;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED'; failureReason: string | null; createdAt: string; confirmedAt: string | null;
}

export interface ApplicationDetail {
  application: {
    id: string; reference: string; title: string; status: AppStatus; correctionNote: string | null;
    createdAt: string; updatedAt: string;
    customer: { id: string; fullName: string; email: string };
    reviewer: { id: string; fullName: string; email: string } | null;
  };
  profile: { id: string; version: number; data: Profile; submittedAt: string | null; editable: boolean } | null;
  revisions: { id: string; version: number; submittedAt: string | null; createdAt: string }[];
  documents: DocumentInfo[];
  payments: PaymentInfo[];
  reports: { id: string; revision: number; status: string; approvedAt: string | null; releasedAt: string | null; assessmentId: string }[];
  assessments?: { id: string; status: string; createdAt: string; profileRevisionId: string }[];
  timeline: { at: string; from: string | null; to: string | null }[];
  fee: { amountMinor: number; currency: string; mode: string };
}

export interface GateOutcome { id: string; label: string; result: 'PASS' | 'FAIL' | 'UNKNOWN'; resolvedBy: 'AUTO' | 'REVIEWER' }
export interface CriterionOutcome { key: string; weight: number; input: string | number | null; normalized: number; points: number; reason: string }

export interface Recommendation {
  rank: number; pathwayId: string; code: string; destination: string; name: string; eligibility: string; total: number;
  reasons: string[]; gates: GateOutcome[]; criteria: CriterionOutcome[]; reviewerNotes: string | null;
  sourceUrl: string; checkedAt: string | null; stale: boolean; configVersion: number; rulesLabel: string | null;
}

export interface ReportContent {
  applicationReference: string; applicantName: string | null; profileVersion: number; generatedAt: string;
  disclaimer: string; reviewerSummary: string | null; recommendations: Recommendation[];
  exclusions: { code: string; destination: string; name: string; eligibility: string; total: number; reason: string }[];
  shortfallExplanation: string | null;
  missingEvidence: { category: string; document: string; reason: string | null }[];
  limitations: string[];
  sources: { destination: string; pathway: string; url: string; checkedAt: string | null; stale: boolean; configVersion: number }[];
}

export interface Pathway {
  id: string; code: string; destination: string; name: string; description: string; active: boolean;
  sourceUrl: string; checkedAt: string | null; stale: boolean;
  latestPublished: { id: string; version: number; publishedAt: string } | null; draftCount: number; versionCount: number;
}
