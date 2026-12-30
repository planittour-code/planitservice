/**
 * Work orders (Sprint 1 #4). One WO per proposal, opened by the shop with
 * "Create work order" once the estimate is accepted (accept itself never
 * creates one), and kept in sync with the legacy proposal columns:
 *
 *   WO start_date   <-> proposals.scheduled_on
 *   WO in_progress   -> proposals.started_work_at (first time only)
 *   WO complete     <-> proposals.status = 'completed'
 *
 * Nothing here writes to the Property Record (jobs / job_specs). Filing stays
 * on accept (writeAcceptedWorkToFiles in server.ts).
 *
 * Every read and write is scoped by company_id. Keep this module free of
 * "@/..." imports so tests can load it with plain Node.
 */
import type { Sql } from "../db";

export const WORK_ORDER_STATUSES = ["scheduled", "in_progress", "complete", "cancelled"] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export type WorkOrder = {
  id: string;
  company_id: string;
  property_id: string;
  proposal_id: string;
  number: number;
  assignee_email: string | null;
  start_date: string | null;
  /** Local wall-clock "HH:MM" (migration 0071). Null/absent = not set. */
  start_time?: string | null;
  /** Local wall-clock "HH:MM" (migration 0071). */
  end_time?: string | null;
  end_date: string | null;
  status: WorkOrderStatus;
  notes: string | null;
  show_prices: boolean;
  created_at: string;
  updated_at: string;
  /** When the work order was last reopened after completion (migration 0068). Null/absent = never. */
  reopened_at?: string | null;
  /** Visit number in a service rider series (migration 0069). 1 for one-off jobs and first visits. */
  visit_index?: number | null;
};

export type WorkOrderItem = {
  id: string;
  work_order_id: string;
  source_item_id: string | null;
  sort_order: number;
  name: string;
  description: string | null;
  qty: number;
  unit: string;
  unit_price: number;
  manufacturer: string | null;
  product_name: string | null;
  sku: string | null;
  color: string | null;
  location_note: string | null;
  warranty_years: number | null;
  warranty_terms: string | null;
};

export type WorkOrderEvent = {
  id: string;
  work_order_id: string;
  company_id: string;
  actor: string;
  kind: "created" | "status" | "updated" | "notified" | "notify_failed" | "reopened";
  from_status: WorkOrderStatus | null;
  to_status: WorkOrderStatus | null;
  detail: string | null;
  created_at: string;
};

export type WorkOrderBundle = {
  workOrder: WorkOrder;
  items: WorkOrderItem[];
  events: WorkOrderEvent[];
};

/** What PMs and homeowners may see on the File: status only, no notes. */
export type WorkOrderPublicStatus = {
  number: number;
  status: WorkOrderStatus;
  start_date: string | null;
  end_date: string | null;
};

const NEXT: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  scheduled: ["in_progress", "complete", "cancelled"],
  in_progress: ["complete", "cancelled"],
  complete: [],
  cancelled: [],
};

export function workOrderStatusLabel(status: WorkOrderStatus): string {
  switch (status) {
    case "scheduled":
      return "Scheduled";
    case "in_progress":
      return "In progress";
    case "complete":
      return "Complete";
    case "cancelled":
      return "Cancelled";
  }
}

export function workOrderNumberLabel(number: number): string {
  return `WO-${String(number).padStart(4, "0")}`;
}

/**
 * True while a work order is in its reopened (warranty / go-back) stretch:
 * it was reopened after completion and has not been completed or cancelled since.
 */
export function isReopenedWorkOrder(wo: {
  status: string;
  reopened_at?: string | Date | null;
}): boolean {
  return Boolean(wo.reopened_at) && wo.status !== "complete" && wo.status !== "cancelled";
}

/** Albin: a reopened work order "could stay in que for 30 days". Counted from the day it was reopened. */
export const REOPEN_QUEUE_DAYS = 30;

/**
 * Jobs page: a job whose work order is reopened stays in Open jobs even when the
 * month it was filed under has closed. It stays there for at least 30 days from
 * the reopen, and after that until the work order is completed or cancelled
 * again (nothing auto-completes or auto-files it when the 30 days end).
 */
export function reopenedJobStaysInOpenJobs(row: {
  work_order_status?: string | null;
  work_order_reopened_at?: string | Date | null;
}): boolean {
  if (!row.work_order_reopened_at || !row.work_order_status) return false;
  return isReopenedWorkOrder({ status: row.work_order_status, reopened_at: row.work_order_reopened_at });
}

export function nextWorkOrderStatuses(status: WorkOrderStatus): WorkOrderStatus[] {
  return NEXT[status] ?? [];
}

export function canTransition(from: WorkOrderStatus, to: WorkOrderStatus): boolean {
  return nextWorkOrderStatuses(from).includes(to);
}

function isStatus(value: string): value is WorkOrderStatus {
  return (WORK_ORDER_STATUSES as readonly string[]).includes(value);
}

