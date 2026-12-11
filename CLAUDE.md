# Smart Migration & Relocation Assessment System

## 1. Project intent and scope
Build a full-stack paid relocation assessment portal for a team of 4–5 students. Customers submit multiple independent applications with evidence and payment. Authorized reviewers validate evidence, assess selected migration pathways, and approve a report recommending up to three distinct eligible destinations. Never promise visa approval. Actual visa filing is out of scope. If fewer than three eligible destinations exist, explain why rather than inventing options.

## 2. Technology and architecture
Use React + Vite + TypeScript + Tailwind CSS, Node.js + Express + TypeScript, PostgreSQL + Prisma, REST APIs, bcrypt password hashing, JWT in secure HttpOnly cookies with CSRF protection, Zod validation, private document storage, and Vitest/Supertest/Playwright. Use a payment provider sandbox or clearly labeled simulated payment adapter for the academic demo, subject to instructor approval. Keep provider integration replaceable. Optional AI runs server-side only. Use a monorepo with frontend/, backend/, docs/ and root Markdown artifacts. Use environment variables, migrations, seed scripts and npm lockfiles. Never commit secrets or real customer evidence.

## 3. BRD — Business requirements
| ID | Requirement |
|---|---|
| BR-01 | Offer paid migration suitability assessments. |
| BR-02 | Collect customer profiles and supporting evidence securely. |
| BR-03 | Provide transparent ranked relocation recommendations. |
| BR-04 | Require authorized human approval before release. |
| BR-05 | Give the business owner operational visibility and configurable scoring. |
| BR-06 | Use permitted, traceable research for selected pathways; exclude filing. |

## 4. Roles and permissions
- CUSTOMER: public signup, own dashboard, create multiple applications, edit drafts, submit evidence, initiate payment, view own status and released reports only.
- REVIEWER: provisioned by owner; access assigned applications only; validate evidence, request corrections, score pathways, draft and approve reports when authorized.
- BUSINESS_OWNER: seeded securely; manage reviewers, assignments, pathway catalog, versioned score configurations, payment oversight and aggregate dashboard. No public privileged signup. Enforce permissions and object ownership server-side on every endpoint.

## 5. Functional requirements and acceptance criteria (FRD)
| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-01 | Email/password signup and login | Unique normalized email; valid login opens role dashboard; invalid credentials rejected; password never returned. |
| FR-02 | Fixed roles | Public signup creates CUSTOMER only; forbidden role actions return 403. |
| FR-03 | Customer dashboard | Shows own application counts, statuses and released reports; no other customer data. |
| FR-04 | Multiple applications | Same customer can create two independent applications with separate evidence, payments and assessments. |
| FR-05 | Profile submission | Required fields validated; draft can be saved; submitted profile snapshot preserved. |
| FR-06 | Document management | PDF/JPEG/PNG up to configurable 10 MB; validate content, private storage, authorized download; reviewer marks verified/rejected with reason. |
| FR-07 | Payment | Server confirms amount, currency and application reference; duplicate callbacks do not double-credit; unpaid cases cannot enter assessment. |
| FR-08 | Reviewer dashboard | Assigned cases and pending/completed counts visible; unassigned cases denied. |
| FR-09 | Evidence validation | Reviewer records findings and requests corrections; assessment cannot finalize with required evidence unresolved. |
| FR-10 | Score configuration | Owner can draft and publish versioned pathway rules; invalid weights rejected; historical results remain reproducible. |
| FR-11 | Assessment | Reviewer records eligibility, criterion scores, notes and evidence references; total calculated on server. |
| FR-12 | Recommendations | Eligible destinations ranked deterministically; maximum three distinct destinations; fewer allowed with explanation. |
| FR-13 | Report approval | Authorized reviewer explicitly approves complete report; approval records actor/time; customer cannot see draft. |
| FR-14 | Report release | Approved report released with scores, reasons, limitations and sources; customer can view/print it. |
| FR-15 | Owner dashboard | Shows total, pending, in-progress and completed assessments plus confirmed payments and reviewer workload. |
| FR-16 | Research catalog | Pathway records include official source URL, checked date, criteria and version; stale rules flagged for review. |
| FR-17 | Optional AI draft | Reviewer requests draft; output labeled unverified; no autonomous approval, scoring override or release. |

## 6. Workflow and status machine
DRAFT → PAYMENT_PENDING → SUBMITTED → ASSIGNED → IN_REVIEW → APPROVED → RELEASED. IN_REVIEW may transition to NEEDS_INFORMATION and return to IN_REVIEW after customer resubmission. Payment confirmation is required for SUBMITTED. Only owner assigns a reviewer; only assigned authorized reviewer approves/releases. Failed payments remain PAYMENT_PENDING. Reject invalid transitions on server; audit each transition. Freeze profile and scoring versions at assessment start; corrections create a new profile revision and invalidate affected draft scores. Released reports are immutable; amendments require a new report revision and approval.

