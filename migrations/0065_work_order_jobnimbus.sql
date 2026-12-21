-- JobNimbus sync for Gutters Plus / Painting Plus work orders (Part 2).
-- Records which JobNimbus work order (and contact) a PlanitService work order
-- was sent to, so the panel can show "Sent to JobNimbus" and a second click
-- never creates a duplicate in JobNimbus.
-- Additive and idempotent: safe to run twice. Nothing existing is changed.

alter table work_orders add column if not exists jobnimbus_work_order_id text;
alter table work_orders add column if not exists jobnimbus_contact_id text;
alter table work_orders add column if not exists jobnimbus_number text;
alter table work_orders add column if not exists jobnimbus_synced_at timestamptz;
