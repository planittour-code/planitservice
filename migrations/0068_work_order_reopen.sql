-- Reopen a completed work order for warranty / go-back work (Albin, Dec 24, 2026).
-- 0067 is reserved for the parallel catalog branch (0067_price_book_work_category.sql).
-- The migrator applies pending files by name, so 0067 still runs later if it lands after 0068.
-- Additive and idempotent: safe to run twice. Nothing existing is changed; existing rows stay null.

-- When the work order was last reopened. Null = never reopened. Kept after the
-- job is completed again, so the activity trail and "Reopened" state survive.
alter table work_orders add column if not exists reopened_at timestamptz;

-- Saved worker classification: '1099' (contractor) or 'w2' (employee). Null = not set.
-- Guarded so it is a no-op if shop_workers (0064) is absent.
do $$
begin
  if to_regclass('shop_workers') is null then
    return;
  end if;
  alter table shop_workers add column if not exists employment_type text;
  if not exists (
    select 1 from pg_constraint
    where conname = 'shop_workers_employment_type_chk'
      and conrelid = 'shop_workers'::regclass
  ) then
    alter table shop_workers
      add constraint shop_workers_employment_type_chk
      check (employment_type is null or employment_type in ('1099', 'w2'));
  end if;
end $$;