## 7. Pages and UI
Public: landing, signup, login. Customer: dashboard, applications list, new/edit application wizard, application detail, evidence upload, checkout, status timeline, released report. Reviewer: dashboard, assigned queue, case detail, evidence verification, assessment form, report preview/approval. Owner: dashboard, all applications, assignment, reviewer management, payment records, pathways, score configuration. Use responsive navigation, accessible labels, loading/error/empty states, confirmation dialogs and role guards. Customer wizard collects age/date of birth, nationality, residence, education, occupation, work years, language results, available funds/currency, preferences and evidence. Collect only necessary data.

## 8. Scoring and recommendation design
Initial illustrative catalog: Canada, Australia, Germany; select and verify specific pathways before claiming real eligibility. Add more destinations if useful. Each pathway has hard eligibility gates separate from suitability scoring. Unknown eligibility requires reviewer resolution, not automatic pass. Example internal weights: education 25, experience 25, age 15, language 20, funds 15 (sum 100). These are demonstration weights, not government immigration points. Each criterion maps verified inputs to a normalized 0–1 value using versioned thresholds. Total = sum(weight × normalized value). Store input snapshot, rule version, component scores, reasons and reviewer notes. Rank eligible pathways by total descending, then stable pathway ID; retain best pathway per destination and return first three. Explain exclusions and missing evidence. Do not present score as visa probability. Use official immigration sources, dates and human verification; do not fabricate research. Example fixture: 25×0.8 + 25×1 + 15×0.8 + 20×0.75 + 15×0.6 = 81.

## 9. Database design
| Table | Key fields / relationships |
|---|---|
| users | id UUID, email unique, password_hash, role, active, created_at |
| applications | id, customer_id FK users, reviewer_id nullable FK users, status, created_at |
| profile_revisions | id, application_id FK, version, profile_json, submitted_at |
| documents | id, application_id FK, storage_key, mime, size, verification_status, verified_by, reason |
| payments | id, application_id FK, provider_reference unique, amount_minor, currency, status |
| pathways | id, destination, name, active, source_url, checked_at |
| score_configs | id, pathway_id FK, version, rules_json, weights_json, published_at, created_by |
| assessments | id, application_id FK, profile_revision_id FK, reviewer_id FK, status, notes |
| pathway_scores | id, assessment_id FK, score_config_id FK, eligibility, total, breakdown_json, reasons |
| reports | id, assessment_id FK, revision, content_json, status, approved_by, approved_at, released_at |
| audit_logs | id, actor_id FK, action, entity_type, entity_id, metadata, created_at |

One customer has many applications; one application has many profile revisions, documents, payment attempts and assessments. One pathway has many config versions; one assessment has many pathway scores and report revisions. Add foreign keys, indexes on status/owner/reviewer, uniqueness for version pairs, transaction-safe state changes and decimal/integer monetary representation. Never expose storage keys publicly.

## 10. REST API contract
Prefix /api/v1. JSON responses; standardized errors {code,message,details}; pagination for lists. Authenticate all except signup/login and verified payment callback.
| Method / route | Access / purpose |
|---|---|
| POST /auth/signup, /auth/login, /auth/logout | Auth lifecycle |
| GET /auth/me | Current user |
| GET /dashboard | Role-specific aggregates |
| GET, POST /applications | Customer own list/create; owner all; reviewer assigned list |
| GET, PATCH /applications/:id | Authorized detail; customer draft/correction edit |
| POST /applications/:id/submit | Customer submit |
| POST /applications/:id/documents | Customer upload |
| GET /documents/:id/download | Authorized private download |
| PATCH /documents/:id/verification | Assigned reviewer |
| POST /applications/:id/checkout | Customer payment initiation |
| POST /payments/webhook | Verified provider callback |
| GET /payments | Owner oversight |
| POST /applications/:id/assign | Owner |
| POST /applications/:id/request-information | Assigned reviewer |
| GET, POST /pathways | Reviewer/owner read; owner create |
| GET, POST /pathways/:id/configs | Reviewer read; owner create |
| POST /configs/:id/publish | Owner |
| GET, POST /applications/:id/assessments | Assigned reviewer create/read; owner read |
| POST /assessments/:id/calculate | Assigned reviewer |
| POST /assessments/:id/report | Assigned reviewer draft |
| POST /reports/:id/approve, /reports/:id/release | Authorized assigned reviewer |
| GET /reports/:id | Customer only released own; authorized staff |
| GET, POST /reviewers | Owner list/provision |
| POST /assessments/:id/ai-draft | Optional reviewer-only |

