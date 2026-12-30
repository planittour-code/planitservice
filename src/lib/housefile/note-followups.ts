/**
 * Customer notes: answer + confirm (Albin, Dec 30, 2026).
 *
 * A customer note is either a line change request (proposal_items with
 * review_status 'change_review' while open, 'change_accepted' once settled) or
 * a customer message in the proposal notes thread (proposal_messages with
 * author_role 'homeowner'). The shop writes an answer, which is posted to the
 * notes thread and emailed to the customer like any shop note, and then
 * confirms the note as handled.
 *
 * Answers and confirmations live in proposal_note_followups (migration 0070).
 * Reads degrade to "no follow-ups" until that migration has run.
 *
 * Keep this module free of "@/..." imports so tests can load it with plain Node.
 */
import type { Sql } from "../db";

export type NoteSourceKind = "line" | "message";

export type NoteFollowup = {
  source_kind: NoteSourceKind;
  source_id: string;
  answer: string | null;
  answered_by: string | null;
  answered_at: string | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
};

export type CustomerNote = {
  kind: NoteSourceKind;
  id: string;
  /** Line name for a line change request; null for a customer message. */
  lineName: string | null;
  /** False when the line is not included on the estimate. */
  included: boolean | null;
  author: string;
  body: string;
  createdAt: string | null;
  answer: string | null;
  answeredBy: string | null;
  answeredAt: string | null;
  confirmed: boolean;
  confirmedBy: string | null;
  confirmedAt: string | null;
};

function iso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function missingTable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /proposal_note_followups/.test(msg) && /(does not exist|no such table)/i.test(msg);
}

