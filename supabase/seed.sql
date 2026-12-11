-- =====================================================================
-- Smart Migration & Relocation Assessment System — DEMO seed data
-- ---------------------------------------------------------------------
-- Run AFTER supabase/schema.sql (Supabase → SQL Editor → paste → Run).
-- Safe to re-run: existing rows are left untouched.
--
-- LOCAL / ACADEMIC DEMO ONLY. All people are fictional. The demo password
-- below is public — change it (or delete these users) before any shared
-- or hosted deployment.
--
--   Demo password for every account:  Demo@12345
--     owner@example.com      BUSINESS_OWNER
--     reviewer@example.com   REVIEWER (authorized to approve reports)
--     reviewer2@example.com  REVIEWER (NOT authorized to approve)
--     customer@example.com   CUSTOMER (one draft application, fixture profile)
--     customer2@example.com  CUSTOMER (one empty draft application)
--
-- PATHWAY RULES ARE DEMONSTRATION RULES. Source URLs point at official
-- government pages, but thresholds/weights below are illustrative and have
-- NOT been verified against those pages (checked_at is NULL, so the app
-- flags every pathway as "needs review"). A human must verify each source
-- and record the checked date before claiming real eligibility.
-- =====================================================================

create extension if not exists pgcrypto;

do $$
declare
  v_owner     uuid;
  v_customer  uuid;
  v_customer2 uuid;
  v_app       uuid;
  v_pw        text := crypt('Demo@12345', gen_salt('bf', 10));

  -- Shared criterion thresholds (normalized 0–1). Demo values only.
  v_criteria jsonb := '{
    "education":  {"field": "educationLevel", "type": "map",
                   "map": {"HIGH_SCHOOL": 0.3, "DIPLOMA": 0.5, "BACHELORS": 0.8, "MASTERS": 0.9, "PHD": 1}},
    "experience": {"field": "workYears", "type": "bands",
                   "bands": [{"min": 0, "value": 0.2}, {"min": 1, "value": 0.5}, {"min": 3, "value": 0.8}, {"min": 5, "value": 1}]},
    "age":        {"field": "age", "type": "bands",
                   "bands": [{"min": 18, "value": 0.8}, {"min": 25, "value": 1}, {"min": 33, "value": 0.8}, {"min": 40, "value": 0.5}, {"min": 45, "value": 0.2}]},
    "language":   {"field": "languageScore", "type": "bands",
                   "bands": [{"min": 0, "value": 0}, {"min": 5, "value": 0.5}, {"min": 6, "value": 0.75}, {"min": 7, "value": 0.9}, {"min": 8, "value": 1}]},
    "funds":      {"field": "fundsUsd", "type": "bands",
                   "bands": [{"min": 0, "value": 0}, {"min": 5000, "value": 0.3}, {"min": 10000, "value": 0.6}, {"min": 20000, "value": 0.8}, {"min": 30000, "value": 1}]}
  }'::jsonb;

  -- Demo currency conversion to USD for the funds criterion (not live rates).
  v_fx jsonb := '{"USD": 1, "EUR": 1.08, "GBP": 1.27, "CAD": 0.73, "AUD": 0.66, "PKR": 0.0036, "INR": 0.012, "AED": 0.27, "SAR": 0.27}'::jsonb;
  v_label text := 'DEMO rules — illustrative thresholds, not official government criteria. Verify against the source before use.';
