# Pathway — Smart Migration & Relocation Assessment System

A full-stack, paid relocation-assessment portal (academic team project). Customers submit
applications with evidence and pay a (simulated) fee. An assigned reviewer verifies the evidence
and scores the selected migration pathways, then approves a report that recommends **up to
three distinct eligible destinations**. The service never promises visa approval and does not
file visa applications.

| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite + TypeScript + Tailwind CSS 4 + React Router 7 |
| Backend | Node.js + Express 5 + TypeScript, Zod validation, REST under `/api/v1` |
| Database | PostgreSQL on **Supabase** (schema in `supabase/schema.sql`), Prisma Client |
| Auth | bcrypt password hashes, JWT in an HttpOnly cookie, double-submit CSRF token, rate limits |
| Payments | Clearly labeled **SIMULATED** provider adapter with HMAC-signed webhooks (replaceable) |
| Tests | Vitest + Supertest (unit and API integration), Testing Library, Playwright (E2E) |

```
.
├── supabase/schema.sql     ← paste into Supabase SQL editor (tables, enums, indexes, triggers, RLS)
├── supabase/seed.sql       ← paste second: demo users, pathway catalog, score configs, sample drafts
├── backend/                Express API (src/routes, src/domain, src/services, tests/)
├── frontend/               React app (src/pages/{public,customer,reviewer,owner,shared}, e2e/)
├── docs/SRS.md             Software Requirements Specification (BRD + FRD + acceptance criteria)
├── intent.md  specs.md  design.md  tasks.md  test-results.md  release-checklist.md
└── migration-app.html      original single-file UI prototype (reference only)
```

## 1. Set up the database on Supabase

1. Create a project at <https://supabase.com> (free tier is fine) and note the database password.
2. Go to **SQL Editor → New query**, paste the whole of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
3. Open another query, paste [`supabase/seed.sql`](supabase/seed.sql) and click **Run**.
4. Go to **Project Settings → Database → Connection string** and copy:
   - **Transaction pooler** (port 6543) → `DATABASE_URL` (add `?pgbouncer=true&connection_limit=1`)
   - **Session pooler** (port 5432) → `DIRECT_URL`

Both scripts can safely be run again. Row Level Security is enabled with no policies, so
Supabase's public REST API (anon key) can't read any table. Only the backend's database
connection can.

> **Don't use `prisma migrate` or `prisma db push` against Supabase.** `supabase/schema.sql` is the
> source of truth for the database. `backend/prisma/schema.prisma` mirrors it so Prisma can generate
> a typed client. Change the two together.

## 2. Configure and run

```bash
npm install                         # installs backend + frontend (npm workspaces)
cp .env.example backend/.env        # then fill in DATABASE_URL, DIRECT_URL, JWT_SECRET, PAYMENT_WEBHOOK_SECRET
npm run dev:backend                 # API  → http://localhost:4000/api/v1
npm run dev:frontend                # Web  → http://localhost:5173 (proxies /api to :4000)
```

Generate secrets with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
If port 5173 is busy, run `npm run dev -w frontend -- --port 5174`.

### Demo accounts (created by `seed.sql`, local demo only)

Every demo account uses the password `Demo@12345`. Change these passwords or delete the accounts before any shared deployment.

| Email | Role | Notes |
|---|---|---|
| owner@example.com | Business owner | assigns reviewers, manages pathways, scoring, payments |
| reviewer@example.com | Reviewer | **authorized** to approve and release reports |
| reviewer2@example.com | Reviewer | can verify and score, **cannot** approve |
| customer@example.com | Customer | one complete draft (the 81-point scoring fixture) |
| customer2@example.com | Customer | one empty draft |

### Demo walkthrough
1. **Customer**: open the draft, upload an *Identity* and an *Education* PDF/PNG, submit, pay → *Simulate successful payment*.
2. **Owner**: *All applications* → open it → assign **Sara Reviewer**.
3. **Reviewer**: open the case → *Start assessment* → verify each document → *Calculate scores* → *Generate draft report* → *Approve* (tick the confirmation) → *Release*.
4. **Customer**: *Dashboard → Released reports → View / print*.

