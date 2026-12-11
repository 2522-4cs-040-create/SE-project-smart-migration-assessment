# Specifications (BRD · FRD · NFR · Traceability)

The full narrative SRS is in [docs/SRS.md](docs/SRS.md). This file is the compact, traceable version.

## Business requirements (BRD)
| ID | Requirement | Realized by |
|---|---|---|
| BR-01 | Offer paid migration suitability assessments | FR-04, FR-07 |
| BR-02 | Collect customer profiles and supporting evidence securely | FR-05, FR-06, NFR-SEC |
| BR-03 | Provide transparent ranked relocation recommendations | FR-11, FR-12, FR-14 |
| BR-04 | Require authorized human approval before release | FR-13, FR-14 |
| BR-05 | Give the business owner operational visibility and configurable scoring | FR-10, FR-15 |
| BR-06 | Use permitted, traceable research for selected pathways; exclude filing | FR-16 |

## Functional requirements (FRD) with acceptance criteria and traceability
| ID | Requirement | Acceptance criteria | Implementation | Tests |
|---|---|---|---|---|
| FR-01 | Email/password signup and login | Unique normalized email; valid login opens role dashboard; invalid credentials rejected; password never returned | `routes/auth.ts`, `AuthPages.tsx` | T01 |
| FR-02 | Fixed roles | Public signup creates CUSTOMER only; forbidden role actions → 403 | `requireRole`, `routes/auth.ts` | T02 |
| FR-03 | Customer dashboard | Own counts, statuses, released reports only | `routes/dashboard.ts`, `CustomerDashboard.tsx` | T13, T03 |
| FR-04 | Multiple applications | Two independent applications with separate evidence, payments, assessments | `routes/applications.ts` | T04 |
| FR-05 | Profile submission | Required fields validated; drafts saved; submitted snapshot immutable | `domain/profile.ts`, `profile_revisions` trigger, wizard | T15, integration "frozen" |
| FR-06 | Document management | PDF/JPEG/PNG ≤ 10 MB (configurable); content-validated; private; authorized download; verify/reject with reason | `domain/fileValidation.ts`, `routes/documents.ts` | T05, T03 |
| FR-07 | Payment | Server confirms amount, currency and reference; duplicates don't double-credit; unpaid can't be assessed | `services/payments.ts`, `routes/payments.ts` | T06, T07 |
| FR-08 | Reviewer dashboard | Assigned cases and counts; unassigned denied | `routes/dashboard.ts`, `services/access.ts` | T08, T13 |
| FR-09 | Evidence validation | Findings recorded; information requests; report blocked while evidence unresolved | `request-information`, report gate in `routes/assessments.ts` | Integration "gates the report", T14 |
| FR-10 | Score configuration | Draft and publish versioned rules; invalid weights rejected; history reproducible | `domain/scoring.ts`, `routes/pathways.ts`, DB trigger | T09, T11 |
| FR-11 | Assessment | Eligibility, criterion scores, notes, evidence references; total calculated on the server | `POST /assessments/:id/calculate` | T09, T10 |
| FR-12 | Recommendations | Deterministic ranking; max 3 distinct destinations; fewer allowed with explanation | `domain/ranking.ts` | T10 |
| FR-13 | Report approval | Explicit approval by an authorized assigned reviewer; actor and time recorded; customer can't see drafts | `routes/reports.ts` | T12 |
| FR-14 | Report release | Released with scores, reasons, limitations, sources; customer can view and print | `ReportPage.tsx`, `ReportView` | T12, T15 |
| FR-15 | Owner dashboard | Total, pending, in-progress, completed, confirmed payments, reviewer workload | `routes/dashboard.ts`, `OwnerPages.tsx` | T13 |
| FR-16 | Research catalog | Source URL, checked date, criteria, version; stale rules flagged | `pathways` table, `isStale`, `PathwayPages.tsx` | Manual (UI shows "Needs review") |
| FR-17 | Optional AI draft | Output labeled unverified; no autonomous actions | `POST /assessments/:id/ai-draft` → 501 | Not implemented (optional) |

## Workflow requirements
DRAFT → PAYMENT_PENDING → SUBMITTED → ASSIGNED → IN_REVIEW → APPROVED → RELEASED. IN_REVIEW ⇄ NEEDS_INFORMATION.
Invalid transitions are rejected on the server (409 `INVALID_TRANSITION`), and every transition is audited.
Implemented in `domain/statusMachine.ts` and `services/workflow.ts`. Covered by T07, T14 and T15 (the timeline assertion).

## Non-functional requirements (NFR)
| ID | Requirement | How it is met | Verified |
|---|---|---|---|
| NFR-SEC-1 | Password hashing | bcrypt (cost 12; seed uses pgcrypto bf/10) | T01 |
| NFR-SEC-2 | Secure session | JWT in HttpOnly, SameSite=Lax cookie (Secure in production) | HTTP test |
| NFR-SEC-3 | CSRF | Double-submit token header on all state-changing requests except signed webhook | HTTP test |
| NFR-SEC-4 | Rate limits | 20 auth attempts / 15 min; 300 API req/min | Config review |
| NFR-SEC-5 | Authorization | Role guard + object ownership on every route | T02, T03, T08 |
| NFR-SEC-6 | Uploads | Type, magic bytes, size, private storage, nosniff download | T05 |
| NFR-SEC-7 | Signed callbacks | HMAC-SHA256 over raw body, timing-safe compare, idempotent events | T06 |
| NFR-SEC-8 | Audit / redaction | Append-only `audit_logs`; error logs omit bodies and PII | Integration (audit count) |
| NFR-PRIV | Privacy | Consent checkbox at submit; minimal fields; fictional demo data; RLS blocks Supabase public API | Review |
| NFR-PERF | < 2 s typical API | Not formally measured yet. The 17-scenario integration suite (real local DB) completes in about 10 s in total; per-request latency and load testing are still to do | Not verified |
| NFR-A11Y | Keyboard, labels, contrast | Native controls with labels, skip link, focus rings, `aria-current` | Manual + Playwright (uses accessible names) |
| NFR-REL | Transactions, idempotency | All state changes in Prisma transactions; conditional updates; DB triggers | T06, T11, T12 |
| NFR-MAINT | Typed modules, lint, tests | TypeScript strict, ESLint, 50 automated tests | test-results.md |