begin
  -- ---------------- Users ----------------
  insert into users (email, password_hash, full_name, role, can_approve_reports) values
    ('owner@example.com',     v_pw, 'Olivia Owner',    'BUSINESS_OWNER', false),
    ('reviewer@example.com',  v_pw, 'Sara Reviewer',   'REVIEWER',       true),
    ('reviewer2@example.com', v_pw, 'Ravi Reviewer',   'REVIEWER',       false),
    ('customer@example.com',  v_pw, 'Ayesha Customer', 'CUSTOMER',       false),
    ('customer2@example.com', v_pw, 'Bilal Customer',  'CUSTOMER',       false)
  on conflict (email) do nothing;

  select id into v_owner     from users where email = 'owner@example.com';
  select id into v_customer  from users where email = 'customer@example.com';
  select id into v_customer2 from users where email = 'customer2@example.com';

  -- ---------------- Pathway catalog (demo) ----------------
  insert into pathways (code, destination, name, description, source_url, checked_at) values
    ('CA-FSW', 'Canada', 'Express Entry — Federal Skilled Worker',
     'Permanent residence pathway for skilled workers managed through Express Entry.',
     'https://www.canada.ca/en/immigration-refugees-citizenship/services/immigrate-canada/express-entry/who-can-apply/federal-skilled-workers.html', null),
    ('AU-189', 'Australia', 'Skilled Independent visa (subclass 189)',
     'Points-tested permanent visa for invited skilled workers not sponsored by an employer.',
     'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/skilled-independent-189', null),
    ('DE-BLUE', 'Germany', 'EU Blue Card',
     'Residence permit for university graduates with a qualifying job offer in Germany.',
     'https://www.make-it-in-germany.com/en/visa-residence/types/eu-blue-card', null),
    ('DE-OPP', 'Germany', 'Opportunity Card (Chancenkarte)',
     'Job-search residence permit for qualified skilled workers.',
     'https://www.make-it-in-germany.com/en/visa-residence/types/job-search-opportunity-card', null)
  on conflict (code) do nothing;

  -- ---------------- Published score configuration v1 per pathway ----------------
  insert into score_configs (pathway_id, version, rules_json, weights_json, published_at, created_by)
  select p.id, 1, cfg.rules, cfg.weights, now(), v_owner
  from pathways p
  join (values
    ('CA-FSW', jsonb_build_object('label', v_label, 'criteria', v_criteria, 'fxToUsd', v_fx, 'gates', '[
        {"id": "language_min", "label": "Language result at least 6.0 (IELTS-equivalent)", "field": "languageScore", "op": "gte", "value": 6},
        {"id": "experience_min", "label": "At least 1 year of skilled work experience", "field": "workYears", "op": "gte", "value": 1},
        {"id": "post_secondary", "label": "Post-secondary education", "field": "educationLevel", "op": "in", "value": ["DIPLOMA", "BACHELORS", "MASTERS", "PHD"]}
      ]'::jsonb),
     '{"education": 25, "experience": 25, "age": 15, "language": 20, "funds": 15}'::jsonb),
    ('AU-189', jsonb_build_object('label', v_label, 'criteria', v_criteria, 'fxToUsd', v_fx, 'gates', '[
        {"id": "age_max", "label": "Under 45 years old", "field": "age", "op": "lte", "value": 44},
        {"id": "language_min", "label": "Language result at least 6.0 (IELTS-equivalent)", "field": "languageScore", "op": "gte", "value": 6},
        {"id": "experience_min", "label": "At least 1 year of skilled work experience", "field": "workYears", "op": "gte", "value": 1}
      ]'::jsonb),
     '{"education": 20, "experience": 25, "age": 20, "language": 20, "funds": 15}'::jsonb),
    ('DE-BLUE', jsonb_build_object('label', v_label, 'criteria', v_criteria, 'fxToUsd', v_fx, 'gates', '[
        {"id": "degree", "label": "University degree", "field": "educationLevel", "op": "in", "value": ["BACHELORS", "MASTERS", "PHD"]},
        {"id": "job_offer", "label": "Qualifying job offer in Germany", "field": "jobOfferCountry", "op": "eq", "value": "Germany"}
      ]'::jsonb),
     '{"education": 30, "experience": 25, "age": 10, "language": 15, "funds": 20}'::jsonb),
    ('DE-OPP', jsonb_build_object('label', v_label, 'criteria', v_criteria, 'fxToUsd', v_fx, 'gates', '[
        {"id": "qualification", "label": "Recognised vocational or university qualification", "field": "educationLevel", "op": "in", "value": ["DIPLOMA", "BACHELORS", "MASTERS", "PHD"]},
        {"id": "funds_min", "label": "Proof of funds (demo threshold USD 13,000)", "field": "fundsUsd", "op": "gte", "value": 13000}
      ]'::jsonb),
     '{"education": 25, "experience": 20, "age": 15, "language": 20, "funds": 20}'::jsonb)
  ) as cfg(code, rules, weights) on cfg.code = p.code
  on conflict (pathway_id, version) do nothing;

  -- ---------------- Synthetic applications ----------------
  -- customer@example.com: complete draft profile (matches the 81-point fixture
  -- for CA-FSW: Bachelors 0.8, 5 yrs 1.0, age 33–39 0.8, language 6.5 0.75, USD 15,000 0.6).
  if not exists (select 1 from applications where customer_id = v_customer) then
    insert into applications (customer_id, title) values (v_customer, 'Skilled worker relocation 2027')
      returning id into v_app;
    insert into profile_revisions (application_id, version, profile_json) values (v_app, 1, '{
      "fullName": "Ayesha Customer",
      "dateOfBirth": "1992-03-15",
      "nationality": "Pakistan",
      "countryOfResidence": "Pakistan",
      "educationLevel": "BACHELORS",
      "fieldOfStudy": "Computer Science",
      "occupation": "Software Engineer",
      "workYears": 5,
      "languageTest": "IELTS",
      "languageScore": 6.5,
      "availableFunds": 15000,
      "fundsCurrency": "USD",
      "preferredDestinations": ["Canada", "Australia", "Germany"],
      "jobOffer": "NO",
      "jobOfferCountry": "",
      "notes": "Synthetic demo profile.",
      "consent": true
    }'::jsonb);
    insert into audit_logs (actor_id, action, entity_type, entity_id, metadata)
      values (v_customer, 'APPLICATION_CREATED', 'application', v_app::text, '{"seed": true}'::jsonb);
  end if;

  -- customer2@example.com: empty draft (shows independent records / dashboard counts).
  if not exists (select 1 from applications where customer_id = v_customer2) then
    insert into applications (customer_id, title) values (v_customer2, 'Family move exploration')
      returning id into v_app;
    insert into profile_revisions (application_id, version, profile_json)
      values (v_app, 1, '{"fullName": "Bilal Customer"}'::jsonb);
    insert into audit_logs (actor_id, action, entity_type, entity_id, metadata)
      values (v_customer2, 'APPLICATION_CREATED', 'application', v_app::text, '{"seed": true}'::jsonb);
  end if;
end $$;
