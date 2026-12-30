// Reopen a completed work order (warranty / go-back) + service rider visits,
// against a real Postgres (PGLite) with every migration. Mail is always mocked.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
await import("./ts-resolve.mjs");
const {
  completeWorkOrderForProposal,
  createNextVisitWorkOrder,
  ensureWorkOrder,
  isReopenedWorkOrder,
  listVisitWorkOrders,
  loadVisitSeries,
  loadWorkOrderForCompany,
  loadWorkOrderForProposal,
  reopenWorkOrder,
  reopenedJobStaysInOpenJobs,
  seriesFinished,
  setProposalVisitCount,
  setWorkOrderStatus,
  updateWorkOrderFields,
  visitCountFromText,
  visitLabel,
} = await import("../src/lib/housefile/work-orders.ts");
const { addShopWorker, listShopWorkers, setShopWorkerEmploymentType } = await import("../src/lib/housefile/workers.ts");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function toSql(run) {
  const sql = async (strings, ...values) => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run(text, values);
  };
  sql.query = (text, params = []) => run(text, params);
  return sql;
}

async function freshDb({ skip = [] } = {}) {
  const pg = new PGlite({ parsers: { 20: Number, 1082: (v) => v }, extensions: { pg_trgm, unaccent } });
  await pg.waitReady;
  const dir = join(root, "migrations");
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (skip.includes(name)) continue;
    await pg.exec(await readFile(join(dir, name), "utf8"));
  }
  const sql = toSql(async (text, params) => (await pg.query(text, params)).rows);
  const tx = (fn) => pg.transaction((t) => fn(toSql(async (text, params) => (await t.query(text, params)).rows)));
  return { pg, sql, tx };
}

let n = 0;
async function seedShop(sql, name) {
  const id = `co_${name}_${(n += 1)}`;
  await sql`insert into companies (id, user_id, name, slug, email) values (${id}, ${`user_${id}`}, ${`${name} Gutters`}, ${id}, ${`office@${id}.example`})`;
  return { id };
}

async function seedSold(sql, companyId, address, { status = "accepted", description = null, title = "Gutters" } = {}) {
  const propertyId = `prop_${(n += 1)}`;
  await sql`
    insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email)
    values (${propertyId}, ${companyId}, ${`tok_${propertyId}`}, ${`inv_${propertyId}`}, ${address}, ${"Marietta"}, ${"GA"}, ${"30067"}, ${"Pat"}, ${"pat@home.example"})
  `;
  const proposalId = `pr_${(n += 1)}`;
  await sql`
    insert into proposals (id, company_id, property_id, share_token, title, status, accepted_at, scheduled_on)
    values (${proposalId}, ${companyId}, ${propertyId}, ${`share_${proposalId}`}, ${title}, ${status}, ${new Date().toISOString()}, ${"2026-12-01"})
  `;
  await sql`
    insert into proposal_items (id, proposal_id, sort_order, name, description, qty, unit, unit_price, included)
    values (${`${proposalId}_a`}, ${proposalId}, 1, ${"Clean Gutters and Downspouts"}, ${description}, 1, ${"1"}, 5000, true)
  `;
  return { propertyId, proposalId };
}

const proposalStatus = async (sql, id) => (await sql`select status from proposals where id = ${id}`)[0].status;
const count = async (sql, text, params = []) => Number((await sql.query(text, params))[0].c);
function mockMailer() {
  const sent = [];
  return { sent, notify: async (e) => void sent.push(e) };
}

async function completedJob(sql, tx, shop, address = "1 Main St") {
  const sold = await seedSold(sql, shop.id, address);
  const wo = (await ensureWorkOrder(sql, sold.proposalId, "t")).workOrder;
  await updateWorkOrderFields(sql, shop.id, wo.id, { assigneeEmail: "first@crew.example" }, "t");
  await tx((t) => setWorkOrderStatus(t, shop.id, wo.id, "complete", "t"));
  return { ...sold, wo };
}

