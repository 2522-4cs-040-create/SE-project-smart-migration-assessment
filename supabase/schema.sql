-- =====================================================================
-- Smart Migration & Relocation Assessment System — database schema
-- ---------------------------------------------------------------------
-- HOW TO USE (Supabase):
--   1. Supabase dashboard → SQL Editor → New query.
--   2. Paste this WHOLE file and click "Run".
--   3. Then paste and run supabase/seed.sql (demo users + pathway catalog).
--
-- The script is re-runnable: types/tables/indexes use IF NOT EXISTS guards.
-- To start over, run the "RESET" block at the very bottom (commented out).
--
-- Security model: the Express backend connects with the database owner
-- role (via DATABASE_URL) and enforces all role/ownership rules itself.
-- Row Level Security is ENABLED with NO policies on every table so the
-- public Supabase REST/GraphQL API (anon / authenticated keys) cannot
-- read or write anything.
-- =====================================================================

create extension if not exists pgcrypto;  -- gen_random_uuid(), crypt() for seed

-- ---------------------------------------------------------------------
-- Enumerated types
-- ---------------------------------------------------------------------
do $$ begin
  create type user_role as enum ('CUSTOMER', 'REVIEWER', 'BUSINESS_OWNER');
exception when duplicate_object then null; end $$;

