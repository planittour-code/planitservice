-- R1.3: let a shop move a Materials product to another work category.
-- Additive and idempotent: safe to run twice. Nullable, no default, no backfill:
-- existing rows stay null and keep the category from the name rules.

alter table price_book add column if not exists work_category text;