test("reopen: completed WO goes back to in_progress, editable, same WO, logged; proposal back to accepted", async () => {
  const { sql, tx } = await freshDb();
  const shop = await seedShop(sql, "reopen");
  const { proposalId, propertyId, wo } = await completedJob(sql, tx, shop);
  await sql`update work_orders set jobnimbus_work_order_id = 'jn1', jobnimbus_number = '22608' where id = ${wo.id}`;
  await sql`insert into jobs (id, company_id, property_id, proposal_id, title, summary, completed_at) values ('job1', ${shop.id}, ${propertyId}, ${proposalId}, 'Gutters', null, '2026-11-15')`;
  assert.equal(await proposalStatus(sql, proposalId), "completed");
  const before = await loadWorkOrderForCompany(sql, shop.id, wo.id);
  // Edits are refused while complete (today's behaviour).
  await assert.rejects(updateWorkOrderFields(sql, shop.id, wo.id, { notes: "x" }, "t"), /closed/);

  const re = await tx((t) => reopenWorkOrder(t, shop.id, wo.id, "albin@example.com"));
  assert.equal(re.id, wo.id);
  assert.equal(re.number, wo.number);
  assert.equal(re.status, "in_progress");
  assert.ok(re.reopened_at);
  assert.equal(isReopenedWorkOrder(re), true);
  assert.equal(await proposalStatus(sql, proposalId), "accepted");

  // Unlocked: worker, dates, notes, show prices can be saved again.
  await updateWorkOrderFields(sql, shop.id, wo.id, { startDate: "2027-01-05", endDate: "2027-01-06", notes: "Warranty: leak at corner", showPrices: false }, "t");
  const after = await loadWorkOrderForCompany(sql, shop.id, wo.id);
  assert.equal(after.workOrder.notes, "Warranty: leak at corner");
  assert.equal(after.workOrder.start_date, "2027-01-05");
  assert.equal(after.workOrder.show_prices, false);
  // Same proposal, property, items, JobNimbus link, history; no second WO.
  assert.equal(after.workOrder.proposal_id, proposalId);
  assert.equal(after.workOrder.property_id, propertyId);
  assert.deepEqual(after.items.map((i) => i.name), before.items.map((i) => i.name));
  const jn = (await sql`select jobnimbus_work_order_id, jobnimbus_number from work_orders where id = ${wo.id}`)[0];
  assert.deepEqual([jn.jobnimbus_work_order_id, jn.jobnimbus_number], ["jn1", "22608"]);
  for (const ev of before.events) assert.ok(after.events.some((e) => e.id === ev.id));
  const reopenEv = after.events.find((e) => e.kind === "reopened");
  assert.ok(reopenEv);
  assert.equal(reopenEv.actor, "albin@example.com");
  assert.equal(reopenEv.from_status, "complete");
  assert.equal(reopenEv.to_status, "in_progress");
  assert.equal(await count(sql, "select count(*) c from work_orders where proposal_id = $1", [proposalId]), 1);
  // Property Record untouched.
  assert.equal(await count(sql, "select count(*) c from jobs where proposal_id = $1", [proposalId]), 1);

  // Only a completed WO can be reopened.
  await assert.rejects(tx((t) => reopenWorkOrder(t, shop.id, wo.id, "t")), /completed/);
});