function isoDate(value: string | null | undefined): string | null {
  if (value == null) return null;
  const s = String(value).trim().slice(0, 10);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error("Need a real date.");
  const t = Date.parse(`${s}T12:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s) {
    throw new Error("Need a real date.");
  }
  return s;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Trim + lowercase; null for blank. Throws on a malformed address. */
export function normalizeAssigneeEmail(value: string | null | undefined): string | null {
  const s = (value ?? "").trim().toLowerCase();
  if (!s) return null;
  if (s.length > 254 || !EMAIL_RE.test(s)) throw new Error("Enter a valid email for the assignee.");
  return s;
}

export function isValidAssigneeEmail(value: string): boolean {
  const s = value.trim().toLowerCase();
  return s === "" || (s.length <= 254 && EMAIL_RE.test(s));
}

function hydrate(row: WorkOrder): WorkOrder {
  const reopened = row.reopened_at;
  return {
    ...row,
    reopened_at: reopened ? new Date(reopened as unknown as string | Date).toISOString() : null,
    visit_index: row.visit_index == null ? 1 : Number(row.visit_index),
    number: Number(row.number),
    start_date: row.start_date ? String(row.start_date).slice(0, 10) : null,
    start_time: row.start_time ? String(row.start_time).slice(0, 5) : null,
    end_time: row.end_time ? String(row.end_time).slice(0, 5) : null,
    end_date: row.end_date ? String(row.end_date).slice(0, 10) : null,
  };
}

async function logEvent(
  sql: Sql,
  wo: Pick<WorkOrder, "id" | "company_id">,
  actor: string,
  kind: WorkOrderEvent["kind"],
  fromStatus: WorkOrderStatus | null,
  toStatus: WorkOrderStatus | null,
  detail: string | null,
) {
  await sql`
    insert into work_order_events (id, work_order_id, company_id, actor, kind, from_status, to_status, detail)
    values (${crypto.randomUUID()}, ${wo.id}, ${wo.company_id}, ${actor}, ${kind}, ${fromStatus}, ${toStatus}, ${detail})
  `;
}

/**
 * Create the WO for an accepted/completed proposal, or return the one that
 * exists. Idempotent: proposal_id is UNIQUE, so a repeat "Create work order"
 * click (or a race between two) never makes a second.
 * Returns null when the proposal is not sold yet.
 */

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

function isoDay(value: string | null | undefined): string | null {
  const s = value ? String(value).slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/** Sunday that starts the week containing `iso` (the old sold-week hold). */
function sundayOf(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

/**
 * New work orders use the proposal's scheduled date. Older accepts stored the
 * Sunday of the sold week as scheduled_on; that hold is not a real schedule,
 * so a new work order uses today (Eastern) instead. Existing work orders are
 * never rewritten here.
 */
function workOrderStartDate(scheduledOn: string | null, acceptedAt: string | null): string {
  const scheduled = isoDay(scheduledOn);
  const accepted = isoDay(acceptedAt);
  if (scheduled && accepted && scheduled === sundayOf(accepted) && scheduled !== accepted) {
    return easternToday();
  }
  return scheduled ?? easternToday();
}

async function defaultAssigneeEmail(sql: Sql, companyId: string, actor: string): Promise<string | null> {
  const who = actor.trim().toLowerCase();
  if (who && who !== "accepted by customer" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(who)) return who;
  const rows = await sql<{ email: string | null; user_email: string | null }>`
    select c.email, u.email as user_email
    from companies c
    left join "user" u on u.id = c.user_id
    where c.id = ${companyId}
    limit 1
  `;
  const email = (rows[0]?.email || rows[0]?.user_email || "").trim().toLowerCase();
  // Same shape the work_orders assignee check accepts. An invalid shop email stays unassigned.
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
}

export async function ensureWorkOrder(
  sql: Sql,
  proposalId: string,
  actor: string,
): Promise<{ workOrder: WorkOrder; created: boolean } | null> {
  const existing = await firstWorkOrderForProposal(sql, proposalId);
  if (existing) return { workOrder: existing, created: false };
  const proposal = (
    await sql<{
      id: string;
      company_id: string;
      property_id: string;
      status: string;
      scheduled_on: string | null;
      accepted_at: string | null;
    }>`select id, company_id, property_id, status, scheduled_on, accepted_at from proposals where id = ${proposalId} limit 1`
  )[0];
  if (!proposal) throw new Error("Proposal not found");
  if (proposal.status !== "accepted" && proposal.status !== "completed") return null;

  const startDate = workOrderStartDate(proposal.scheduled_on, proposal.accepted_at);
  const assignee = await defaultAssigneeEmail(sql, proposal.company_id, actor);

  const seq = await sql<{ n: number }>`
    update companies set work_order_seq = work_order_seq + 1
    where id = ${proposal.company_id}
    returning work_order_seq as n
  `;
  const number = Number(seq[0]?.n ?? 0);
  if (!number) throw new Error("Shop not found");
  const status: WorkOrderStatus = proposal.status === "completed" ? "complete" : "scheduled";
  const id = crypto.randomUUID();
  // ON CONFLICT DO NOTHING (no target) works both before 0069 (unique proposal_id)
  // and after it (unique proposal_id + visit_index). The new row is always visit 1.
  const inserted = await sql<WorkOrder>`
    insert into work_orders (id, company_id, property_id, proposal_id, number, status, start_date, assignee_email)
    values (
      ${id}, ${proposal.company_id}, ${proposal.property_id}, ${proposal.id}, ${number},
      ${status}, ${startDate}::date, ${assignee}
    )
    on conflict do nothing
    returning *
  `;
  if (!inserted[0]) {
    const raced = await firstWorkOrderForProposal(sql, proposalId);
    return raced ? { workOrder: raced, created: false } : null;
  }
  await sql`
    insert into work_order_items (
      id, work_order_id, source_item_id, sort_order, name, description, qty, unit, unit_price,
      manufacturer, product_name, sku, color, location_note, warranty_years, warranty_terms
    )
    select
      md5(${id} || ':' || pi.id), ${id}, pi.id, pi.sort_order, pi.name, pi.description, pi.qty, pi.unit,
      pi.unit_price, pi.manufacturer, pi.product_name, pi.sku, pi.color, pi.location_note,
      pi.warranty_years, pi.warranty_terms
    from proposal_items pi
    where pi.proposal_id = ${proposal.id} and pi.included = true
    order by pi.sort_order
  `;
  const wo = hydrate(inserted[0]);
  await logEvent(sql, wo, actor, "created", null, status, null);
  return { workOrder: wo, created: true };
}

async function ownedWorkOrder(sql: Sql, companyId: string, workOrderId: string): Promise<WorkOrder> {
  const rows = await sql<WorkOrder>`
    select * from work_orders where id = ${workOrderId} and company_id = ${companyId} limit 1
  `;
  if (!rows[0]) throw new Error("Work order not found");
  return hydrate(rows[0]);
}

/** Full WO for the shop that owns it. Another shop gets "not found". */
export async function loadWorkOrderForCompany(
  sql: Sql,
  companyId: string,
  workOrderId: string,
): Promise<WorkOrderBundle> {
  const workOrder = await ownedWorkOrder(sql, companyId, workOrderId);
  return loadBundle(sql, workOrder);
}

/**
 * The proposal's first work order (visit 1; the only one for a one-off job).
 * Works before migration 0069 (no visit_index column) too.
 */
async function firstWorkOrderForProposal(
  sql: Sql,
  proposalId: string,
  companyId?: string,
): Promise<WorkOrder | null> {
  const rows = (await visitsReady(sql))
    ? companyId
      ? await sql<WorkOrder>`select * from work_orders where proposal_id = ${proposalId} and company_id = ${companyId} order by visit_index, created_at limit 1`
      : await sql<WorkOrder>`select * from work_orders where proposal_id = ${proposalId} order by visit_index, created_at limit 1`
    : companyId
      ? await sql<WorkOrder>`select * from work_orders where proposal_id = ${proposalId} and company_id = ${companyId} limit 1`
      : await sql<WorkOrder>`select * from work_orders where proposal_id = ${proposalId} limit 1`;
  return rows[0] ? hydrate(rows[0]) : null;
}

/**
 * Shop's WO for one of its own proposals, or null when none exists yet.
 * With several visits, returns visit 1 unless workOrderId picks another visit.
 */
export async function loadWorkOrderForProposal(
  sql: Sql,
  companyId: string,
  proposalId: string,
  workOrderId?: string | null,
): Promise<WorkOrderBundle | null> {
  if (workOrderId) {
    const rows = await sql<WorkOrder>`
      select * from work_orders
      where id = ${workOrderId} and proposal_id = ${proposalId} and company_id = ${companyId} limit 1
    `;
    if (!rows[0]) return null;
    return loadBundle(sql, hydrate(rows[0]));
  }
  const wo = await firstWorkOrderForProposal(sql, proposalId, companyId);
  if (!wo) return null;
  return loadBundle(sql, wo);
}

async function loadBundle(sql: Sql, workOrder: WorkOrder): Promise<WorkOrderBundle> {
  const items = await sql<WorkOrderItem>`
    select * from work_order_items where work_order_id = ${workOrder.id} order by sort_order, name
  `;
  const events = await sql<WorkOrderEvent>`
    select * from work_order_events
    where work_order_id = ${workOrder.id} and company_id = ${workOrder.company_id}
    order by created_at, id
  `;
  return {
    workOrder,
    items: items.map((i) => ({
      ...i,
      qty: Number(i.qty),
      unit_price: Number(i.unit_price),
      sort_order: Number(i.sort_order),
      warranty_years: i.warranty_years == null ? null : Number(i.warranty_years),
    })),
    events,
  };
}

/** Status-only view (no notes, no assignee) for the homeowner / PM File. */
export async function workOrderStatusForProposal(
  sql: Sql,
  proposalId: string,
): Promise<WorkOrderPublicStatus | null> {
  const first = await firstWorkOrderForProposal(sql, proposalId);
  const rows = first ? [first] : [];
  if (!rows[0]) return null;
  const wo = hydrate(rows[0]);
  return { number: wo.number, status: wo.status, start_date: wo.start_date, end_date: wo.end_date };
}

/**
 * Move a WO along scheduled -> in_progress -> complete, or cancel it from any
 * non-complete state. Writes one activity row and syncs the proposal columns.
 * Never touches jobs (the Property Record).
 */
export async function setWorkOrderStatus(
  sql: Sql,
  companyId: string,
  workOrderId: string,
  to: string,
  actor: string,
): Promise<WorkOrder> {
  if (!isStatus(to)) throw new Error("Unknown work order status");
  const wo = await ownedWorkOrder(sql, companyId, workOrderId);
  if (wo.status === to) return wo;
  if (!canTransition(wo.status, to)) {
    throw new Error(
      `A ${workOrderStatusLabel(wo.status).toLowerCase()} work order cannot move to ${workOrderStatusLabel(to).toLowerCase()}.`,
    );
  }
  const updated = await sql<WorkOrder>`
    update work_orders set status = ${to}, updated_at = now()
    where id = ${wo.id} and company_id = ${companyId} and status = ${wo.status}
    returning *
  `;
  if (!updated[0]) throw new Error("Work order changed. Reload and try again.");
  await logEvent(sql, wo, actor, "status", wo.status, to, null);
  if (to === "in_progress") {
    await sql`
      update proposals set started_work_at = coalesce(started_work_at, now())
      where id = ${wo.proposal_id} and company_id = ${companyId}
    `;
  }
  if (to === "complete" && (await seriesFinished(sql, companyId, wo.proposal_id))) {
    await sql`
      update proposals set status = ${"completed"}
      where id = ${wo.proposal_id} and company_id = ${companyId}
    `;
  }
  return hydrate(updated[0]);
}

/**
 * Reopen a completed work order (warranty / go-back). Same work order, same
 * number, proposal, property, line items, JobNimbus link and history: only the
 * status moves back to an editable state (in_progress), reopened_at is stamped,
 * the reopen is logged, and the proposal returns from completed to accepted so
 * the two agree. Never creates a second work order. Scoped by company_id.
 */
export async function reopenWorkOrder(
  sql: Sql,
  companyId: string,
  workOrderId: string,
  actor: string,
): Promise<WorkOrder> {
  const wo = await ownedWorkOrder(sql, companyId, workOrderId);
  if (wo.status !== "complete") {
    throw new Error("Only a completed work order can be reopened.");
  }
  const updated = await sql<WorkOrder>`
    update work_orders
    set status = ${"in_progress"}, reopened_at = now(), updated_at = now()
    where id = ${wo.id} and company_id = ${companyId} and status = ${"complete"}
    returning *
  `;
  if (!updated[0]) throw new Error("Work order changed. Reload and try again.");
  await logEvent(sql, wo, actor, "reopened", "complete", "in_progress", "Reopened: Complete → In progress");
  await sql`
    update proposals set status = ${"accepted"}
    where id = ${wo.proposal_id} and company_id = ${companyId} and status = ${"completed"}
  `;
  return hydrate(updated[0]);
}

/**
 * Legacy "mark job complete" entry point (completeProposal). If the shop has
 * opened a WO it lands on complete, so the proposal and WO agree. No WO is
 * created here (WOs are only opened by the shop); returns null when none.
 */
export async function completeWorkOrderForProposal(
  sql: Sql,
  companyId: string,
  proposalId: string,
  actor: string,
): Promise<WorkOrder | null> {
  const all = await listVisitWorkOrders(sql, companyId, proposalId);
  if (!all[0]) return null;
  // One-off: the only WO. Series: the earliest visit still open; if none is open, the last visit.
  const wo =
    all.length === 1
      ? all[0]
      : (all.find((w) => w.status !== "complete" && w.status !== "cancelled") ?? all[all.length - 1]!);
  if (wo.status === "cancelled" && all.every((w) => w.status === "cancelled")) {
    throw new Error("This work order was cancelled.");
  }
  if (wo.status === "complete" || wo.status === "cancelled") {
    if (await seriesFinished(sql, companyId, proposalId)) {
      await sql`update proposals set status = ${"completed"} where id = ${proposalId} and company_id = ${companyId}`;
    }
    return wo;
  }
  return setWorkOrderStatus(sql, companyId, wo.id, "complete", actor);
}

/** "HH:MM" or "HH:MM:SS" -> "HH:MM". Empty -> null. */
export function normalizeStartTime(value: string | null | undefined): string | null {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (!m) throw new Error("Enter a start time like 9:00 AM.");
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new Error("Enter a start time like 9:00 AM.");
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

/** "09:30" -> "9:30 AM". */
export function formatStartTime(value: string | null | undefined): string {
  if (!value) return "";
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value));
  if (!m) return String(value);
  const h = Number(m[1]);
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${suffix}`;
}

/** Start date + time plus one hour. Rolls to the next day after 11 PM. */
export function oneHourAfter(date: string, time: string): { date: string; time: string } {
  const [h, m] = time.split(":").map(Number) as [number, number];
  const endMinutes = h * 60 + m + 60;
  const dayShift = Math.floor(endMinutes / (24 * 60));
  const mins = endMinutes % (24 * 60);
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dayShift);
  return {
    date: d.toISOString().slice(0, 10),
    time: String(Math.floor(mins / 60)).padStart(2, "0") + ":" + String(mins % 60).padStart(2, "0"),
  };
}

