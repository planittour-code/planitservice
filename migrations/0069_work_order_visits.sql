-- Service rider / maintenance plan visits (Albin, Dec 24, 2026, 1:01 PM ET):
-- "because its a service rider contract it will have 2 more works orders created,
--  one every 4 months or so and the work order should keep track of that on the
--  work order 1 of 3 , 2 of 3, 3 of 3".
-- 0067 is reserved for the parallel catalog branch (0067_price_book_work_category.sql);
-- 0068 (work order reopen) is on this same branch.
-- Additive and safe: no rows are deleted or rewritten. Existing work orders get
-- visit_index 1 (they were the only work order of their proposal).

-- Visit number within the proposal's series: 1, 2, 3...
alter table work_orders add column if not exists visit_index int not null default 1;

-- The contract's number of visits ("of 3"), set by the shop. Null = not set;
-- the app then reads it from the contract text when it says so (e.g. "3 Cleans per Year").
alter table proposals add column if not exists visit_count int;

-- Replace "one work order per proposal" with "one work order per proposal per visit".
-- The new unique index is created BEFORE the old constraint is dropped, so the table
-- is never without a uniqueness guard. Because every existing row has visit_index 1,
-- (proposal_id, visit_index) is exactly as strict as proposal_id was for them, and a
-- one-off proposal (visit_index always 1) still gets exactly one work order.
create unique index if not exists work_orders_proposal_visit_uniq
  on work_orders (proposal_id, visit_index);

alter table work_orders drop constraint if exists work_orders_proposal_uniq;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'work_orders_visit_index_chk'
      and conrelid = 'work_orders'::regclass
  ) then
    alter table work_orders
      add constraint work_orders_visit_index_chk check (visit_index >= 1);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'proposals_visit_count_chk'
      and conrelid = 'proposals'::regclass
  ) then
    alter table proposals
      add constraint proposals_visit_count_chk check (visit_count is null or visit_count >= 1);
  end if;
end $$;