do $$ begin
  create type application_status as enum (
    'DRAFT', 'PAYMENT_PENDING', 'SUBMITTED', 'ASSIGNED',
    'IN_REVIEW', 'NEEDS_INFORMATION', 'APPROVED', 'RELEASED'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type document_category as enum
    ('IDENTITY', 'EDUCATION', 'EMPLOYMENT', 'LANGUAGE', 'FUNDS', 'OTHER');
exception when duplicate_object then null; end $$;

do $$ begin
  create type verification_status as enum ('PENDING', 'VERIFIED', 'REJECTED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type payment_status as enum ('PENDING', 'SUCCEEDED', 'FAILED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type assessment_status as enum ('OPEN', 'CALCULATED', 'INVALIDATED', 'FINALIZED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type eligibility_status as enum ('ELIGIBLE', 'INELIGIBLE', 'UNKNOWN');
exception when duplicate_object then null; end $$;

do $$ begin
  create type report_status as enum ('DRAFT', 'APPROVED', 'RELEASED', 'SUPERSEDED');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- users
-- ---------------------------------------------------------------------
create table if not exists users (
  id                   uuid primary key default gen_random_uuid(),
  email                text not null unique,
  password_hash        text not null,
  full_name            text not null,
  role                 user_role not null default 'CUSTOMER',
  active               boolean not null default true,
  can_approve_reports  boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint users_email_normalized check (email = lower(btrim(email))),
  constraint users_only_reviewers_approve check (can_approve_reports = false or role = 'REVIEWER')
);
create index if not exists users_role_idx on users (role);

-- ---------------------------------------------------------------------
-- applications
-- ---------------------------------------------------------------------
create sequence if not exists application_ref_seq start 1001;

create table if not exists applications (
  id               uuid primary key default gen_random_uuid(),
  reference        text not null unique
                   default ('PA-' || lpad(nextval('application_ref_seq')::text, 6, '0')),
  customer_id      uuid not null references users(id) on delete restrict,
  reviewer_id      uuid references users(id) on delete restrict,
  status           application_status not null default 'DRAFT',
  title            text not null default 'Relocation assessment',
  correction_note  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists applications_status_idx   on applications (status);
create index if not exists applications_customer_idx on applications (customer_id);
create index if not exists applications_reviewer_idx on applications (reviewer_id);

-- ---------------------------------------------------------------------
-- profile_revisions  (submitted snapshots are immutable)
-- ---------------------------------------------------------------------
create table if not exists profile_revisions (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references applications(id) on delete cascade,
  version         integer not null check (version > 0),
  profile_json    jsonb not null default '{}'::jsonb,
  submitted_at    timestamptz,
  created_at      timestamptz not null default now(),
  constraint profile_revisions_version_unique unique (application_id, version)
);
create index if not exists profile_revisions_application_idx on profile_revisions (application_id);

-- ---------------------------------------------------------------------
-- documents  (storage_key is private, never returned by the API)
-- ---------------------------------------------------------------------
create table if not exists documents (
  id                   uuid primary key default gen_random_uuid(),
  application_id       uuid not null references applications(id) on delete cascade,
  category             document_category not null default 'OTHER',
  original_name        text not null,
  storage_key          text not null unique,
  mime                 text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png')),
  size                 integer not null check (size > 0),
  sha256               text not null,
  verification_status  verification_status not null default 'PENDING',
  verified_by          uuid references users(id) on delete restrict,
  verified_at          timestamptz,
  reason               text,
  uploaded_at          timestamptz not null default now(),
  constraint documents_reject_needs_reason
    check (verification_status <> 'REJECTED' or (reason is not null and length(btrim(reason)) > 0))
);
create index if not exists documents_application_idx on documents (application_id);
create index if not exists documents_status_idx      on documents (verification_status);

-- ---------------------------------------------------------------------
-- payments  (amounts stored as integer minor units, e.g. cents)
-- ---------------------------------------------------------------------
create table if not exists payments (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications(id) on delete restrict,
  provider            text not null default 'SIMULATED',
  provider_reference  text not null unique,
  amount_minor        integer not null check (amount_minor > 0),
  currency            char(3) not null check (currency = upper(currency)),
  status              payment_status not null default 'PENDING',
  failure_reason      text,
  confirmed_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists payments_application_idx on payments (application_id);
create index if not exists payments_status_idx      on payments (status);

-- Every verified provider callback is recorded once (idempotency key).
create table if not exists payment_events (
  id                 uuid primary key default gen_random_uuid(),
  provider_event_id  text not null unique,
  payment_id         uuid not null references payments(id) on delete cascade,
  payload            jsonb not null,
  received_at        timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- pathways (research catalog) and versioned score configurations
-- ---------------------------------------------------------------------
create table if not exists pathways (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,          -- stable ID used for tie-breaking
  destination  text not null,
  name         text not null,
  description  text not null default '',
  active       boolean not null default true,
  source_url   text not null check (source_url ~* '^https://'),
  checked_at   date,                           -- NULL = never verified by a human
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists pathways_destination_idx on pathways (destination);

create table if not exists score_configs (
  id            uuid primary key default gen_random_uuid(),
  pathway_id    uuid not null references pathways(id) on delete restrict,
  version       integer not null check (version > 0),
  rules_json    jsonb not null,
  weights_json  jsonb not null,
  published_at  timestamptz,
  created_by    uuid not null references users(id) on delete restrict,
  created_at    timestamptz not null default now(),
  constraint score_configs_version_unique unique (pathway_id, version)
);
create index if not exists score_configs_pathway_idx on score_configs (pathway_id);

-- ---------------------------------------------------------------------
-- assessments and per-pathway scores
-- ---------------------------------------------------------------------
create table if not exists assessments (
  id                   uuid primary key default gen_random_uuid(),
  application_id       uuid not null references applications(id) on delete restrict,
  profile_revision_id  uuid not null references profile_revisions(id) on delete restrict,
  reviewer_id          uuid not null references users(id) on delete restrict,
  status               assessment_status not null default 'OPEN',
  notes                text,
  frozen_config_ids    jsonb not null default '[]'::jsonb,  -- score_config ids frozen at start
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists assessments_application_idx on assessments (application_id);
create index if not exists assessments_reviewer_idx    on assessments (reviewer_id);
create index if not exists assessments_status_idx      on assessments (status);

create table if not exists pathway_scores (
  id                     uuid primary key default gen_random_uuid(),
  assessment_id          uuid not null references assessments(id) on delete cascade,
  score_config_id        uuid not null references score_configs(id) on delete restrict,
  pathway_id             uuid not null references pathways(id) on delete restrict,
  eligibility            eligibility_status not null,
  total                  numeric(6,2) not null check (total >= 0 and total <= 100),
  breakdown_json         jsonb not null,
  reasons                jsonb not null default '[]'::jsonb,
  reviewer_notes         text,
  evidence_document_ids  jsonb not null default '[]'::jsonb,
  created_at             timestamptz not null default now(),
  constraint pathway_scores_unique unique (assessment_id, pathway_id)
);

-- ---------------------------------------------------------------------
-- reports (revisioned; released revisions are immutable)
-- ---------------------------------------------------------------------
create table if not exists reports (
  id              uuid primary key default gen_random_uuid(),
  assessment_id   uuid not null references assessments(id) on delete restrict,
  application_id  uuid not null references applications(id) on delete restrict,
  revision        integer not null check (revision > 0),
  content_json    jsonb not null,
  status          report_status not null default 'DRAFT',
  created_by      uuid not null references users(id) on delete restrict,
  approved_by     uuid references users(id) on delete restrict,
  approved_at     timestamptz,
  released_at     timestamptz,
  created_at      timestamptz not null default now(),
  constraint reports_revision_unique unique (application_id, revision),
  constraint reports_approval_recorded
    check (status not in ('APPROVED', 'RELEASED') or (approved_by is not null and approved_at is not null)),
  constraint reports_release_recorded
    check (status <> 'RELEASED' or released_at is not null)
);
create index if not exists reports_application_idx on reports (application_id);
create index if not exists reports_status_idx      on reports (status);

-- ---------------------------------------------------------------------
-- audit_logs
-- ---------------------------------------------------------------------
create table if not exists audit_logs (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid references users(id) on delete restrict,  -- NULL = system / provider
  action       text not null,
  entity_type  text not null,
  entity_id    text not null,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists audit_logs_entity_idx on audit_logs (entity_type, entity_id);
create index if not exists audit_logs_actor_idx  on audit_logs (actor_id);

-- ---------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------

-- Published score configurations can never change (historical reproducibility).
create or replace function prevent_published_config_change() returns trigger
language plpgsql as $$
begin
  if old.published_at is not null then
    raise exception 'score_config % is published and immutable', old.id;
  end if;
  return new;
end $$;

drop trigger if exists score_configs_immutable on score_configs;
create trigger score_configs_immutable
  before update or delete on score_configs
  for each row execute function prevent_published_config_change();

-- Submitted profile snapshots can never change.
create or replace function prevent_submitted_profile_change() returns trigger
language plpgsql as $$
begin
  if old.submitted_at is not null then
    raise exception 'profile_revision % is submitted and immutable', old.id;
  end if;
  return new;
end $$;

drop trigger if exists profile_revisions_immutable on profile_revisions;
create trigger profile_revisions_immutable
  before update on profile_revisions
  for each row execute function prevent_submitted_profile_change();

-- Released reports: content is frozen; only RELEASED -> SUPERSEDED is allowed.
create or replace function protect_released_report() returns trigger
language plpgsql as $$
begin
  if old.released_at is not null then
    if tg_op = 'DELETE' then
      raise exception 'released report % cannot be deleted', old.id;
    end if;
    if new.content_json is distinct from old.content_json
       or new.released_at is distinct from old.released_at
       or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at
       or not (new.status = old.status or (old.status = 'RELEASED' and new.status = 'SUPERSEDED')) then
      raise exception 'released report % is immutable; create a new revision', old.id;
    end if;
    return new;
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists reports_immutable on reports;
create trigger reports_immutable
  before update or delete on reports
  for each row execute function protect_released_report();

-- Audit log is append-only.
create or replace function prevent_audit_change() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_logs is append-only';
end $$;

drop trigger if exists audit_logs_append_only on audit_logs;
create trigger audit_logs_append_only
  before update or delete on audit_logs
  for each row execute function prevent_audit_change();

-- ---------------------------------------------------------------------
-- Lock down the Supabase public API: RLS on, no policies.
-- (The backend's owner connection is not affected by RLS.)
-- ---------------------------------------------------------------------
alter table users             enable row level security;
alter table applications      enable row level security;
alter table profile_revisions enable row level security;
alter table documents         enable row level security;
alter table payments          enable row level security;
alter table payment_events    enable row level security;
alter table pathways          enable row level security;
alter table score_configs     enable row level security;
alter table assessments       enable row level security;
alter table pathway_scores    enable row level security;
alter table reports           enable row level security;
alter table audit_logs        enable row level security;

-- =====================================================================
-- RESET (DANGER — deletes everything). Uncomment only to start over.
-- =====================================================================
-- drop table if exists audit_logs, reports, pathway_scores, assessments,
--   score_configs, pathways, payment_events, payments, documents,
--   profile_revisions, applications, users cascade;
-- drop sequence if exists application_ref_seq;
-- drop function if exists prevent_published_config_change, prevent_submitted_profile_change,
--   protect_released_report, prevent_audit_change cascade;
-- drop type if exists user_role, application_status, document_category, verification_status,
--   payment_status, assessment_status, eligibility_status, report_status;
