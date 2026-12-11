# Software Requirements Specification
## Pathway — Smart Migration & Relocation Assessment System

| | |
|---|---|
| Version | 1.0 (draft for team and instructor review) |
| Date | 2026-12-07 |
| Status | Implemented in this repository. Test evidence is in `test-results.md` |

---

## 1. Introduction

### 1.1 Purpose
This SRS defines the business, functional and non-functional requirements of Pathway, a web
portal that sells relocation suitability assessments. It is the reference for implementation,
testing and assessment of the academic team project.

### 1.2 Scope
Pathway lets customers submit any number of independent applications with profile data and
evidence, then pay an assessment fee. Authorized reviewers validate the evidence, assess the
selected migration pathways with versioned eligibility gates and weighted suitability scoring,
and approve a report that recommends **at most three distinct eligible destinations**. If fewer
than three destinations are eligible, the report explains why and doesn't invent options.

Pathway does **not** file visa applications, does not provide legal advice, and never presents a
score as a probability of visa approval.

### 1.3 Definitions
| Term | Meaning |
|---|---|
| Application | One customer relocation case with its own profile revisions, evidence, payments, assessments and reports |
| Pathway | A specific migration route for a destination (e.g. Canada Express Entry FSW) |
| Score configuration | A versioned set of eligibility gates, criterion thresholds and weights for one pathway |
| Gate | A hard eligibility rule evaluated as PASS, FAIL or UNKNOWN |
| Suitability score | Σ weight × normalized criterion value (0–100). Internal measure, not government points |
| Release | Making an approved report visible to the customer. Released revisions are immutable |

### 1.4 References
CLAUDE.md (project brief), `intent.md`, `specs.md`, `design.md`, `tasks.md`, `test-results.md`, `release-checklist.md`.

---

## 2. Overall description

### 2.1 Users and roles
| Role | How created | Capabilities |
|---|---|---|
| CUSTOMER | Public signup | Own dashboard; create/edit draft applications; upload evidence; pay; view own status and **released** reports only |
| REVIEWER | Provisioned by owner | Assigned applications only; verify/reject evidence; request information; assess and score; draft reports; approve and release **if granted approval rights** |
| BUSINESS_OWNER | Seeded securely | Manage reviewers and approval rights; assign reviewers; manage pathway catalog and score configs; payment oversight; aggregate dashboard |

### 2.2 Operating environment
Browser SPA (React) → REST API (Node.js/Express) → PostgreSQL hosted on Supabase. Documents
are stored privately through a replaceable storage adapter. Payments go through a replaceable
adapter, which is simulated in the demo.

### 2.3 Constraints and assumptions
- Academic demo: fictional data only; the payment provider is simulated unless the instructor approves a sandbox.
- Seeded pathway rules are demonstration values. Official sources must be verified by people before real use.
- Example weights (education 25, experience 25, age 15, language 20, funds 15) are design choices, not legal criteria.

---

## 3. Business requirements (BRD)

| ID | Business requirement | Rationale |
|---|---|---|
| BR-01 | Offer paid migration suitability assessments | Revenue model of the business |
| BR-02 | Collect customer profiles and supporting evidence securely | Assessments depend on trustworthy, protected data |
| BR-03 | Provide transparent ranked relocation recommendations | Customers must understand why each destination is (not) recommended |
| BR-04 | Require authorized human approval before release | Accountability; no unreviewed automated advice |
| BR-05 | Give the business owner operational visibility and configurable scoring | Manage workload, revenue and rule changes |
| BR-06 | Use permitted, traceable research for selected pathways; exclude filing | Legal and ethical boundaries of the service |

---

## 4. Functional requirements (FRD) and acceptance criteria

### FR-01 Email/password signup and login (BR-02)
The system shall let visitors register with a full name, email and password, and let users sign in and out.
**Acceptance criteria**
1. Email is trimmed, lowercased and must be unique. A duplicate in any letter case is rejected (409).
2. A valid login opens the dashboard for the user's role.
3. Invalid credentials are rejected (401) with a generic message.
4. No API response ever contains a password or password hash.

### FR-02 Fixed roles (BR-04)
**Acceptance criteria**
1. Public signup always creates a CUSTOMER account. Requesting any other role returns 403.
2. Any action forbidden for the caller's role returns 403. Records the caller doesn't own return 404.

### FR-03 Customer dashboard (BR-01)
**Acceptance criteria**
1. Shows the customer's own application counts by status and their released reports.
2. Never shows another customer's data.

### FR-04 Multiple applications (BR-01)
**Acceptance criteria**
1. One customer can create two or more applications.
2. Each application has its own evidence, payments, assessments and reports.

### FR-05 Profile submission (BR-02)
The wizard collects date of birth, nationality, residence, education, field, occupation, work years, language test and score, funds and currency, destination preferences, job offer, notes and consent.
**Acceptance criteria**
1. Drafts can be saved with missing fields. Submission requires all required fields and consent (422 otherwise).
2. Submission stores an immutable profile snapshot (revision). Later corrections create a new revision.

