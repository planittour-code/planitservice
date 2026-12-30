/**
 * Accept by phone: the shop records a client's verbal confirmation and the
 * estimate becomes accepted, exactly like the customer's own Accept click
 * (acceptProposalPublic), plus an audit trail of who recorded it.
 *
 * Side effects that live in server.ts (filing the job on the Property Record,
 * the complimentary window) are passed in so both accept paths share one
 * implementation and this module stays loadable by plain Node tests.
 *
 * Keep this module free of "@/..." imports so tests can load it with plain Node.
 */
import type { Sql } from "../db";
import { ensureWorkOrder } from "./work-orders";

function easternToday(from = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(from);
  const bag: Record<string, string> = {};
  for (const part of parts) if (part.type !== "literal") bag[part.type] = part.value;
  return `${bag.year}-${bag.month}-${bag.day}`;
}

/**
 * Full proposals row, as loaded by `select *`. writeAcceptedWorkToFiles reads
 * company_id, title, accepted_at, etc., so a partial row (id only) is not enough.
 * accepted_at is a timestamptz: pg / PGLite hand it back as a Date at runtime.
 */
export type AcceptedProposalRow = {
  id: string;
  company_id: string;
  property_id: string;
  status: string;
  title: string;
  accepted_at: string | Date | null;
  [column: string]: unknown;
};

export type VerbalAcceptDeps = {
  /** writeAcceptedWorkToFiles from server.ts. */
  fileAcceptedWork: (sql: Sql, proposal: AcceptedProposalRow) => Promise<void>;
  /** stampComplimentaryWindow from booking.ts. */
  stampComplimentaryWindow: (sql: Sql, propertyId: string, startedAt: Date) => Promise<void>;
  /** sundayOfWeek from maintain.ts. */
  sundayOfWeek: () => string;
};

export type VerbalAcceptResult = {
  ok: true;
  /** True when the estimate was already accepted/completed before this call. */
  already: boolean;
  /** True when the caller should send the accepted-estimate email (first accept only). */
  sendAcceptedEmail: boolean;
  status: string;
  workOrderId: string | null;
  audit: string | null;
};

export function verbalAuditText(actor: string, note: string | null | undefined, homeownerName?: string | null) {
  const clean = (note ?? "").trim().replace(/\s+/g, " ").slice(0, 500);
  const who = clean || (homeownerName?.trim() ? `${homeownerName.trim()} — verbal confirmation by phone` : "verbal confirmation by phone");
  return `Verbal confirmation recorded by ${actor} (phone): ${who}`;
}

export async function acceptProposalVerbalForShop(
  sql: Sql,
  input: { proposalId: string; companyId: string; actor: string; note?: string | null },
  deps: VerbalAcceptDeps,
): Promise<VerbalAcceptResult> {
  // Ownership: only the shop that owns the estimate can record a verbal accept.
  const rows = await sql<{
    id: string;
    property_id: string;
    status: string;
  }>`
    select id, property_id, status from proposals
    where id = ${input.proposalId} and company_id = ${input.companyId}
    limit 1
  `;
  const current = rows[0];
  if (!current) throw new Error("Proposal not found");

  if (current.status === "pending") {
    throw new Error("This estimate is waiting on the owner to approve the cost. Approve and send it first.");
  }
  if (current.status === "completed") {
    throw new Error("This job is already marked complete.");
  }

  let already = current.status === "accepted";
  if (!already) {
    // Open change-request notes do not block a phone confirmation: the shop is
    // on the call with the client and addresses the notes as the job progresses.
    // The notes stay open and show on the work order, where the shop answers and
    // confirms each one. (The customer's own online Accept stays blocked by open
    // notes in acceptProposalPublic.)
    const hold = easternToday();
    const started = new Date();
    // Guard on status so two quick clicks (or a race with the customer's own
    // Accept click) only accept once.
    const updated = await sql<{ id: string }>`
      update proposals
      set status = ${"accepted"},
          accepted_at = now(),
          started_work_at = coalesce(started_work_at, now()),
          scheduled_on = coalesce(scheduled_on, ${hold}::date)
      where id = ${current.id}
        and company_id = ${input.companyId}
        and status not in (${"accepted"}, ${"completed"}, ${"pending"})
      returning id
    `;
    if (!updated[0]) {
      // Lost a race with another accept (customer's click or a second tab).
      already = true;
    } else {
      await deps.stampComplimentaryWindow(sql, current.property_id, started);
      await sql`
        update proposal_items
        set review_status = ${"accepted"}
        where proposal_id = ${current.id} and included = true
          and (review_status is null or review_status <> ${"change_review"})
      `;
    }
  }

  // Full row (like acceptProposalPublic): writeAcceptedWorkToFiles needs
  // company_id, title, accepted_at and the rest of the proposal.
  const proposal = (
    await sql<AcceptedProposalRow>`
      select * from proposals where id = ${current.id} limit 1
    `
  )[0]!;
  await deps.fileAcceptedWork(sql, proposal);

  // Work order: idempotent, one per proposal.
  let workOrderId: string | null = null;
  try {
    const ensured = await ensureWorkOrder(sql, proposal.id, input.actor);
    workOrderId = ensured?.workOrder.id ?? null;
  } catch (err) {
    console.error("[work-orders] auto-create on verbal accept failed", err);
  }

  if (already) {
    return { ok: true, already: true, sendAcceptedEmail: false, status: proposal.status, workOrderId, audit: null };
  }

  const homeowner = (
    await sql<{ homeowner_name: string | null }>`
      select homeowner_name from properties where id = ${proposal.property_id} limit 1
    `
  )[0];
  const audit = verbalAuditText(input.actor, input.note, homeowner?.homeowner_name);

  // Audit trail: proposal activity (delivery timeline), the proposal notes
  // thread, and the work order activity log.
  try {
    await sql`
      insert into proposal_events (id, proposal_id, send_id, kind, detail)
      values (${crypto.randomUUID()}, ${proposal.id}, ${null}, ${"accepted"}, ${audit})
    `;
  } catch (err) {
    console.error("[proposal] verbal accept event insert failed", err);
  }
  await sql`
    insert into proposal_messages (id, proposal_id, author_role, author_name, body)
    values (${crypto.randomUUID()}, ${proposal.id}, ${"contractor"}, ${input.actor}, ${audit})
  `;
  if (workOrderId) {
    await sql`
      insert into work_order_events (id, work_order_id, company_id, actor, kind, from_status, to_status, detail)
      values (${crypto.randomUUID()}, ${workOrderId}, ${input.companyId}, ${input.actor}, ${"updated"}, ${null}, ${null}, ${audit})
    `;
  }

  return { ok: true, already: false, sendAcceptedEmail: true, status: proposal.status, workOrderId, audit };
}
