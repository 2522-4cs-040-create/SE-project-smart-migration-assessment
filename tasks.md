# Tasks

Owners follow CLAUDE.md §12: M1 auth/RBAC/DB, M2 customer UI/evidence, M3 reviewer/assessment/reports,
M4 owner/pathways/scoring, M5 payments/testing/docs/deployment (shared by all in a 4-person team).
Status values: **Done** (implemented and tested), **Partial**, **Not started**. Each member should still review their module and open their own PRs.

| ID | Task | Owner | Depends on | Status |
|---|---|---|---|---|
| P-01 | Requirements & design artifacts (intent, specs, design, SRS) | All | — | Done (needs team review) |
| P-02 | Monorepo scaffold, lint, typecheck, test tooling | M5 | — | Done |
| DB-01 | Supabase schema: tables, enums, FKs, indexes, triggers, RLS (`supabase/schema.sql`) | M1 | P-01 | Done |
| DB-02 | Demo seed: users per role, pathway catalog, configs, synthetic drafts (`supabase/seed.sql`) | M1, M4 | DB-01 | Done |
| DB-03 | Prisma client schema mirroring SQL | M1 | DB-01 | Done |
| AUTH-01 | Signup/login/logout/me, bcrypt, JWT cookie | M1 | DB-03 | Done |
| AUTH-02 | CSRF, rate limits, Helmet, error format | M1 | AUTH-01 | Done |
| AUTH-03 | RBAC + object ownership helpers | M1 | AUTH-01 | Done |
| AUTH-04 | Reviewer provisioning and approval rights (owner) | M1 | AUTH-03 | Done |
| CUS-01 | Applications CRUD, draft profile revisions | M2 | AUTH-03 | Done |
| CUS-02 | Profile wizard (5 steps, draft save, consent) | M2 | CUS-01 | Done |
| CUS-03 | Evidence upload/validation/private storage/download/delete | M2 | CUS-01 | Done |
| CUS-04 | Submit/resubmit, status timeline, dashboard | M2 | CUS-01 | Done |
| PAY-01 | Simulated payment adapter, checkout, signed idempotent webhook | M5 | CUS-04 | Done |
| PAY-02 | Real sandbox provider (needs instructor approval) | M5 | PAY-01 | Not started |
| REV-01 | Reviewer dashboard and queue (assigned only) | M3 | AUTH-03 | Done |
| REV-02 | Evidence verification and information requests | M3 | CUS-03 | Done |
| REV-03 | Assessment start (version freeze), gate resolution, server calculation | M3 | SCO-01 | Done |
| REV-04 | Report drafting, approval, release, amendments | M3 | REV-03 | Done |
| SCO-01 | Scoring engine, rules/weights validation, ranking | M4 | P-01 | Done |
| OWN-01 | Owner dashboard, assignment, payments list | M4 | REV-01, PAY-01 | Done |
| OWN-02 | Pathway catalog + versioned score config UI (draft/publish) | M4 | SCO-01 | Done |
| RES-01 | Verify official pathway sources and replace demo thresholds | M4 + team | OWN-02 | Not started (human research required) |
| TST-01 | Unit + HTTP tests | All | — | Done |
| TST-02 | API integration tests T01–T15 against real Postgres | M5 | all features | Done |
| TST-03 | Playwright E2E (full workflow + role guards) | M5 | all features | Done |
| SEC-01 | Malware scanning for uploads | M2 | CUS-03 | Not started (pre-production) |
| OPS-01 | Swap storage adapter to Supabase Storage for hosting | M5 | CUS-03 | Not started |
| OPS-02 | Create GitHub/Bitbucket repository, CI, release tag | M5 | — | Not started (needs team decision) |
| OPS-03 | Deployment (only with approval) | M5 | OPS-01, OPS-02 | Not started |
| AI-01 | Optional AI draft (server-side, consent, labeled unverified) | M3 | REV-04 | Not started (optional) |
| DOC-01 | Export docs/SRS.md to PDF (optional) | M5 | P-01 | Not started |