export type WorkOrderPatch = {
  assigneeEmail?: string | null;
  startDate?: string | null;
  /** Local wall-clock start time "HH:MM" (24-hour). Null clears it. */
  startTime?: string | null;
  /** Local wall-clock end time "HH:MM". Null clears it. */
  endTime?: string | null;
  endDate?: string | null;
  notes?: string | null;
  /** Worker-facing renders include prices + total when true. Never triggers a resend. */
  showPrices?: boolean;
};

/**
 * Assignment email (AC 4.3a). The worker needs no account: the email is plain
 * info with no link. Content is shop name, property address, WO number, dates,
 * and a line-item summary (name, qty/unit, description). Prices and the total
 * follow the WO's show_prices toggle (AC 4.3b, default ON); when OFF the
 * email carries no price or total. Homeowner name/email/phone never appear.
 */
export type WorkOrderAssignmentEmail = {
  to: string;
  shopName: string;
  shopReplyTo: string | null;
  workOrderId: string;
  subject: string;
  text: string;
  html: string;
};

/** Sends one assignment email. Server wires this to mail.ts; tests mock it. */
export type AssignmentNotifier = (email: WorkOrderAssignmentEmail) => Promise<void>;

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function longDate(day: string | null): string {
  if (!day) return "Not set";
  const d = new Date(`${day}T12:00:00Z`);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Pure renderer. Takes only the fields allowed in the email. */
export function renderWorkOrderAssignmentEmail(input: {
  to: string;
  shopName: string;
  shopReplyTo: string | null;
  workOrderId: string;
  number: number;
  address: string;
  startDate: string | null;
  startTime?: string | null;
  endTime?: string | null;
  endDate: string | null;
  showPrices?: boolean;
  items: { name: string; qty: number; unit: string; description: string | null; unit_price?: number }[];
}): WorkOrderAssignmentEmail {
  const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  const priced = input.showPrices !== false;
  const total = input.items.reduce((sum, i) => sum + Number(i.qty) * Number(i.unit_price ?? 0), 0);
  const label = workOrderNumberLabel(input.number);
  const subject = `${input.shopName} assigned you ${label} at ${input.address}`;
  const lines = input.items.map((i) => {
    const qty = `${Number(i.qty)} ${i.unit}`.trim();
    const desc = i.description?.trim();
    const price = priced ? ` - ${usd(Number(i.qty) * Number(i.unit_price ?? 0))}` : "";
    return { head: `${i.name} (${qty})${price}`, desc: desc || null };
  });
  const text = [
    `${input.shopName} assigned you work order ${label}.`,
    "",
    `Property: ${input.address}`,
    input.startTime
      ? `Start: ${longDate(input.startDate)} at ${formatStartTime(input.startTime)}`
      : `Start: ${longDate(input.startDate)}`,
    input.endTime
      ? `End: ${longDate(input.endDate)} at ${formatStartTime(input.endTime)}`
      : `End: ${longDate(input.endDate)}`,
    "",
    "Work:",
    ...(lines.length
      ? lines.flatMap((l) => [`- ${l.head}`, ...(l.desc ? [`  ${l.desc}`] : [])])
      : ["- See the shop for details"]),
    ...(priced ? ["", `Total: ${usd(total)}`] : []),
    "",
    `Questions? Reply to this email to reach ${input.shopName}.`,
  ].join("\n");
  const html = `<p>${escapeHtml(input.shopName)} assigned you work order <strong>${escapeHtml(label)}</strong>.</p>
<p>Property: ${escapeHtml(input.address)}<br>Start: ${escapeHtml(longDate(input.startDate))}${input.startTime ? ` at ${escapeHtml(formatStartTime(input.startTime))}` : ""}<br>End: ${escapeHtml(longDate(input.endDate))}${input.endTime ? ` at ${escapeHtml(formatStartTime(input.endTime))}` : ""}</p>
<p><strong>Work</strong></p>
<ul>${
    lines.length
      ? lines
          .map((l) => `<li>${escapeHtml(l.head)}${l.desc ? `<br><span>${escapeHtml(l.desc)}</span>` : ""}</li>`)
          .join("")
      : "<li>See the shop for details</li>"
  }</ul>${priced ? `\n<p><strong>Total: ${escapeHtml(usd(total))}</strong></p>` : ""}
<p>Questions? Reply to this email to reach ${escapeHtml(input.shopName)}.</p>`;
  return {
    to: input.to,
    shopName: input.shopName,
    shopReplyTo: input.shopReplyTo,
    workOrderId: input.workOrderId,
    subject,
    text,
    html,
  };
}

async function buildAssignmentEmail(sql: Sql, wo: WorkOrder, to: string): Promise<WorkOrderAssignmentEmail> {
  const shop = (
    await sql<{ name: string; email: string | null }>`
      select name, email from companies where id = ${wo.company_id} limit 1
    `
  )[0];
  // Address columns only; never the homeowner's name, email or phone.
  const prop = (
    await sql<{ address_line: string; city: string; state: string; zip: string }>`
      select address_line, city, state, zip from properties
      where id = ${wo.property_id} and company_id = ${wo.company_id} limit 1
    `
  )[0];
  const items = await sql<{ name: string; qty: number; unit: string; description: string | null; unit_price: number }>`
    select name, qty, unit, description, unit_price from work_order_items
    where work_order_id = ${wo.id} order by sort_order, name
  `;
  return renderWorkOrderAssignmentEmail({
    to,
    shopName: shop?.name ?? "Your contractor",
    shopReplyTo: shop?.email ?? null,
    workOrderId: wo.id,
    number: wo.number,
    address: prop ? `${prop.address_line}, ${prop.city}, ${prop.state} ${prop.zip}` : "",
    startDate: wo.start_date,
    startTime: wo.start_time ?? null,
    endTime: wo.end_time ?? null,
    endDate: wo.end_date,
    showPrices: wo.show_prices !== false,
    items,
  });
}

/**
 * Send the assignment email iff the assignee moved to a different address
 * (first set counts). Never throws: a mail failure is logged, not surfaced,
 * so the WO save stands. Each attempt is recorded in the activity log.
 */
async function notifyAssigneeIfChanged(
  sql: Sql,
  wo: WorkOrder,
  previousEmail: string | null,
  actor: string,
  notify: AssignmentNotifier | undefined,
): Promise<void> {
  const to = wo.assignee_email;
  if (!notify || !to || to === previousEmail) return;
  try {
    const email = await buildAssignmentEmail(sql, wo, to);
    await notify(email);
    await logEvent(sql, wo, actor, "notified", null, null, `Assignment email sent to ${to}`);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    try {
      await logEvent(sql, wo, actor, "notify_failed", null, null, `Assignment email to ${to} failed: ${reason.slice(0, 300)}`);
    } catch {
      // logging must not undo the save either
    }
  }
}

/** Edit assignee email, dates, notes. Emails a newly assigned worker (4.3a). Start date mirrors to proposals.scheduled_on. */
export async function updateWorkOrderFields(
  sql: Sql,
  companyId: string,
  workOrderId: string,
  patch: WorkOrderPatch,
  actor: string,
  opts: { notify?: AssignmentNotifier } = {},
): Promise<WorkOrder> {
  const wo = await ownedWorkOrder(sql, companyId, workOrderId);
  if (wo.status === "complete" || wo.status === "cancelled") {
    throw new Error("This work order is closed.");
  }
  const assignee =
    patch.assigneeEmail !== undefined ? normalizeAssigneeEmail(patch.assigneeEmail) : wo.assignee_email;
  const startDate = patch.startDate !== undefined ? isoDate(patch.startDate) : wo.start_date;
  const endDate = patch.endDate !== undefined ? isoDate(patch.endDate) : wo.end_date;
  const startTime =
    patch.startTime !== undefined ? normalizeStartTime(patch.startTime) : (wo.start_time ?? null);
  let endTime = patch.endTime !== undefined ? normalizeStartTime(patch.endTime) : (wo.end_time ?? null);
  let endDateOut = endDate;
  if (startDate && startTime && !endTime && patch.endTime === undefined) {
    const plus = oneHourAfter(startDate, startTime);
    endTime = plus.time;
    if (!endDateOut || endDateOut === startDate) endDateOut = plus.date;
  }
  const endDateFinal = endDateOut;
  if (startDate && endDate && endDateFinal! < startDate) throw new Error("End date is before the start date.");
  const notes = patch.notes !== undefined ? patch.notes?.trim() || null : wo.notes;
  if (notes && notes.length > 4000) throw new Error("Keep notes under 4,000 characters.");
  const showPrices = patch.showPrices !== undefined ? patch.showPrices === true : wo.show_prices !== false;

  const changes: string[] = [];
  if (assignee !== wo.assignee_email) {
    changes.push(
      isReopenedWorkOrder(wo)
        ? `reassigned: ${wo.assignee_email ?? "none"} → ${assignee ?? "none"}`
        : `assignee: ${assignee ?? "none"}`,
    );
  }
  if (startDate !== wo.start_date) changes.push(`start: ${startDate ?? "none"}`);
  if (endDateFinal !== wo.end_date) changes.push(`end: ${endDateFinal ?? "none"}`);
  if (startTime !== (wo.start_time ?? null)) changes.push(`start time: ${startTime ? formatStartTime(startTime) : "none"}`);
  if (endTime !== (wo.end_time ?? null)) changes.push(`end time: ${endTime ? formatStartTime(endTime) : "none"}`);
  if (notes !== wo.notes) changes.push("notes");
  if (showPrices !== (wo.show_prices !== false)) changes.push(showPrices ? "prices shown to worker" : "prices hidden from worker");
  if (changes.length === 0) return wo;

  const updated = await sql<WorkOrder>`
    update work_orders
    set assignee_email = ${assignee},
        start_date = ${startDate}::date, end_date = ${endDateFinal}::date,
        start_time = ${startTime}, end_time = ${endTime},
        notes = ${notes}, show_prices = ${showPrices}, updated_at = now()
    where id = ${wo.id} and company_id = ${companyId}
    returning *
  `;
  if (startDate !== wo.start_date && startDate) {
    await sql`
      update proposals set scheduled_on = ${startDate}::date
      where id = ${wo.proposal_id} and company_id = ${companyId}
    `;
  }
  await logEvent(sql, wo, actor, "updated", null, null, `Changed ${changes.join(", ")}`);
  const saved = hydrate(updated[0]!);
  await notifyAssigneeIfChanged(sql, saved, wo.assignee_email, actor, opts.notify);
  return saved;
}

/**
 * Correct the actual date/time of a work order, including after it is
 * completed on site. Only schedule fields change; no assignment email is sent.
 * Cancelled work orders stay locked.
 */
export async function updateWorkOrderActualTimes(
  sql: Sql,
  companyId: string,
  workOrderId: string,
  patch: Pick<WorkOrderPatch, "startDate" | "startTime" | "endDate" | "endTime">,
  actor: string,
): Promise<WorkOrder> {
  const wo = await ownedWorkOrder(sql, companyId, workOrderId);
  if (wo.status === "cancelled") throw new Error("This work order is cancelled.");
  if (wo.status !== "complete") {
    return updateWorkOrderFields(sql, companyId, workOrderId, patch, actor);
  }
  const startDate = patch.startDate !== undefined ? isoDate(patch.startDate) : wo.start_date;
  const startTime = patch.startTime !== undefined ? normalizeStartTime(patch.startTime) : (wo.start_time ?? null);
  const endDate = patch.endDate !== undefined ? isoDate(patch.endDate) : wo.end_date;
  const endTime = patch.endTime !== undefined ? normalizeStartTime(patch.endTime) : (wo.end_time ?? null);
  if (startDate && endDate && endDate < startDate) throw new Error("End date is before the start date.");
  const updated = await sql<WorkOrder>`
    update work_orders
    set start_date = ${startDate}::date, end_date = ${endDate}::date,
        start_time = ${startTime}, end_time = ${endTime}, updated_at = now()
    where id = ${wo.id} and company_id = ${companyId}
    returning *
  `;
  if (startDate !== wo.start_date && startDate) {
    await sql`
      update proposals set scheduled_on = ${startDate}::date
      where id = ${wo.proposal_id} and company_id = ${companyId}
    `;
  }
  await logEvent(
    sql,
    wo,
    actor,
    "updated",
    null,
    null,
    "Actual time updated: " + (startDate ?? "none") + (startTime ? " " + formatStartTime(startTime) : "") +
      " to " + (endDate ?? "none") + (endTime ? " " + formatStartTime(endTime) : ""),
  );
  return hydrate(updated[0]!);
}

/** Legacy schedule path (scheduleSoldEstimate) mirrors into the WO. */
export async function syncWorkOrderStartFromProposal(
  sql: Sql,
  companyId: string,
  proposalId: string,
  scheduledOn: string,
  actor: string,
): Promise<void> {
  const wo = await firstWorkOrderForProposal(sql, proposalId, companyId);
  if (!wo || wo.status === "complete" || wo.status === "cancelled") return;
  const day = isoDate(scheduledOn);
  if (!day || day === wo.start_date) return;
  const end = wo.end_date && wo.end_date < day ? null : wo.end_date;
  await sql`
    update work_orders set start_date = ${day}::date, end_date = ${end}::date, updated_at = now()
    where id = ${wo.id} and company_id = ${companyId}
  `;
  await logEvent(sql, wo, actor, "updated", null, null, `Changed start: ${day}`);
}

// ---------------------------------------------------------------------------
// Service rider / maintenance plan visits (migration 0069).
// A one-off proposal keeps exactly one work order (visit 1). A contract with
// several visits can have one work order per visit, each its own row with its
// own number, worker, dates, status, notes and JobNimbus link, all tied to the
// same proposal and property. Later visits are only created when the shop asks;
// nothing here creates them automatically.

/** True once migration 0069 (work_orders.visit_index, proposals.visit_count) is applied. */
export async function visitsReady(sql: Sql): Promise<boolean> {
  const rows = await sql<{ n: number }>`
    select count(*)::int as n from information_schema.columns
    where table_schema = current_schema()
      and ((table_name = 'work_orders' and column_name = 'visit_index')
        or (table_name = 'proposals' and column_name = 'visit_count'))
  `;
  return Number(rows[0]?.n ?? 0) === 2;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  twice: 2,
  three: 3,
  four: 4,
  quarterly: 4,
  five: 5,
  six: 6,
  semi: 2,
};

/**
 * Reads the contract's visits per year from its text, e.g.
 * "3 Cleans per Year", "3 x a year", "3 Gutter Cleans", "twice a year".
 * Returns null when the text doesn't say.
 */
export function visitCountFromText(texts: (string | null | undefined)[]): number | null {
  const text = texts.filter(Boolean).join("\n").toLowerCase();
  if (!text) return null;
  const num = "(\\d{1,2}|one|two|three|four|five|six|twice)";
  const patterns = [
    new RegExp(`${num}\\s*(?:x\\s*)?(?:cleans?|cleanings?|visits?|services?)?\\s*(?:per|a|each|/)\\s*(?:year|yr|annum)\\b`),
    new RegExp(`${num}\\s+(?:gutter\\s+)?(?:cleans|cleanings|visits)\\b`),
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const raw = m[1]!;
      const n = /^\d+$/.test(raw) ? Number(raw) : WORD_NUMBERS[raw];
      if (n && n >= 1 && n <= 52) return n;
    }
  }
  if (/\bquarterly\b/.test(text)) return 4;
  if (/\b(twice|two times)\s+(a|per)\s+year\b|\bsemi-?annual/.test(text)) return 2;
  return null;
}