test("reopen: reassignment to a saved 1099/W2 worker or a new worker emails the new worker and is logged", async () => {
  const { sql, tx } = await freshDb();
  const shop = await seedShop(sql, "reassign");
  const { wo } = await completedJob(sql, tx, shop);
  await tx((t) => reopenWorkOrder(t, shop.id, wo.id, "t"));
  const w2 = await addShopWorker(sql, shop.id, { name: "Emp Loyee", email: "emp@crew.example", employmentType: "w2" });
  assert.equal(w2.employment_type, "w2");
  const mail = mockMailer();
  await updateWorkOrderFields(sql, shop.id, wo.id, { assigneeEmail: "EMP@crew.example" }, "albin", { notify: mail.notify });
  assert.equal(mail.sent.length, 1);
  assert.equal(mail.sent[0].to, "emp@crew.example");
  let b = await loadWorkOrderForCompany(sql, shop.id, wo.id);
  assert.ok(b.events.some((e) => e.kind === "updated" && e.detail === "Changed reassigned: first@crew.example → emp@crew.example"));
  assert.ok(b.events.some((e) => e.kind === "notified" && /emp@crew.example/.test(e.detail)));

  // Newly added worker (name + email) saved to the dropdown, marked 1099.
  const c = await addShopWorker(sql, shop.id, { name: "Sub Contractor", email: "sub@crew.example", employmentType: "1099 contractor" });
  assert.equal(c.employment_type, "1099");
  await updateWorkOrderFields(sql, shop.id, wo.id, { assigneeEmail: c.email }, "albin", { notify: mail.notify });
  assert.equal(mail.sent.length, 2);
  assert.equal(mail.sent[1].to, "sub@crew.example");
  const list = await listShopWorkers(sql, shop.id);
  assert.deepEqual(list.workers.map((w) => `${w.email}:${w.employment_type}`).sort(), ["emp@crew.example:w2", "sub@crew.example:1099"]);

  // Completing again marks the proposal completed again; not reopened any more.
  await tx((t) => setWorkOrderStatus(t, shop.id, wo.id, "complete", "t"));
  b = await loadWorkOrderForCompany(sql, shop.id, wo.id);
  assert.equal(b.workOrder.status, "complete");
  assert.equal(isReopenedWorkOrder(b.workOrder), false);
  assert.equal(await proposalStatus(sql, b.workOrder.proposal_id), "completed");
  assert.equal(await count(sql, "select count(*) c from work_orders where proposal_id = $1", [b.workOrder.proposal_id]), 1);
});

test("workers: 1099 / W2 marking is validated and scoped by company; re-adding keeps the type", async () => {
  const { sql } = await freshDb();
  const a = await seedShop(sql, "wa");
  const b = await seedShop(sql, "wb");
  const w = await addShopWorker(sql, a.id, { name: "Ann", email: "ann@example.com" });
  assert.equal(w.employment_type, null);
  assert.equal((await setShopWorkerEmploymentType(sql, a.id, w.id, "W2 employee")).employment_type, "w2");
  assert.equal((await setShopWorkerEmploymentType(sql, a.id, w.id, "1099")).employment_type, "1099");
  await assert.rejects(setShopWorkerEmploymentType(sql, a.id, w.id, "intern"), /1099/);
  await assert.rejects(setShopWorkerEmploymentType(sql, b.id, w.id, "w2"), /not found/);
  assert.equal((await addShopWorker(sql, a.id, { name: "Ann B", email: "ann@example.com" })).employment_type, "1099");
  assert.equal((await setShopWorkerEmploymentType(sql, a.id, w.id, null)).employment_type, null);
});

test("reopen: 30-day Open jobs window keeps a reopened job in Open jobs, and never auto-files it", async () => {
  const day = 86400000;
  const reopenedAt = new Date("2027-01-10T15:00:00Z");
  const at = (d) => new Date(reopenedAt.getTime() + d * day).toISOString();
  assert.equal(reopenedJobStaysInOpenJobs({ work_order_status: "in_progress", work_order_reopened_at: at(0) }), true);
  // Day 29 and day 45: still open while the WO is reopened (no auto-file at day 30).
  for (const d of [29, 30, 45]) {
    const row = { work_order_status: "in_progress", work_order_reopened_at: reopenedAt.toISOString(), checked_at: at(d) };
    assert.equal(reopenedJobStaysInOpenJobs(row), true);
  }
  // Completed again or cancelled: normal month filing resumes.
  assert.equal(reopenedJobStaysInOpenJobs({ work_order_status: "complete", work_order_reopened_at: at(0) }), false);
  assert.equal(reopenedJobStaysInOpenJobs({ work_order_status: "cancelled", work_order_reopened_at: at(0) }), false);
  // Never reopened: unchanged.
  assert.equal(reopenedJobStaysInOpenJobs({ work_order_status: "complete", work_order_reopened_at: null }), false);
  assert.equal(reopenedJobStaysInOpenJobs({}), false);

  // Jobs page query: a reopened WO on a job filed in an earlier month is reported as reopened; one row per job.
  const { sql, tx } = await freshDb();
  const shop = await seedShop(sql, "jobs");
  const { proposalId, propertyId, wo } = await completedJob(sql, tx, shop);
  await sql`insert into jobs (id, company_id, property_id, proposal_id, title, summary, completed_at) values ('job_old', ${shop.id}, ${propertyId}, ${proposalId}, 'Gutters', null, '2026-10-15')`;
  await tx((t) => reopenWorkOrder(t, shop.id, wo.id, "t"));
  const rows = await sql`
    select distinct on (w.proposal_id) w.proposal_id, w.status, w.reopened_at
    from work_orders w
    where w.company_id = ${shop.id}
    order by w.proposal_id,
      (w.reopened_at is not null and w.status not in ('complete', 'cancelled')) desc,
      w.created_at`;
  assert.equal(rows.length, 1);
  assert.equal(reopenedJobStaysInOpenJobs({ work_order_status: rows[0].status, work_order_reopened_at: rows[0].reopened_at }), true);
  const src = await readFile(join(root, "src/routes/app/properties.tsx"), "utf8");
  assert.match(src, /!reopenedJobStaysInOpenJobs\(row\)/);
  assert.match(src, /rows=\{openWithReopened\}/);
});

