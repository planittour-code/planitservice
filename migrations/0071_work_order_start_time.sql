-- Work order start time (Albin, Dec 30, 2026).
-- Additive and idempotent. Stored as local wall-clock text 'HH:MM' (24-hour),
-- not a timestamp, so there is no timezone drift. Null = no start time set.
alter table work_orders add column if not exists start_time text;

-- End time, local wall-clock text 'HH:MM'. When a start time is set, the end is
-- filled as one hour later unless the shop changes it. Actual times can be
-- corrected when the job is completed on site.
alter table work_orders add column if not exists end_time text;
