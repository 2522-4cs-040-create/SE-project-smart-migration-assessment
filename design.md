# Design

## 1. Architecture
```mermaid
flowchart LR
  B[Browser — React SPA] -- "/api/v1 (cookie + CSRF header)" --> A[Express API]
  P[Payment provider<br/>(simulated adapter)] -- "signed webhook" --> A
  A -- Prisma Client --> D[(Supabase PostgreSQL)]
  A -- private files --> S[(Document storage<br/>local disk adapter)]
```
- **Monorepo** with npm workspaces: `backend/`, `frontend/`, `supabase/`, `docs/`.
- **Backend layers**: `routes/` (HTTP + Zod validation) → `services/` (access control, workflow transitions, payments, storage) → `domain/` (pure logic: status machine, scoring, ranking, profile derivation, upload sniffing, signatures) → `lib/` (Prisma, errors, audit, pagination).
- **Replaceable adapters**: `paymentAdapter.ts` (simulated → real sandbox) and `storage.ts` (local disk → Supabase Storage/S3).
- **Database source of truth**: `supabase/schema.sql`. `prisma/schema.prisma` mirrors it, using `@map` for snake_case names.

## 2. Entity-relationship diagram
```mermaid
erDiagram
  users ||--o{ applications : "customer_id"
  users ||--o{ applications : "reviewer_id"
  applications ||--o{ profile_revisions : has
  applications ||--o{ documents : has
  applications ||--o{ payments : has
  payments ||--o{ payment_events : "verified callbacks"
  applications ||--o{ assessments : has
  profile_revisions ||--o{ assessments : "frozen snapshot"
  pathways ||--o{ score_configs : versions
  assessments ||--o{ pathway_scores : has
  score_configs ||--o{ pathway_scores : "rule version used"
  assessments ||--o{ reports : revisions
  users ||--o{ audit_logs : actor
```
Key constraints: `users.email` is unique and must be lowercase. `(application_id, version)`, `(pathway_id, version)`, `(assessment_id, pathway_id)` and `(application_id, revision)` are all unique, as is `payments.provider_reference` and `payment_events.provider_event_id`. Indexes exist on status, owner and reviewer columns. Money is stored as integer minor units, and scores as `numeric(6,2)`.
Triggers enforce four rules: submitted profiles can't change; published configs can't change; released reports can only move to SUPERSEDED; audit logs are append-only.

## 3. Application state machine
```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> PAYMENT_PENDING: customer submits (profile frozen)
  PAYMENT_PENDING --> PAYMENT_PENDING: payment failed
  PAYMENT_PENDING --> SUBMITTED: verified payment confirmed
  SUBMITTED --> ASSIGNED: owner assigns reviewer
  ASSIGNED --> IN_REVIEW: reviewer starts assessment (versions frozen)
  IN_REVIEW --> NEEDS_INFORMATION: reviewer requests info
  NEEDS_INFORMATION --> IN_REVIEW: customer resubmits (new revision, drafts invalidated)
  IN_REVIEW --> APPROVED: authorized reviewer approves report
  APPROVED --> RELEASED: authorized reviewer releases
  RELEASED --> [*]
```
Transitions use `UPDATE … WHERE status = <from>` inside a transaction (`services/workflow.ts`), so concurrent requests can't both succeed. Each transition writes a `STATUS_CHANGE` audit row, and the status timeline is built from those rows.

**Amendments**: when the case is RELEASED, the assigned reviewer can draft a new report revision from the finalized assessment. It must be approved and released again, and the previous released revision becomes SUPERSEDED.

## 4. Scoring and ranking
- `rules_json` holds **gates** (`{id,label,field,op: gte|lte|eq|in,value}`), **criteria** (each either a `map` or ascending `bands` of values 0–1), and `fxToUsd` (demo currency rates). `weights_json` holds five whole-number weights that must total 100.
- Inputs are derived from the frozen profile snapshot. Age is calculated as of the submission date, which keeps results reproducible.
- A gate whose input is missing evaluates to **UNKNOWN**, never an automatic pass. The reviewer may resolve UNKNOWN gates but cannot override a PASS or FAIL. A report can't be drafted while any gate is UNKNOWN.
- `total = Σ weight × normalized`, rounded to 2 decimals. Fixture: 25×0.8 + 25×1 + 15×0.8 + 20×0.75 + 15×0.6 = **81**.
- Ranking: eligible pathways only, sorted by total descending and then by pathway `code` ascending. The best pathway per destination is kept and the first three are returned. Every exclusion is listed with its reason, and fewer than three results come with a shortfall explanation.

