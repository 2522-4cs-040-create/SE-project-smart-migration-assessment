# Release checklist

Tick an item only after it has really been verified, and note the evidence.

- [ ] **SRS and six required artifacts complete and reviewed.** Drafts exist (intent, specs, design, tasks, test-results, release-checklist, docs/SRS.md). *Team review pending.*
- [ ] **Fresh clone installs and starts using README instructions.** Verified locally on 2026-12-07 with a local Postgres database. *Still to do: a fresh clone on a second machine against Supabase.*
- [ ] **Database migrations and demo seed run successfully.** `schema.sql` + `seed.sql` ran cleanly (twice) on PostgreSQL 18 on 2026-12-07. *Still to do: run them in the Supabase SQL editor.*
- [x] **Three role dashboards and full workflow demonstrated.** Playwright `full-workflow.spec.ts` passed on 2026-12-07 (customer → owner → reviewer → released report).
- [ ] **Payment mode clearly labeled and instructor-approved.** It is labeled SIMULATED throughout the UI and API. *Instructor approval pending.*
- [ ] **Official pathway sources and rules reviewed; demo rules labeled.** Demo labels are in place and pathways show "Needs review". *Human source verification pending (RES-01).*
- [x] **RBAC, uploads, approval gate and scoring tests pass.** T02, T03, T05, T08, T09, T12 passed (see test-results.md).
- [ ] **No secrets or real personal documents committed.** `.env` and `backend/storage/` are git-ignored, and only fictional seed data is included. *Re-check before the first commit; no repository exists yet.*
- [x] **Build, lint and test commands pass; actual results recorded.** See test-results.md (2026-12-07).
- [ ] **Known limitations, deployment URL if applicable, and release tag documented.** Limitations are in the README. *No deployment and no tag yet.*

Pre-production blockers (beyond the academic demo): malware scanning, a real payment sandbox, hosted private storage, a backup and restore procedure, a retention and deletion policy, and verified pathway rules.
