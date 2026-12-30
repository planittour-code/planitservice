// Work order start/end time: one-hour default, editable actual time after completion.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
import {
  ensureWorkOrder,
  oneHourAfter,
  renderWorkOrderAssignmentEmail,
  setWorkOrderStatus,
  updateWorkOrderActualTimes,
  updateWorkOrderFields,
} from "../src/lib/housefile/work-orders.ts";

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

async function freshDb() {
  const pg = new PGlite({ parsers: { 20: Number, 1082: (v) => v }, extensions: { pg_trgm, unaccent } });
  await pg.waitReady;
  const dir = join(root, "migrations");
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(await readFile(join(dir, name), "utf8"));
  }
  const sql = toSql(async (text, params) => (await pg.query(text, params)).rows);
  return { pg, sql };
}

let n = 0;
async function seedShop(sql, name) {
  const id = `co_${name}_${(n += 1)}`;
  await sql`insert into companies (id, user_id, name, slug, email) values (${id}, ${`user_${id}`}, ${`${name} Gutters`}, ${id}, ${`office@${id}.example`})`;
  return { id };
}

async function seedSold(sql, companyId, address) {
  const propertyId = `prop_${(n += 1)}`;
  await sql`
    insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_phone)
    values (${propertyId}, ${companyId}, ${`tok_${propertyId}`}, ${`inv_${propertyId}`}, ${address}, ${"Austin"}, ${"TX"}, ${"78701"}, ${"Pat"}, ${"pat@home.example"}, ${"512-555-0100"})
  `;
  const proposalId = `pr_${(n += 1)}`;
  await sql`
    insert into proposals (id, company_id, property_id, share_token, title, status, accepted_at, scheduled_on)
    values (${proposalId}, ${companyId}, ${propertyId}, ${`share_${proposalId}`}, ${"Gutters"}, ${"accepted"}, ${new Date().toISOString()}, ${"2026-12-31"})
  `;
  return { proposalId };
}

test("one hour later rolls to the next day after 11 PM", () => {
  assert.deepEqual(oneHourAfter("2026-12-31", "09:00"), { date: "2026-12-31", time: "10:00" });
  assert.deepEqual(oneHourAfter("2026-12-31", "23:30"), { date: "2027-01-01", time: "00:30" });
});

test("start time fills end one hour later, and a chosen end stays", async () => {
  const { sql } = await freshDb();
  const shop = await seedShop(sql, "time");
  const { proposalId } = await seedSold(sql, shop.id, "9 Spring Dr");
  const made = await ensureWorkOrder(sql, proposalId, "test");
  const saved = await updateWorkOrderFields(sql, shop.id, made.workOrder.id, {
    startDate: "2026-12-31",
    startTime: "09:15",
  }, "test");
  assert.equal(saved.start_time, "09:15");
  assert.equal(saved.end_time, "10:15");
  assert.equal(saved.end_date, "2026-12-31");

  const lateSold = await seedSold(sql, shop.id, "10 Spring Dr");
  const lateWo = await ensureWorkOrder(sql, lateSold.proposalId, "test");
  const late = await updateWorkOrderFields(sql, shop.id, lateWo.workOrder.id, {
    startDate: "2026-12-31",
    startTime: "23:30",
  }, "test");
  assert.equal(late.end_time, "00:30");
  assert.equal(late.end_date, "2027-01-01");

  const custom = await updateWorkOrderFields(sql, shop.id, made.workOrder.id, {
    startDate: "2026-12-31",
    startTime: "09:00",
    endDate: "2026-12-31",
    endTime: "11:30",
  }, "test");
  assert.equal(custom.end_time, "11:30");
  assert.equal(custom.start_time, "09:00");
});

test("actual time can be corrected while completing and after the work order is complete", async () => {
  const { sql } = await freshDb();
  const shop = await seedShop(sql, "actual");
  const { proposalId } = await seedSold(sql, shop.id, "9 Spring Dr");
  const made = await ensureWorkOrder(sql, proposalId, "test");
  await updateWorkOrderFields(sql, shop.id, made.workOrder.id, {
    startDate: "2026-12-31",
    startTime: "09:00",
  }, "test");
  await updateWorkOrderActualTimes(sql, shop.id, made.workOrder.id, {
    startDate: "2026-12-31",
    startTime: "09:10",
    endDate: "2026-12-31",
    endTime: "10:40",
  }, "test");
  await setWorkOrderStatus(sql, shop.id, made.workOrder.id, "in_progress", "test");
  const done = await setWorkOrderStatus(sql, shop.id, made.workOrder.id, "complete", "test");
  assert.equal(done.status, "complete");
  assert.equal(done.start_time, "09:10");
  assert.equal(done.end_time, "10:40");

  await assert.rejects(
    () => updateWorkOrderFields(sql, shop.id, made.workOrder.id, { startTime: "08:00" }, "test"),
    /closed/,
  );
  const corrected = await updateWorkOrderActualTimes(sql, shop.id, made.workOrder.id, {
    startTime: "09:05",
    endTime: "11:00",
  }, "test");
  assert.equal(corrected.status, "complete");
  assert.equal(corrected.start_time, "09:05");
  assert.equal(corrected.end_time, "11:00");
  assert.equal(corrected.assignee_email, `office@${shop.id}.example`);
});

test("cancelled work orders stay locked, and completing does not require an actual time", async () => {
  const { sql } = await freshDb();
  const shop = await seedShop(sql, "cancel");
  const a = await seedSold(sql, shop.id, "1 Main");
  const wo = (await ensureWorkOrder(sql, a.proposalId, "test")).workOrder;
  await setWorkOrderStatus(sql, shop.id, wo.id, "cancelled", "test");
  await assert.rejects(
    () => updateWorkOrderActualTimes(sql, shop.id, wo.id, { startTime: "09:00" }, "test"),
    /cancelled/,
  );

  const b = await seedSold(sql, shop.id, "2 Main");
  const open = (await ensureWorkOrder(sql, b.proposalId, "test")).workOrder;
  await setWorkOrderStatus(sql, shop.id, open.id, "in_progress", "test");
  const done = await setWorkOrderStatus(sql, shop.id, open.id, "complete", "test");
  assert.equal(done.status, "complete");
});

test("assignment email includes start and end time when set", () => {
  const mail = renderWorkOrderAssignmentEmail({
    to: "worker@example.com",
    shopName: "Gutters Plus",
    shopReplyTo: null,
    workOrderId: "wo",
    number: 5,
    address: "9 Spring Dr SE",
    startDate: "2026-12-31",
    startTime: "09:00",
    endDate: "2026-12-31",
    endTime: "10:00",
    items: [],
  });
  assert.match(mail.text, /Start: .* at 9:00 AM/);
  assert.match(mail.text, /End: .* at 10:00 AM/);
  assert.match(mail.html, /9:00 AM/);
  assert.match(mail.html, /10:00 AM/);
});
