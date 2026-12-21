-- Saved workers per shop, for the Work Order assignee dropdown.
-- Each worker is a name + email the shop can pick when assigning a job.
-- Additive and idempotent: safe to run twice. Nothing existing is changed.

create table if not exists shop_workers (
  id text primary key,
  company_id text not null references companies(id) on delete cascade,
  name text not null,
  email text not null
    check (email = lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  created_at timestamptz not null default now(),
  constraint shop_workers_company_email_uniq unique (company_id, email)
);

create index if not exists shop_workers_company_idx on shop_workers (company_id, name);

-- Same lock-down as 0015: the app connects as the DATABASE_URL role; the
-- Supabase Data API roles get nothing.
alter table shop_workers enable row level security;
revoke all on shop_workers from public;
