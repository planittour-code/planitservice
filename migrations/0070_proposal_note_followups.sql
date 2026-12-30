-- Customer notes: the shop's answer to a note, and the shop's confirmation that
-- the note was handled (Albin, Dec 30, 2026).
-- Additive and idempotent: a new table only. Nothing existing is changed.
--
-- One row per customer note. A note is either a line change request
-- (source_kind 'line', source_id = proposal_items.id) or a customer message in
-- the notes thread (source_kind 'message', source_id = proposal_messages.id).
-- Line change requests keep using proposal_items.review_status for open /
-- settled ('change_review' / 'change_accepted').

create table if not exists proposal_note_followups (
  id text primary key,
  proposal_id text not null references proposals(id) on delete cascade,
  company_id text not null,
  source_kind text not null check (source_kind in ('line', 'message')),
  source_id text not null,
  answer text,
  answered_by text,
  answered_at timestamptz,
  confirmed_by text,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (proposal_id, source_kind, source_id)
);

create index if not exists proposal_note_followups_proposal_idx
  on proposal_note_followups (proposal_id);

alter table proposal_note_followups enable row level security;
revoke all on proposal_note_followups from public;