test("reopen: cancelled WOs cannot be reopened; another shop cannot reopen", async () => {
  const { sql, tx } = await freshDb();
  const a = await seedShop(sql, "xa");
  const b = await seedShop(sql, "xb");
  const s1 = await seedSold(sql, a.id, "2 Main St");
  const wo = (await ensureWorkOrder(sql, s1.proposalId, "t")).workOrder;
  await tx((t) => setWorkOrderStatus(t, a.id, wo.id, "cancelled", "t"));
  await assert.rejects(tx((t) => reopenWorkOrder(t, a.id, wo.id, "t")), /completed/);
  const done = await completedJob(sql, tx, a, "3 Main St");
  await assert.rejects(tx((t) => reopenWorkOrder(t, b.id, done.wo.id, "b")), /not found/);
  assert.equal((await loadWorkOrderForCompany(sql, a.id, done.wo.id)).workOrder.status, "complete");
});

test("visits: contract text gives the visit count; labels are '1 of 3'", async () => {
  assert.equal(visitCountFromText(['**Gutter Cleaning Service: 3 Cleans per Year** This Covers The "Club House"']), 3);
  assert.equal(visitCountFromText(["Gutter Cleaning Service:  3 x a year or every 4 months / Our professional"]), 3);
  assert.equal(visitCountFromText(["3 Gutter Cleans"]), 3);
  assert.equal(visitCountFromText(["Twice a year gutter cleaning"]), 2);
  assert.equal(visitCountFromText(["Quarterly service"]), 4);
  assert.equal(visitCountFromText(["Seamless gutter 6 in. K-style, white"]), null);
  assert.equal(visitLabel(1, 3), "1 of 3");
  assert.equal(visitLabel(3, 3), "3 of 3");
  assert.equal(visitLabel(2, 4), "2 of 4");
  assert.equal(visitLabel(1, 1), null);
  assert.equal(visitLabel(1, null), null);
});

