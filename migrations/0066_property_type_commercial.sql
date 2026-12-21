-- Commercial properties: tag each Property Record as residential (default) or commercial,
-- with an optional company / property name (e.g. "Atlanta Country Club").
-- Additive and idempotent: safe to run twice. Existing rows stay residential.

alter table properties add column if not exists property_type text not null default 'residential';
alter table properties add column if not exists organization_name text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'properties_property_type_check'
      and conrelid = 'properties'::regclass
  ) then
    alter table properties
      add constraint properties_property_type_check
      check (property_type in ('residential', 'commercial'));
  end if;
end $$;

create index if not exists properties_company_property_type_idx
  on properties (company_id, property_type);