export type VisitSeries = {
  /** False until migration 0069 is applied. */
  ready: boolean;
  /** The contract's number of visits, or null when unknown. */
  visitCount: number | null;
  /** Where visitCount came from. */
  source: "set" | "contract" | null;
  visits: { id: string; number: number; visit_index: number; status: WorkOrderStatus }[];
};

async function proposalVisitTexts(sql: Sql, companyId: string, proposalId: string) {
  const p = (
    await sql<{ id: string; title: string | null; cover_note: string | null }>`
      select id, title, cover_note from proposals where id = ${proposalId} and company_id = ${companyId} limit 1
    `
  )[0];
  if (!p) throw new Error("Proposal not found");
  const items = await sql<{ name: string | null; description: string | null }>`
    select name, description from proposal_items where proposal_id = ${proposalId} and included = true order by sort_order
  `;
  return [p.title, p.cover_note, ...items.flatMap((i) => [i.name, i.description])];
}

/** All work orders of a proposal, in visit order. */
export async function listVisitWorkOrders(sql: Sql, companyId: string, proposalId: string): Promise<WorkOrder[]> {
  const rows = (await visitsReady(sql))
    ? await sql<WorkOrder>`
        select * from work_orders where proposal_id = ${proposalId} and company_id = ${companyId}
        order by visit_index, created_at
      `
    : await sql<WorkOrder>`
        select * from work_orders where proposal_id = ${proposalId} and company_id = ${companyId}
        order by created_at
      `;
  return rows.map(hydrate);
}