## 5. REST API (`/api/v1`, JSON, errors `{code,message,details}`, lists paginated)
| Method & route | Access |
|---|---|
| GET /health | Public |
| GET /auth/csrf · POST /auth/signup · /auth/login · /auth/logout · GET /auth/me | Public / session |
| GET /dashboard | Any role (role-specific aggregates) |
| GET, POST /applications | Customer own / owner all / reviewer assigned; create = customer |
| GET, PATCH /applications/:id | Authorized detail; customer edits DRAFT/NEEDS_INFORMATION |
| POST /applications/:id/submit | Customer (submit or resubmit) |
| POST /applications/:id/documents | Customer (multipart `file`, `category`) |
| GET /documents/:id/download · DELETE /documents/:id | Authorized / customer (unverified only) |
| PATCH /documents/:id/verification | Assigned reviewer |
| POST /applications/:id/checkout | Customer |
| GET /payments/by-reference/:ref · POST /payments/:ref/simulate | Customer (simulated provider page) |
| POST /payments/webhook | Public, HMAC-verified |
| GET /payments | Owner |
| POST /applications/:id/assign | Owner |
| POST /applications/:id/request-information | Assigned reviewer |
| GET, POST /pathways · PATCH /pathways/:id | Reviewer/owner read; owner write |
| GET, POST /pathways/:id/configs · POST /configs/:id/publish | Reviewer read; owner write |
| GET, POST /applications/:id/assessments · GET /assessments/:id | Assigned reviewer (create), owner read |
| POST /assessments/:id/calculate · /assessments/:id/report | Assigned reviewer |
| POST /reports/:id/approve · /reports/:id/release | Assigned reviewer with approval rights |
| GET /reports/:id | Customer: own **released** only; staff: authorized |
| GET, POST /reviewers · PATCH /reviewers/:id | Owner |
| POST /assessments/:id/ai-draft | Reviewer → 501 (optional, not enabled) |

## 6. UI map
| Area | Pages (route) |
|---|---|
| Public | Landing `/`, Login `/login`, Signup `/signup` |
| Customer | Dashboard `/customer`, Applications `/customer/applications`, Wizard `/customer/applications/new` and `/:id/edit`, Detail with evidence, timeline and payments `/customer/applications/:id`, Checkout `/checkout/:ref`, Report `/reports/:id` |
| Reviewer | Dashboard `/reviewer`, Queue `/reviewer/queue`, Case detail with evidence verification, assessment form and report drafting `/reviewer/cases/:id`, Report preview and approval `/reports/:id` |
| Owner | Dashboard `/owner`, All applications `/owner/applications`, Case and assignment `/owner/applications/:id`, Reviewers, Payments, Pathways `/owner/pathways`, Score configuration `/owner/pathways/:id` |

Shared UX: responsive sidebar (it collapses on mobile), role guards, loading, error and empty states, confirmation dialogs built on `<dialog>`, labeled form controls, a skip link, and a print stylesheet for reports. Visual style follows the original `migration-app.html` prototype (teal/navy, "Pathway" brand).

## 7. Security design
| Threat | Control |
|---|---|
| Credential theft | bcrypt hashes; generic login errors; constant-time dummy hash; rate limiting |
| Session hijack / XSS token theft | HttpOnly cookie; React escaping; Helmet headers |
| CSRF | SameSite=Lax + double-submit `x-csrf-token` |
| Privilege escalation | Signup forces CUSTOMER; `requireRole`; staff provisioned by owner |
| IDOR | Every object is loaded through `services/access.ts`; non-owned → 404 |
| Malicious uploads | Allow-list + magic-byte sniffing + size limit + random keys + `nosniff` attachment download |
| Payment fraud / replay | HMAC over raw body; server-side amount and currency check; unique event IDs; conditional updates |
| Tampering with history | DB triggers (immutable published configs, submitted profiles, released reports, audit log) |
| Supabase public API exposure | RLS enabled with no policies on every table |
