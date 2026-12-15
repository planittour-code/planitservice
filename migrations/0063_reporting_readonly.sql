-- Read-only reporting: aggregate views plus a locked-down login role.
--
-- Counts only, grouped by day in America/New_York. No names, emails, addresses, tokens or ids ever
-- leave these views. The views are owned by postgres and run as their owner (security_invoker =
-- false), so reporting_ro needs no grant on any public table. The role has NO password here:
-- Albin sets it in the Supabase SQL editor after this migration is applied (see docs/REPORTING.md).
--
-- (Every is_test expression is wrapped in coalesce(..., false): ilike on a null column is null, which would
-- otherwise make is_test null and drop rows from a 'where not is_test' filter.)
-- Test data is not filtered out. Every view carries an is_test column instead, so a report can
-- drop it (where not is_test) or compare it. A test row is one matching any of: a name like
-- 'Coder QA%', an email like 'planittour+qa%' or homeowner.test+ps@example.com, an address like
-- '123 Test Street%', notes or an estimate title like 'TEST -%'.
--
-- Not included: Resend webhook events. No table stores them (delivery state is polled into
-- proposal_sends / proposal_events), so there is no email_events_daily view. The delivery counts
-- that do exist are columns on estimates_sent_daily.

create schema if not exists reporting;

-- 1. signups_daily ---------------------------------------------------------------------------
-- New accounts per day. role_today is the account's role now (accounts have no role column):
-- shop (owns or is on a shop team), manager (owns or is on a portfolio), homeowner (has a profile
-- or owns a Property Record), otherwise none.
create or replace view reporting.signups_daily with (security_invoker = false) as
with u as (
  select
    (x."createdAt" at time zone 'America/New_York')::date as day,
    coalesce((
      x.email ilike 'planittour+qa%'
      or lower(x.email) = 'homeowner.test+ps@example.com'
      or x.name ilike 'Coder QA%'
    ), false) as is_test,
    case
      when exists (select 1 from public.companies c where c.user_id = x.id)
        or exists (select 1 from public.company_members m where m.user_id = x.id) then 'shop'
      when exists (select 1 from public.portfolios p where p.user_id = x.id)
        or exists (select 1 from public.portfolio_members pm where pm.user_id = x.id) then 'manager'
      when exists (select 1 from public.homeowner_profiles h where h.user_id = x.id)
        or exists (select 1 from public.properties pr where pr.homeowner_user_id = x.id) then 'homeowner'
      else 'none'
    end as role_today
  from public."user" x
)
select day, role_today, is_test, count(*)::int as signups
from u
group by day, role_today, is_test;

-- 2. estimates_sent_daily ----------------------------------------------------------------------
-- proposals_sent: estimates whose first send fell on that day (proposals.sent_at).
-- emails_sent: estimate emails sent (proposal_sends rows), and how many of those later show as
-- delivered / opened / bounced. Those states are polled from Resend, not received by webhook.
create or replace view reporting.estimates_sent_daily with (security_invoker = false) as
with prop as (
  select
    (p.sent_at at time zone 'America/New_York')::date as day,
    coalesce((
      pr.homeowner_name ilike 'Coder QA%'
      or pr.homeowner_email ilike 'planittour+qa%'
      or lower(pr.homeowner_email) = 'homeowner.test+ps@example.com'
      or pr.address_line ilike '123 Test Street%'
      or pr.notes ilike 'TEST -%'
      or p.title ilike 'TEST -%'
    ), false) as is_test
  from public.proposals p
  left join public.properties pr on pr.id = p.property_id
  where p.sent_at is not null
),
prop_n as (
  select day, is_test, count(*)::int as proposals_sent from prop group by day, is_test
),
mail as (
  select
    (s.created_at at time zone 'America/New_York')::date as day,
    coalesce((
      pr.homeowner_name ilike 'Coder QA%'
      or pr.homeowner_email ilike 'planittour+qa%'
      or lower(pr.homeowner_email) = 'homeowner.test+ps@example.com'
      or lower(s.to_email) = 'homeowner.test+ps@example.com'
      or s.to_email ilike 'planittour+qa%'
      or pr.address_line ilike '123 Test Street%'
      or pr.notes ilike 'TEST -%'
      or p.title ilike 'TEST -%'
    ), false) as is_test,
    s.delivered_at, s.opened_at, s.bounced_at
  from public.proposal_sends s
  left join public.proposals p on p.id = s.proposal_id
  left join public.properties pr on pr.id = p.property_id
),
mail_n as (
  select
    day, is_test,
    count(*)::int as emails_sent,
    (count(*) filter (where delivered_at is not null))::int as emails_delivered,
    (count(*) filter (where opened_at is not null))::int as emails_opened,
    (count(*) filter (where bounced_at is not null))::int as emails_bounced
  from mail
  group by day, is_test
)
select
  coalesce(a.day, b.day) as day,
  coalesce(a.is_test, b.is_test) as is_test,
  coalesce(a.proposals_sent, 0) as proposals_sent,
  coalesce(b.emails_sent, 0) as emails_sent,
  coalesce(b.emails_delivered, 0) as emails_delivered,
  coalesce(b.emails_opened, 0) as emails_opened,
  coalesce(b.emails_bounced, 0) as emails_bounced