export async function loadVisitSeries(sql: Sql, companyId: string, proposalId: string): Promise<VisitSeries> {
  const ready = await visitsReady(sql);
  const visits = (await listVisitWorkOrders(sql, companyId, proposalId)).map((w) => ({
    id: w.id,
    number: w.number,
    visit_index: w.visit_index ?? 1,
    status: w.status,
  }));
  if (!ready) return { ready, visitCount: null, source: null, visits };
  const stored = (
    await sql<{ visit_count: number | null }>`
      select visit_count from proposals where id = ${proposalId} and company_id = ${companyId} limit 1
    `
  )[0]?.visit_count;
  if (stored != null) return { ready, visitCount: Number(stored), source: "set", visits };
  const fromText = visitCountFromText(await proposalVisitTexts(sql, companyId, proposalId));
  return { ready, visitCount: fromText, source: fromText ? "contract" : null, visits };
}

/** "2 of 3" for a visit in a series; null for a one-off job or unknown total. */
export function visitLabel(visitIndex: number | null | undefined, visitCount: number | null | undefined): string | null {
  if (!visitCount || visitCount <= 1) return null;
  return `${visitIndex ?? 1} of ${visitCount}`;
}

/**
 * Shop sets the contract's number of visits. Scoped by company_id.
 */