export async function readNoteFollowups(sql: Sql, proposalId: string): Promise<NoteFollowup[]> {
  try {
    const rows = await sql<NoteFollowup>`
      select source_kind, source_id, answer, answered_by, answered_at, confirmed_by, confirmed_at
      from proposal_note_followups where proposal_id = ${proposalId}
    `;
    return rows.map((r) => ({
      ...r,
      answered_at: iso(r.answered_at),
      confirmed_at: iso(r.confirmed_at),
    }));
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}

/**
 * Every customer note on a proposal: line change requests (including lines
 * that are not included, and lines whose own note text is empty) and customer
 * messages in the thread.
 */
export async function loadCustomerNotes(sql: Sql, proposalId: string): Promise<CustomerNote[]> {
  const followups = await readNoteFollowups(sql, proposalId);
  const fu = (kind: NoteSourceKind, id: string) =>
    followups.find((f) => f.source_kind === kind && f.source_id === id);

  const lines = await sql<{
    id: string;
    name: string;
    included: boolean;
    homeowner_note: string | null;
    review_status: string | null;
  }>`
    select id, name, included, homeowner_note, review_status
    from proposal_items
    where proposal_id = ${proposalId}
      and (
        review_status in ('change_review', 'change_accepted')
        or (homeowner_note is not null and length(trim(homeowner_note)) > 0)
      )
    order by sort_order
  `;
  const messages = await sql<{
    id: string;
    author_name: string | null;
    body: string;
    created_at: string | Date;
  }>`
    select id, author_name, body, created_at from proposal_messages
    where proposal_id = ${proposalId} and author_role = 'homeowner'
    order by created_at, id
  `;

  const notes: CustomerNote[] = [];
  for (const line of lines) {
    const f = fu("line", line.id);
    const confirmed = line.review_status !== "change_review";
    notes.push({
      kind: "line",
      id: line.id,
      lineName: line.name,
      included: Boolean(line.included),
      author: "Customer",
      body: line.homeowner_note?.trim() || "Change request on this line (no note text saved on the line).",
      createdAt: null,
      answer: f?.answer ?? null,
      answeredBy: f?.answered_by ?? null,
      answeredAt: f?.answered_at ?? null,
      confirmed,
      confirmedBy: confirmed ? (f?.confirmed_by ?? null) : null,
      confirmedAt: confirmed ? (f?.confirmed_at ?? null) : null,
    });
  }
  for (const m of messages) {
    const f = fu("message", m.id);
    notes.push({
      kind: "message",
      id: m.id,
      lineName: null,
      included: null,
      author: m.author_name?.trim() || "Customer",
      body: m.body,
      createdAt: iso(m.created_at),
      answer: f?.answer ?? null,
      answeredBy: f?.answered_by ?? null,
      answeredAt: f?.answered_at ?? null,
      confirmed: Boolean(f?.confirmed_at),
      confirmedBy: f?.confirmed_by ?? null,
      confirmedAt: f?.confirmed_at ?? null,
    });
  }
  return notes;
}

async function ownedProposal(sql: Sql, companyId: string, proposalId: string) {
  const rows = await sql<{ id: string; company_id: string }>`
    select id, company_id from proposals where id = ${proposalId} and company_id = ${companyId} limit 1
  `;
  if (!rows[0]) throw new Error("Proposal not found");
  return rows[0];
}

async function noteLabel(sql: Sql, proposalId: string, kind: NoteSourceKind, id: string): Promise<string> {
  if (kind === "line") {
    const rows = await sql<{ name: string }>`
      select name from proposal_items where id = ${id} and proposal_id = ${proposalId} limit 1
    `;
    if (!rows[0]) throw new Error("Note not found");
    return rows[0].name;
  }
  const rows = await sql<{ id: string }>`
    select id from proposal_messages
    where id = ${id} and proposal_id = ${proposalId} and author_role = 'homeowner' limit 1
  `;
  if (!rows[0]) throw new Error("Note not found");
  return "your note";
}

export function noteAnswerMessage(label: string, answer: string, kind: NoteSourceKind) {
  return kind === "line" ? `Answer on ${label}: ${answer}` : `Answer to ${label}: ${answer}`;
}

/**
 * Save the shop's answer to one customer note and post it to the notes thread.
 * Returns the thread message body so the caller can email the customer.
 */
export async function answerCustomerNote(
  sql: Sql,
  input: {
    companyId: string;
    proposalId: string;
    kind: NoteSourceKind;
    noteId: string;
    answer: string;
    actor: string;
    shopName: string;
  },
): Promise<{ message: string }> {
  await ownedProposal(sql, input.companyId, input.proposalId);
  const answer = input.answer.trim().replace(/\r\n/g, "\n").slice(0, 4000);
  if (!answer) throw new Error("Write an answer first.");
  const label = await noteLabel(sql, input.proposalId, input.kind, input.noteId);
  await sql`
    insert into proposal_note_followups (
      id, proposal_id, company_id, source_kind, source_id, answer, answered_by, answered_at
    ) values (
      ${crypto.randomUUID()}, ${input.proposalId}, ${input.companyId}, ${input.kind}, ${input.noteId},
      ${answer}, ${input.actor}, now()
    )
    on conflict (proposal_id, source_kind, source_id) do update
      set answer = excluded.answer,
          answered_by = excluded.answered_by,
          answered_at = excluded.answered_at,
          updated_at = now()
  `;
  const message = noteAnswerMessage(label, answer, input.kind);
  await sql`
    insert into proposal_messages (id, proposal_id, author_role, author_name, body)
    values (${crypto.randomUUID()}, ${input.proposalId}, 'contractor', ${input.shopName}, ${message})
  `;
  return { message };
}

/**
 * Confirm one customer note as handled. Needs an answer first. For a line
 * change request this sets review_status 'change_accepted', the same flag
 * saving the line sets, so the customer's online Accept is no longer held.
 */
export async function confirmCustomerNote(
  sql: Sql,
  input: {
    companyId: string;
    proposalId: string;
    kind: NoteSourceKind;
    noteId: string;
    actor: string;
  },
): Promise<{ ok: true }> {
  await ownedProposal(sql, input.companyId, input.proposalId);
  await noteLabel(sql, input.proposalId, input.kind, input.noteId);
  const existing = (await readNoteFollowups(sql, input.proposalId)).find(
    (f) => f.source_kind === input.kind && f.source_id === input.noteId,
  );
  if (!existing?.answer?.trim()) throw new Error("Write an answer to this note before confirming it.");
  await sql`
    update proposal_note_followups
    set confirmed_by = ${input.actor}, confirmed_at = coalesce(confirmed_at, now()), updated_at = now()
    where proposal_id = ${input.proposalId} and source_kind = ${input.kind} and source_id = ${input.noteId}
  `;
  if (input.kind === "line") {
    await sql`
      update proposal_items set review_status = 'change_accepted'
      where id = ${input.noteId} and proposal_id = ${input.proposalId} and review_status = 'change_review'
    `;
  }
  return { ok: true };
}