from prop_n a
full join mail_n b on a.day = b.day and a.is_test = b.is_test;

-- 3. estimate_requests_daily -------------------------------------------------------------------
-- invites_public_form: requests that opened a work invite on a Property Record from /project or
--   /book (attach or new record paths). invites_shop_named: invites a shop sent from the app.
-- shop_leads_web / shop_leads_voice: new shop-side lead rows opened from the public form or the
--   voice line. A lead-only request (claimed or ambiguous address) lands here and creates no
--   invite, but nothing stored marks it, so lead-only cannot be split out without a new column.
create or replace view reporting.estimate_requests_daily with (security_invoker = false) as
with ev as (
  select
    (i.created_at at time zone 'America/New_York')::date as day,
    coalesce((
      pr.homeowner_name ilike 'Coder QA%'
      or pr.homeowner_email ilike 'planittour+qa%'
      or lower(pr.homeowner_email) = 'homeowner.test+ps@example.com'
      or pr.address_line ilike '123 Test Street%'
      or pr.notes ilike 'TEST -%'
      or i.title ilike 'TEST -%'
      or i.body ilike '%Coder QA%'
    ), false) as is_test,
    case when i.invited_by_user_id = 'mailer' then 'invite_public_form' else 'invite_shop_named' end as kind
  from public.file_work_invites i
  left join public.properties pr on pr.id = i.property_id
  union all
  select
    (l.created_at at time zone 'America/New_York')::date,
    coalesce((
      l.homeowner_name ilike 'Coder QA%'
      or l.homeowner_email ilike 'planittour+qa%'
      or lower(l.homeowner_email) = 'homeowner.test+ps@example.com'
      or l.address_line ilike '123 Test Street%'
      or l.notes ilike 'TEST -%'
    ), false),
    case when l.notes ilike 'Opened from voice%' then 'shop_lead_voice' else 'shop_lead_web' end
  from public.properties l
  where l.company_id <> 'co_household'
    and (l.notes ilike 'Opened from web%' or l.notes ilike 'Opened from voice%')
)
select
  day,
  is_test,
  (count(*) filter (where kind = 'invite_public_form'))::int as invites_public_form,
  (count(*) filter (where kind = 'invite_shop_named'))::int as invites_shop_named,
  (count(*) filter (where kind = 'shop_lead_web'))::int as shop_leads_web,
  (count(*) filter (where kind = 'shop_lead_voice'))::int as shop_leads_voice
from ev
group by day, is_test;

-- Ownership: the views run as their owner, which must be able to read public tables (postgres
-- owns them). Skipped where there is no postgres role (local PGLite uses its own superuser).
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'postgres')
     and pg_has_role(current_user, 'postgres', 'member') then
    alter view reporting.signups_daily owner to postgres;
    alter view reporting.estimates_sent_daily owner to postgres;
    alter view reporting.estimate_requests_daily owner to postgres;
  end if;
end $$;

-- 4. The role: login, no password, read only, cannot touch public ------------------------------
do $$ begin if not exists (select 1 from pg_roles where rolname='reporting_ro') then create role reporting_ro login nobypassrls noinherit nocreatedb nocreaterole; end if; end $$;
alter role reporting_ro set default_transaction_read_only = on;
alter role reporting_ro set statement_timeout = '15s';
alter role reporting_ro set idle_in_transaction_session_timeout='30s';
alter role reporting_ro connection limit 3;
revoke all on schema public from reporting_ro;
revoke all on all tables in schema public from reporting_ro;
grant usage on schema reporting to reporting_ro;
grant select on all tables in schema reporting to reporting_ro;
-- Views added later in this schema by the same owner get the same read grant.
alter default privileges in schema reporting grant select on tables to reporting_ro;

-- Nobody else reaches the schema. anon / authenticated are the Supabase Data API roles; they are
-- absent on local PGLite, so these are skipped there. PUBLIC is revoked everywhere.
revoke all on schema reporting from public;
revoke all on all tables in schema reporting from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on schema reporting from anon;
    revoke all on all tables in schema reporting from anon;
    alter default privileges in schema reporting revoke all on tables from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on schema reporting from authenticated;
    revoke all on all tables in schema reporting from authenticated;
    alter default privileges in schema reporting revoke all on tables from authenticated;
  end if;
end $$;