export async function setProposalVisitCount(
  sql: Sql,
  companyId: string,
  proposalId: string,
  visitCount: number | null,
): Promise<void> {
  if (!(await visitsReady(sql))) throw new Error("Visit tracking is not available yet.");
  let n: number | null = null;
  if (visitCount != null) {
    n = Math.trunc(Number(visitCount));
    if (!Number.isFinite(n) || n < 1 || n > 52) throw new Error("Enter the number of visits (1 to 52).");
  }
  const rows = await sql<{ id: string }>`
    update proposals set visit_count = ${n}
    where id = ${proposalId} and company_id = ${companyId}
    returning id
  `;
  if (!rows[0]) throw new Error("Proposal not found");
}

/**
 * True when the proposal can be marked completed: a one-off job, or a series
 * whose every visit (1..visit count) has a completed work order. Before 0069
 * this is always true, as before.
 */
export async function seriesFinished(sql: Sql, companyId: string, proposalId: string): Promise<boolean> {
  if (!(await visitsReady(sql))) return true;
  const series = await loadVisitSeries(sql, companyId, proposalId);
  const total = series.visitCount ?? 1;
  const maxIndex = Math.max(1, ...series.visits.map((v) => v.visit_index));
  if (total <= 1 && maxIndex <= 1 && series.visits.length <= 1) return true;
  const need = Math.max(total, maxIndex);
  for (let i = 1; i <= need; i += 1) {
    const v = series.visits.find((x) => x.visit_index === i);
    if (!v || v.status !== "complete") return false;
  }
  return true;
}