test("visits: series of 3 separate WOs, own worker/dates/JobNimbus; completing a visit does not complete the proposal until all visits are done", async () => {
  const { sql, tx } = await freshDb();
  const shop = await seedShop(sql, "rider");
  const { proposalId, propertyId } = await seedSold(sql, shop.id, "500 Club Dr", {
    title: "Gutters — Gutter Cleaning Maintenance Plan",
    description: "Gutter Cleaning Service: 3 Cleans per Year",
  });
  const v1 = (await ensureWorkOrder(sql, proposalId, "t")).workOrder;
  assert.equal(v1.visit_index, 1);
  let series = await loadVisitSeries(sql, shop.id, proposalId);
  assert.equal(series.visitCount, 3);
  assert.equal(series.source, "contract");

  await tx((t) => setWorkOrderStatus(t, shop.id, v1.id, "complete", "t"));
  assert.equal(await proposalStatus(sql, proposalId), "accepted");
  // Legacy "mark job complete" also does not end the contract.
  await tx((t) => completeWorkOrderForProposal(t, shop.id, proposalId, "t"));
  assert.equal(await proposalStatus(sql, proposalId), "accepted");

  // Later visits are new WOs, created only when asked.
  assert.equal(await count(sql, "select count(*) c from work_orders where proposal_id = $1", [proposalId]), 1);
  const v2 = await tx((t) => createNextVisitWorkOrder(t, shop.id, proposalId, "t"));
  const v3 = await tx((t) => createNextVisitWorkOrder(t, shop.id, proposalId, "t"));
  assert.deepEqual([v2.visit_index, v3.visit_index], [2, 3]);
  assert.deepEqual([v2.number, v3.number], [v1.number + 1, v1.number + 2]);
  assert.equal(v2.status, "scheduled");
  await assert.rejects(tx((t) => createNextVisitWorkOrder(t, shop.id, proposalId, "t")), /All 3 visits/);

  // Each visit: own worker, dates, status, JobNimbus link; same proposal + property.
  const mail = mockMailer();
  await updateWorkOrderFields(sql, shop.id, v2.id, { assigneeEmail: "two@crew.example", startDate: "2027-04-10" }, "t", { notify: mail.notify });
  await updateWorkOrderFields(sql, shop.id, v3.id, { assigneeEmail: "three@crew.example", startDate: "2027-08-10" }, "t", { notify: mail.notify });
  await sql`update work_orders set jobnimbus_work_order_id = 'jn_v2' where id = ${v2.id}`;
  const all = await listVisitWorkOrders(sql, shop.id, proposalId);
  assert.deepEqual(all.map((w) => [w.visit_index, w.assignee_email, w.start_date, w.status]), [
    [1, `office@${shop.id}.example`, "2026-12-01", "complete"],
    [2, "two@crew.example", "2027-04-10", "scheduled"],
    [3, "three@crew.example", "2027-08-10", "scheduled"],
  ]);
  assert.ok(all.every((w) => w.proposal_id === proposalId && w.property_id === propertyId));
  const jn = await sql`select visit_index, jobnimbus_work_order_id from work_orders where proposal_id = ${proposalId} order by visit_index`;
  assert.deepEqual(jn.map((r) => r.jobnimbus_work_order_id), [null, "jn_v2", null]);
  assert.deepEqual((await loadWorkOrderForCompany(sql, shop.id, v2.id)).items.map((i) => i.name), ["Clean Gutters and Downspouts"]);
  assert.ok((await loadWorkOrderForCompany(sql, shop.id, v2.id)).events.some((e) => e.detail === "Visit 2 of 3"));

  // Loading by proposal gives visit 1; a chosen visit loads that one.
  assert.equal((await loadWorkOrderForProposal(sql, shop.id, proposalId)).workOrder.id, v1.id);
  assert.equal((await loadWorkOrderForProposal(sql, shop.id, proposalId, v3.id)).workOrder.id, v3.id);
  // Repeat "Create work order" never adds another.
  assert.equal((await ensureWorkOrder(sql, proposalId, "t")).workOrder.id, v1.id);
  assert.equal(await count(sql, "select count(*) c from work_orders where proposal_id = $1", [proposalId]), 3);

  await tx((t) => setWorkOrderStatus(t, shop.id, v2.id, "complete", "t"));
  assert.equal(await proposalStatus(sql, proposalId), "accepted");
  assert.equal(await seriesFinished(sql, shop.id, proposalId), false);
  await tx((t) => setWorkOrderStatus(t, shop.id, v3.id, "complete", "t"));
  assert.equal(await proposalStatus(sql, proposalId), "completed");

  // Reopening one completed visit is a go-back on that same visit, not a new visit.
  const re = await tx((t) => reopenWorkOrder(t, shop.id, v2.id, "t"));
  assert.equal(re.id, v2.id);
  assert.equal(re.visit_index, 2);
  assert.equal(await proposalStatus(sql, proposalId), "accepted");
  assert.equal(await count(sql, "select count(*) c from work_orders where proposal_id = $1", [proposalId]), 3);
  await tx((t) => setWorkOrderStatus(t, shop.id, v2.id, "complete", "t"));
  assert.equal(await proposalStatus(sql, proposalId), "completed");

  // DB guard: the same visit can't be inserted twice; visit 1 stays unique per proposal.
  await assert.rejects(
    sql`insert into work_orders (id, company_id, property_id, proposal_id, number, visit_index) values ('dup', ${shop.id}, ${propertyId}, ${proposalId}, 99, 2)`,
  );
  series = await loadVisitSeries(sql, shop.id, proposalId);
  assert.equal(series.visits.length, 3);
});