## 11. Nonfunctional requirements
Security: password hashing, secure cookies, CSRF, rate limits, authorization, parameterized ORM, validated uploads, malware scanning before production, signed payment callbacks, audit trails and redacted logs. Privacy: consent, minimum necessary data, private storage, retention/deletion policy, no real sensitive data in demo. Performance target: typical non-upload API requests under 2 seconds in demo environment; measure rather than claim. Accessibility: keyboard navigation, labels, readable contrast. Reliability: transactions, idempotency, backups and restore procedure. Maintainability: typed modules, linting, tests, documented setup. AI: redact unnecessary PII, require consent and approved processing before sending evidence; treat documents as untrusted input; no automatic external actions.

## 12. Team and implementation tasks
| Member | Ownership |
|---|---|
| 1 | Auth, RBAC, database foundation, reviewer provisioning |
| 2 | Customer UI, application wizard, evidence management |
| 3 | Reviewer queue, verification, assessment and reports |
| 4 | Owner UI, pathway catalog, scoring and ranking |
| 5 | Payment adapter, integration testing, documentation and deployment |
For four members, share member 5 work among all. Each member tests their module and submits reviewed pull requests. Suggested phases: requirements/design; foundation/auth; customer/payment; reviewer/scoring; integration/report; testing/release; optional AI.

## 13. Required repository artifacts
Create and maintain these exact root files: intent.md (purpose, scope, stakeholders, success criteria); specs.md (BRD, FRD, NFR, acceptance criteria and traceability); design.md (architecture, ERD, state machine, API, UI and security); tasks.md (IDs, owners, dependencies, status); test-results.md (test ID, FR ID, expected, actual, status, evidence); release-checklist.md (verification gates). Also include README.md, .env.example, .gitignore, frontend/, backend/, docs/SRS.md and optionally export SRS to PDF. SRS must explicitly contain BRD, FRD and acceptance criteria. GitHub or Bitbucket required. Do not claim repository created unless actually created.

## 14. Test plan
| Test | Expected result | Initial status |
|---|---|---|
| T01 signup/login | Customer role; invalid password rejected | NOT RUN |
| T02 privilege escalation | Public owner signup denied | NOT RUN |
| T03 cross-customer access | Other application/document/report denied | NOT RUN |
| T04 multiple applications | Independent records and statuses | NOT RUN |
| T05 invalid upload | Invalid type/oversize rejected | NOT RUN |
| T06 payment callback | Invalid signature rejected; duplicate safe | NOT RUN |
| T07 unpaid assessment | Transition blocked | NOT RUN |
| T08 reviewer assignment | Unassigned reviewer denied | NOT RUN |
| T09 scoring fixture | Example yields 81; invalid weights rejected | NOT RUN |
| T10 ranking | Distinct destinations; ineligible excluded; ties stable | NOT RUN |
| T11 config version | Published changes do not alter historical score | NOT RUN |
| T12 approval gate | Draft hidden; approved released report visible | NOT RUN |
| T13 dashboard | Role counts match seeded database | NOT RUN |
| T14 corrections | New revision invalidates affected draft | NOT RUN |
| T15 end-to-end | Signup through payment, assessment and release | NOT RUN |
Record actual commands, outputs, dates and evidence only after execution.

## 15. Release checklist
- [ ] SRS and six required artifacts complete and reviewed.
- [ ] Fresh clone installs and starts using README instructions.
- [ ] Database migrations and demo seed run successfully.
- [ ] Three role dashboards and full workflow demonstrated.
- [ ] Payment mode clearly labeled and instructor-approved.
- [ ] Official pathway sources and rules reviewed; demo rules labeled.
- [ ] RBAC, uploads, approval gate and scoring tests pass.
- [ ] No secrets or real personal documents committed.
- [ ] Build, lint and test commands pass; actual results recorded.
- [ ] Known limitations, deployment URL if applicable, and release tag documented.

## 16. Instructions for Claude Code
First inspect the existing repository and report conflicts. If empty, initialize the monorepo and create required artifacts from this specification. Plan tasks with dependencies before coding. Implement in small vertical slices, starting with auth and database, then customer/payment, reviewer/scoring, owner configuration and report release. Use modular controllers/services/repositories and shared validation/types where useful. Provide seed data for all roles and synthetic applications; configure demo credentials through environment variables or a documented local-only seed process. Add tests with every feature. Run lint, typecheck, build and tests; fix failures and record actual results. Do not silently change scope, install paid services, deploy, or push to a remote without user approval. Ask only when a blocking decision is necessary. Keep documentation synchronized. Never mark unimplemented features or unrun tests complete. Optional AI only after mandatory workflow works.

## 17. Assumptions and open decisions
PERN stack, example destinations, scoring weights, upload limit, sandbox payment, assignment process and report format are proposed design decisions, not explicit assignment mandates. Confirm real pathway scope, fee/currency, payment provider, reviewer authorization policy, retention and hosting with instructor/team. This is a specification, not an implemented or tested application.
