-- E-Cell CRM: Postgres schema for a future adapter. The app currently stores data in a JSON file.
-- This has not been run against a live database.

create extension if not exists "pgcrypto";

create table members (
  id        text primary key,               -- matches config/ecell.json
  name      text not null,
  role      text not null check (role in ('president','vice_president','general_secretary',
                                          'joint_secretary','treasurer','head','member')),
  vertical  text,
  active    boolean not null default true
);

create table leads (
  id                  uuid primary key default gen_random_uuid(),
  kind                text not null check (kind in ('startup','sponsor','mentor')),
  email               text not null,         -- normalized
  first_name          text,
  last_name           text,
  title               text,
  org_name            text,
  org_domain          text,
  sector              text,
  city                text,
  stage               text check (stage in ('idea','prototype','mvp','revenue')),
  team_size           int,
  pitch               text,
  college_affiliated  boolean not null default false,
  source              text not null check (source in ('web_form','csv_import','event','referral')),
  status              text not null default 'new'
                      check (status in ('new','contacted','screening','interview','in_talks',
                                        'proposal_sent','onboarded','confirmed','rejected','declined')),
  score               int,
  score_reasons       jsonb,
  owner_id            text references members(id),
  first_touch_due_at  timestamptz,
  first_touched_at    timestamptz,
  next_follow_up_at   timestamptz,
  checklist           jsonb,
  created_at          timestamptz not null default now(),
  unique (email, kind)
);

create table quarantine (
  id          uuid primary key default gen_random_uuid(),
  raw         jsonb not null,
  reason      text not null,
  created_at  timestamptz not null default now()
);

create table activities (
  id        uuid primary key default gen_random_uuid(),
  lead_id   uuid not null references leads(id),
  member_id text not null references members(id),
  type      text not null check (type in ('call','email','meeting','message','note')),
  note      text not null,
  at        timestamptz not null default now()
);

create table tasks (
  id        uuid primary key default gen_random_uuid(),
  lead_id   uuid not null references leads(id),
  owner_id  text references members(id),
  title     text not null,
  due_at    timestamptz not null,
  done      boolean not null default false
);

create table enrichment_log (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references leads(id),
  provider    text not null,
  field       text not null,
  old_value   text,
  new_value   text,
  status      text not null check (status in ('applied','failed','skipped')),
  error       text,
  created_at  timestamptz not null default now()
);

create table automation_runs (
  id          uuid primary key default gen_random_uuid(),
  rule_id     text not null,
  lead_id     uuid references leads(id),
  status      text not null check (status in ('succeeded','failed','skipped')),
  error       text,
  attempts    int not null default 1,
  ran_at      timestamptz not null default now()
);