test("visits: a one-off proposal still has exactly one work order", async () => {
  const { sql, tx } = await freshDb();
  const shop = await seedShop(sql, "oneoff");
  const { proposalId, propertyId } = await seedSold(sql, shop.id, "4 Main St", { description: "6 in. K-style, white" });
  const wo = (await ensureWorkOrder(sql, proposalId, "t")).workOrder;
  const series = await loadVisitSeries(sql, shop.id, proposalId);
  assert.equal(series.visitCount, null);
  await assert.rejects(tx((t) => createNextVisitWorkOrder(t, shop.id, proposalId, "t")), /one visit/);
  await assert.rejects(
    sql`insert into work_orders (id, company_id, property_id, proposal_id, number, visit_index) values ('dup1', ${shop.id}, ${propertyId}, ${proposalId}, 50, 1)`,
  );
  await tx((t) => setWorkOrderStatus(t, shop.id, wo.id, "complete", "t"));
  assert.equal(await proposalStatus(sql, proposalId), "completed");
  // Shop sets the count explicitly: now a series is allowed, scoped by company.
  const other = await seedShop(sql, "other");
  await assert.rejects(setProposalVisitCount(sql, other.id, proposalId, 2), /not found/);
  await setProposalVisitCount(sql, shop.id, proposalId, 2);
  assert.equal((await loadVisitSeries(sql, shop.id, proposalId)).source, "set");
  const v2 = await tx((t) => createNextVisitWorkOrder(t, shop.id, proposalId, "t"));
  assert.equal(v2.visit_index, 2);
  await assert.rejects(tx((t) => createNextVisitWorkOrder(t, other.id, proposalId, "o")), /not found/);
});

test("visits: migration 0069 keeps existing rows, is idempotent, and swaps the unique constraint safely", async () => {
  const { pg, sql } = await freshDb({ skip: ["0069_work_order_visits.sql"] });
  const shop = await seedShop(sql, "mig");
  const a = await seedSold(sql, shop.id, "5 Main St");
  const wo = (await ensureWorkOrder(sql, a.proposalId, "t")).workOrder;
  // Before 0069 the code still works and reports not ready.
  assert.equal((await loadVisitSeries(sql, shop.id, a.proposalId)).ready, false);
  const m = await readFile(join(root, "migrations/0069_work_order_visits.sql"), "utf8");
  await pg.exec(m);
  await pg.exec(m);
  const row = (await sql`select id, visit_index from work_orders where id = ${wo.id}`)[0];
  assert.equal(row.visit_index, 1);
  const cons = await sql`select conname from pg_constraint where conrelid = 'work_orders'::regclass and conname = 'work_orders_proposal_uniq'`;
  assert.equal(cons.length, 0);
  const idx = await sql`select indexname from pg_indexes where indexname = 'work_orders_proposal_visit_uniq'`;
  assert.equal(idx.length, 1);
  await assert.rejects(
    sql`insert into work_orders (id, company_id, property_id, proposal_id, number) select 'dup', company_id, property_id, proposal_id, 77 from work_orders where id = ${wo.id}`,
  );
  // ensureWorkOrder stays idempotent after the swap.
  assert.equal((await ensureWorkOrder(sql, a.proposalId, "t")).workOrder.id, wo.id);
});

test("reopen migration 0068 is idempotent and additive", async () => {
  const { pg, sql } = await freshDb();
  const m = await readFile(join(root, "migrations/0068_work_order_reopen.sql"), "utf8");
  await pg.exec(m);
  await pg.exec(m);
  const cols = await sql`select column_name from information_schema.columns where (table_name = 'work_orders' and column_name = 'reopened_at') or (table_name = 'shop_workers' and column_name = 'employment_type')`;
  assert.equal(cols.length, 2);
});