### Local PostgreSQL instead of Supabase (optional)
Point `DIRECT_URL`/`DATABASE_URL` at a local database and run `npm run db:setup`. It applies the
same two SQL files.

## 3. Scripts

| Command (repo root) | What it does |
|---|---|
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint for both packages |
| `npm test` | Backend unit + HTTP tests and frontend component tests |
| `npm run build` | `backend/dist` + `frontend/dist` |
| `npm run db:setup` | Apply `supabase/schema.sql` + `seed.sql` to `DIRECT_URL` |

### Integration tests (real database)
`backend/tests/integration.test.ts` runs only when `TEST_DATABASE_URL` is set. It covers T01–T15
through the real API. **It wipes the target database.** Use a throwaway local database, never
your Supabase project:

```bash
cd backend && TEST_DATABASE_URL=postgresql://postgres@localhost:5432/smra_test npx vitest run
```

### End-to-end UI test (Playwright)
Start the API and the frontend against a **freshly seeded** demo database, then:

```bash
cd frontend && E2E_BASE_URL=http://localhost:5173 npm run e2e     # uses installed Chrome (E2E_CHANNEL=msedge for Edge)
```

## 4. Staging deployment (Render)

`render.yaml` defines one Render web service, `smart-migration-staging`. It serves the API under `/api/v1` and the built React app from the **same origin**, so the SameSite=Lax auth cookie and the CSRF cookie work just as they do locally.

1. Create a **separate** Supabase project for staging. Run `supabase/schema.sql` and then `supabase/seed.sql` in its SQL editor. Do not point staging at your local/dev database.
2. In Render, choose **New → Blueprint**, connect this GitHub repo and select `render.yaml`.
3. When Render asks for the secret values, enter:
   - `DATABASE_URL`: the staging pooler URL on port 6543, with `?pgbouncer=true&connection_limit=1`
   - `DIRECT_URL`: the staging session URL on port 5432
   - `FRONTEND_ORIGIN`: the service URL, e.g. `https://smart-migration-staging.onrender.com`

   `JWT_SECRET` and `PAYMENT_WEBHOOK_SECRET` are generated by Render.
4. Wait for the deploy to finish. Then open `/api/v1/health` (it should return `{"status":"ok"}`) and log in with the demo accounts.

Every push to `main` redeploys staging automatically.

Staging limitations:
- On the free plan the instance sleeps when idle, so the first request can take about 30 seconds.
- The free plan's disk is ephemeral. Uploaded evidence is lost on every restart or redeploy, so use synthetic files only.
- Payments stay in SIMULATED mode.

## 5. Security and privacy notes
- Roles are enforced on the server for every route. Object ownership is checked too: other users' records return 404.
- Public signup always creates a CUSTOMER account. Staff accounts are created by the owner.
- Uploads accept only PDF, JPEG and PNG, checked by their actual file content (magic bytes), up to `MAX_UPLOAD_MB`. They are stored privately with random keys that are never exposed, and downloads require authorization.
- Payment amount and currency come from server config and are re-checked on every callback. Callbacks are verified with HMAC-SHA256, and event IDs are stored so a duplicate is never credited twice.
- Every status change and approval is written to an append-only audit log. Released reports and published score configs are blocked from changes by database triggers.
- Use **fictional data only**. Uploaded files go to `backend/storage/`, which is git-ignored.

## 6. Known limitations
- Payments are simulated. A real sandbox provider (e.g. Stripe test mode) must be approved by the instructor and plugged into `services/paymentAdapter.ts`.
- Pathway rules are **demonstration rules**. Official sources are linked, but the thresholds have not been verified, so every pathway shows *Needs review* until a person records a checked date.
- File storage is local disk (`services/storage.ts`). Swap in Supabase Storage or S3 for hosting.
- Malware scanning is not implemented (required before production).
- The optional AI draft endpoint returns `501 Not Implemented`.
- `npm audit` reports 4 high-severity advisories in `effect` and `deepmerge-ts`. They come only from the `prisma` CLI's config loader and are not loaded by the running API. The fix requires upgrading to Prisma 7.
- Not deployed. No repository remote has been created.
