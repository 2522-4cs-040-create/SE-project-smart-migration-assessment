# Test results

**Run date:** 2026-12-07 · **Environment:** Windows 11, Node.js 24.13.0, npm 11.6.0, PostgreSQL 18
(disposable local cluster on port 54329, *not* Supabase), Chrome (Playwright `channel: chrome`).
Results below come from actual runs on the final code. Nothing here has been run against a Supabase
project yet. Run the integration suite against Supabase-compatible Postgres before release.

## Commands and outcomes
| Suite | Command | Result |
|---|---|---|
| Backend typecheck | `cd backend && npx tsc --noEmit` | ✅ no errors |
| Backend lint | `cd backend && npx eslint src tests` | ✅ no findings |
| Backend unit + HTTP (no DB) | `cd backend && npx vitest run` | ✅ 28 passed, 17 skipped (integration needs DB) |
| Backend full incl. integration | `cd backend && TEST_DATABASE_URL=postgresql://postgres@localhost:54329/smra_test npx vitest run` | ✅ 7 files, **45 passed** |
| Backend build | `cd backend && npm run build` | ✅ |
| Frontend typecheck | `cd frontend && npx tsc -b` | ✅ |
| Frontend lint | `cd frontend && npx eslint src e2e` | ✅ |
| Frontend component tests | `cd frontend && npx vitest run` | ✅ 3 passed |
| Frontend build | `cd frontend && npx vite build` | ✅ (JS ≈ 267 kB, 82 kB gzip) |
| E2E UI | API + Vite on :5174 with freshly seeded DB, `E2E_BASE_URL=http://localhost:5174 npx playwright test` | ✅ **2 passed** |
| SQL scripts | `psql -f supabase/schema.sql` then `seed.sql`, both run **twice** (re-runnable check) | ✅ no errors |
| Dependency audit | `npm audit` | ⚠️ 4 high in `effect`/`deepmerge-ts` (Prisma CLI config loader only; not in the runtime API) |

## Test plan results
| Test | FR | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|
| T01 signup/login | FR-01 | Customer role; invalid password rejected | Signup → 201 CUSTOMER, email normalized, no password fields in body; duplicate (case-insensitive) → 409; wrong password → 401 | PASS | integration `T01` |
| T02 privilege escalation | FR-02 | Public owner signup denied | `role: BUSINESS_OWNER` → 403; customer `POST /reviewers`, `GET /payments`, `GET /pathways` → 403; reviewer `POST /pathways` → 403 | PASS | integration `T02` |
| T03 cross-customer access | FR-03, FR-06 | Other application/document/report denied | Other customer's app, document download, PATCH and report → 404; own download → 200; list excludes others | PASS | integration `T03`, `T12` |
| T04 multiple applications | FR-04 | Independent records and statuses | Same customer has 3 apps; documents attach to one only; separate payments and assessments | PASS | integration `T04`, "wrong amount" |
| T05 invalid upload | FR-06 | Invalid type/oversize rejected | text/plain → 422; spoofed PDF → 422 `CONTENT_MISMATCH`; 1.5 MB with 1 MB limit → 413 | PASS | unit `fileValidation`, integration `T05` |
| T06 payment callback | FR-07 | Invalid signature rejected; duplicate safe | Bad/tampered signature → 401; same event twice → `DUPLICATE`; new event for settled payment → `DUPLICATE`; one SUCCEEDED payment and one SUBMITTED transition; wrong amount → `REJECTED_MISMATCH`, stays PAYMENT_PENDING; failure keeps PAYMENT_PENDING | PASS | unit `paymentSignature`, HTTP test, integration `T06` |
| T07 unpaid assessment | FR-07 | Transition blocked | Assigning a PAYMENT_PENDING app → 409; state machine rejects DRAFT→SUBMITTED, PAYMENT_PENDING→ASSIGNED/IN_REVIEW | PASS | unit `statusMachine`, integration `T07` |
| T08 reviewer assignment | FR-08 | Unassigned reviewer denied | Reviewer can't assign (403); unassigned reviewer: detail 404, create assessment 403, verify document 403, empty queue | PASS | integration `T08` |
| T09 scoring fixture | FR-10, FR-11 | Example yields 81; invalid weights rejected | Unit fixture = 81; API calculation for seeded profile CA-FSW = 81; weights summing ≠100, negatives, decimals, extra keys rejected; API bad weights → 400 | PASS | unit `scoring`, integration |
| T10 ranking | FR-12 | Distinct destinations; ineligible excluded; ties stable | AU-189 84 & CA-FSW 84 ordered by code, DE-OPP 82, DE-BLUE (ineligible) excluded; Germany deduplicated in T15; shortfall explanation when < 3 | PASS | unit `ranking`, integration `T10`, `T15` |
| T11 config version | FR-10 | Published changes don't alter historical score | Publishing CA-FSW v2 leaves the stored score 84 on v1 and released report unchanged; re-publish → 409; direct SQL update of published config blocked by trigger; new assessments use v2 (87) | PASS | integration `T11`, `T15` |
| T12 approval gate | FR-13, FR-14 | Draft hidden; approved released report visible | Customer gets 404 for draft and for approved-unreleased; non-assigned reviewer → 403; approve without `confirm` → 400; release before approve → 409; after release customer gets 200 with approver name; SQL edit of released report blocked | PASS | integration `T12`, Playwright |
| T13 dashboard | FR-03, FR-08, FR-15 | Role counts match seeded database | Owner, customer, customer2 and reviewer totals equal `GROUP BY status` counts from SQL | PASS | integration `T13` |
| T14 corrections | FR-09 | New revision invalidates affected draft | Request info → NEEDS_INFORMATION with note; customer edits and resubmits → profile v2, old assessment INVALIDATED, recalculation of it → 409 | PASS | integration `T14` |
| T15 end-to-end | All | Signup through payment, assessment and release | API: new signup → profile → evidence → payment → assign → assess → approve → release; timeline matches full state path. UI: Playwright drives customer, owner and reviewer through the same flow in Chrome | PASS | integration `T15`, Playwright `full-workflow.spec.ts` |

## Issues found and fixed during testing
- **UI:** after an action, the page reloaded into a full-screen spinner and dropped the success message. Playwright caught this. `useAsync` now refreshes in the background.
- **UI:** the reviewer-workload table on the owner dashboard hid its "Completed" column (table min-width). Tables now support a `compact` mode.
- **Dependencies:** `react-router-dom` 6 and `zod` 3 had high-severity advisories. Upgraded to React Router 7.18 and zod 4.6 (adapted the zod `error` option), and to Vitest 4 for the critical dev advisory. All suites were re-run afterwards (results above).

## Not yet verified
- Running against an actual Supabase project (pooler connection, RLS behaviour through the anon key).
- Performance under load (NFR target of 2 s not measured).
- Screen-reader and contrast audit (manual accessibility review still pending).