/**
 * "Create next visit work order": a NEW work order for the next visit of a
 * service rider contract, with its own number, line-item snapshot and history.
 * Only for contracts with more than one visit, and never beyond the visit count.
 * A one-off proposal is refused, so it keeps exactly one work order.
 */
export async function createNextVisitWorkOrder(
  sql: Sql,
  companyId: string,
  proposalId: string,
  actor: string,
): Promise<WorkOrder> {
  if (!(await visitsReady(sql))) throw new Error("Visit tracking is not available yet.");
  const proposal = (
    await sql<{ id: string; property_id: string; status: string }>`
      select id, property_id, status from proposals where id = ${proposalId} and company_id = ${companyId} limit 1
    `
  )[0];
  if (!proposal) throw new Error("Proposal not found");
  if (proposal.status !== "accepted" && proposal.status !== "completed") {
    throw new Error("Open a work order after the estimate is accepted.");
  }
  const series = await loadVisitSeries(sql, companyId, proposalId);
  if (!series.visits.length) throw new Error("Create the first work order first.");
  const total = series.visitCount;
  if (!total || total <= 1) {
    throw new Error("This job has one visit. Set the contract's number of visits to add another visit.");
  }
  const next = Math.max(...series.visits.map((v) => v.visit_index)) + 1;
  if (next > total) throw new Error(`All ${total} visits already have a work order.`);

  const seq = await sql<{ n: number }>`
    update companies set work_order_seq = work_order_seq + 1
    where id = ${companyId}
    returning work_order_seq as n
  `;
  const number = Number(seq[0]?.n ?? 0);
  if (!number) throw new Error("Shop not found");
  const id = crypto.randomUUID();
  const inserted = await sql<WorkOrder>`
    insert into work_orders (id, company_id, property_id, proposal_id, number, status, visit_index)
    values (${id}, ${companyId}, ${proposal.property_id}, ${proposalId}, ${number}, ${"scheduled"}, ${next})
    on conflict do nothing
    returning *
  `;
  if (!inserted[0]) throw new Error("That visit's work order was just created. Reload.");
  await sql`
    insert into work_order_items (
      id, work_order_id, source_item_id, sort_order, name, description, qty, unit, unit_price,
      manufacturer, product_name, sku, color, location_note, warranty_years, warranty_terms
    )
    select
      md5(${id} || ':' || pi.id), ${id}, pi.id, pi.sort_order, pi.name, pi.description, pi.qty, pi.unit,
      pi.unit_price, pi.manufacturer, pi.product_name, pi.sku, pi.color, pi.location_note,
      pi.warranty_years, pi.warranty_terms
    from proposal_items pi
    where pi.proposal_id = ${proposalId} and pi.included = true
    order by pi.sort_order
  `;
  const wo = hydrate(inserted[0]);
  await logEvent(sql, wo, actor, "created", null, "scheduled", `Visit ${next} of ${total}`);
  // A new visit means the contract is not finished.
  await sql`
    update proposals set status = ${"accepted"}
    where id = ${proposalId} and company_id = ${companyId} and status = ${"completed"}
  `;
  return wo;
}