### FR-06 Document management (BR-02)
**Acceptance criteria**
1. Only PDF, JPEG and PNG are accepted, up to a configurable limit (default 10 MB). Content must match the declared type.
2. Files are stored privately. Storage keys are never exposed, and downloads require authorization.
3. The assigned reviewer marks each document VERIFIED or REJECTED. Rejection requires a reason, which the customer sees.

### FR-07 Payment (BR-01)
**Acceptance criteria**
1. Amount and currency come from server configuration and are re-checked against the provider callback and the application reference.
2. Callbacks must carry a valid signature. Duplicate or replayed callbacks never credit twice.
3. Only confirmed payment moves an application to SUBMITTED. Failed payments remain PAYMENT_PENDING.
4. Unpaid applications can't be assigned or assessed.

### FR-08 Reviewer dashboard (BR-04)
**Acceptance criteria**
1. Shows assigned cases and their pending and completed counts.
2. Unassigned cases can't be viewed or acted on.

### FR-09 Evidence validation (BR-02, BR-04)
**Acceptance criteria**
1. The reviewer records findings and can request information (case → NEEDS_INFORMATION with a message).
2. A report can't be drafted while any document is unreviewed, or while required evidence (identity, education) is not verified.

### FR-10 Score configuration (BR-05)
**Acceptance criteria**
1. The owner can draft new versions of a pathway's rules and weights, and publish them.
2. Weights must be whole numbers 0–100 that total exactly 100. Invalid rules or weights are rejected.
3. Published versions are immutable. Assessments freeze the version in effect when they start, so historical results stay reproducible.

### FR-11 Assessment (BR-03)
**Acceptance criteria**
1. The reviewer records gate resolutions (only for UNKNOWN gates), per-pathway notes, evidence references and overall notes.
2. Eligibility and totals are calculated on the server from the frozen profile and frozen rules.
3. Missing data makes a gate UNKNOWN, which never passes automatically.

### FR-12 Recommendations (BR-03)
**Acceptance criteria**
1. Only eligible pathways are ranked: total descending, then stable pathway code ascending.
2. Only the best pathway per destination is kept, up to three destinations.
3. If fewer than three are eligible, an explanation is included and every exclusion is listed with its reason.

### FR-13 Report approval (BR-04)
**Acceptance criteria**
1. Only the assigned reviewer with approval rights can approve, and only with explicit confirmation.
2. The approver and the time are recorded.
3. Customers can't see draft or approved-but-unreleased reports.

### FR-14 Report release (BR-03, BR-04)
**Acceptance criteria**
1. Only an approved report can be released, by an authorized assigned reviewer.
2. The released report shows scores, criterion breakdown, reasons, exclusions, limitations, a disclaimer and official sources with checked dates.
3. The customer can view and print it. Released revisions are immutable, and amendments need a new revision and a new approval.

### FR-15 Owner dashboard (BR-05)
**Acceptance criteria**: shows total, pending (awaiting assignment), in-progress and completed assessments, confirmed payments, and reviewer workload. The counts match the database.

### FR-16 Research catalog (BR-06)
**Acceptance criteria**: every pathway has an official https source URL, a checked date, criteria and versioned rules. Pathways never checked, or checked longer ago than the configured number of days, are flagged for review.

### FR-17 Optional AI draft (BR-04)
**Acceptance criteria (if implemented)**: reviewer-only; output labeled unverified; no automatic approval, score override or release; personal data redacted and consent required. *Status: not implemented (the endpoint returns 501).*

### 4.18 Workflow
`DRAFT → PAYMENT_PENDING → SUBMITTED → ASSIGNED → IN_REVIEW → APPROVED → RELEASED`, with
`IN_REVIEW ⇄ NEEDS_INFORMATION`. Invalid transitions are rejected on the server, and every
transition is audited. Only the owner assigns. Only the assigned, authorized reviewer approves
and releases. A resubmission after a correction invalidates draft scores and unreleased reports.

---

## 5. Non-functional requirements
| Category | Requirement |
|---|---|
| Security | bcrypt password hashing; HttpOnly secure cookies; CSRF protection; rate limiting; server-side authorization on every endpoint; parameterized ORM; validated uploads; signed payment callbacks; audit trail; redacted logs; malware scanning before production |
| Privacy | Consent at submission; only necessary data collected; private storage; retention and deletion policy before production; no real sensitive data in the demo |
| Performance | Typical non-upload API requests under 2 s in the demo environment (to be measured, not claimed) |
| Accessibility | Keyboard navigation, labeled controls, readable contrast, focus indicators |
| Reliability | Transactions for state changes; idempotent payments; backups and restore procedure before production |
| Maintainability | TypeScript modules, linting, automated tests, documented setup |

---

## 6. Data requirements
Tables: users, applications, profile_revisions, documents, payments, payment_events, pathways,
score_configs, assessments, pathway_scores, reports, audit_logs. See `design.md` §2 for the ERD
and `supabase/schema.sql` for the exact DDL. Money is stored as integer minor units.

## 7. External interfaces
REST API under `/api/v1` (see `design.md` §5). Payment provider webhook `POST /api/v1/payments/webhook`
with header `x-pathway-signature: sha256=<hex HMAC of raw body>`.

## 8. Verification
Test cases T01–T15 map to the FRs in `specs.md`. Actual results, commands and dates are recorded in `test-results.md`.
