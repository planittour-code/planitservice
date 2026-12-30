// Accept by phone (verbal confirmation): ownership, status rules, work order
// auto-create, audit trail, idempotency. Real Postgres (PGLite), every migration.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await import("./ts-resolve.mjs");
const { acceptProposalVerbalForShop, verbalAuditText } = await import("../src/lib/housefile/verbal-accept.ts");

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
  return toSql(async (text, params) => (await pg.query(text, params)).rows);
}

let n = 0;
async function seedShop(sql, name) {
  const id = `co_${name}_${(n += 1)}`;
  await sql`insert into companies (id, user_id, name, slug, email) values (${id}, ${`user_${id}`}, ${name}, ${id}, ${`office@${id}.example`})`;
  return id;
}

async function seedProposal(sql, companyId, status) {
  const propertyId = `prop_${(n += 1)}`;
  await sql`
    insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_phone)
    values (${propertyId}, ${companyId}, ${`tok_${propertyId}`}, ${`inv_${propertyId}`}, ${"1 Phone St"}, ${"Austin"}, ${"TX"}, ${"78701"}, ${"Pat Client"}, ${"pat@example.com"}, ${"5125550100"})
  `;
  const proposalId = `pr_${(n += 1)}`;
  await sql`
    insert into proposals (id, company_id, property_id, share_token, title, status)
    values (${proposalId}, ${companyId}, ${propertyId}, ${`share_${proposalId}`}, ${"Gutters"}, ${status})
  `;
  await sql`
    insert into proposal_items (id, proposal_id, sort_order, name, qty, unit, unit_price, included)
    values (${`${proposalId}_a`}, ${proposalId}, 1, ${"Gutter cleaning"}, 1, ${"ls"}, 300, true)
  `;
  return { propertyId, proposalId };
}

function deps() {
  const calls = { filed: [], filedRows: [], stamped: [] };
  return {
    calls,
    deps: {
      fileAcceptedWork: async (_sql, p) => {
        calls.filed.push(p.id);
        calls.filedRows.push(p);
      },
      stampComplimentaryWindow: async (_sql, propertyId) => {
        calls.stamped.push(propertyId);
      },
      sundayOfWeek: () => "2026-12-27",
    },
  };
}

const count = async (sql, text, params) => Number((await sql.query(text, params))[0].c);
const statusOf = async (sql, id) => (await sql`select status, accepted_at from proposals where id = ${id}`)[0];

test("verbal accept: sent estimate -> accepted, files work, creates WO, records audit", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql, "alpha");
  const { proposalId, propertyId } = await seedProposal(sql, shop, "sent");
  const d = deps();
  const r = await acceptProposalVerbalForShop(
    sql,
    { proposalId, companyId: shop, actor: "albin@example.com", note: "Pat Client on the phone" },
    d.deps,
  );
  assert.equal(r.already, false);
  assert.equal(r.sendAcceptedEmail, true);
  const p = await statusOf(sql, proposalId);
  assert.equal(p.status, "accepted");
  assert.ok(p.accepted_at);
  assert.deepEqual(d.calls.filed, [proposalId]);
  // fileAcceptedWork (writeAcceptedWorkToFiles) must get the FULL proposal row,
  // not a partial { id, property_id, status } — it writes company_id, title, accepted_at.
  const filed = d.calls.filedRows[0];
  assert.equal(filed.company_id, shop);
  assert.equal(filed.property_id, propertyId);
  assert.equal(filed.title, "Gutters");
  assert.equal(filed.status, "accepted");
  assert.ok(filed.accepted_at, "accepted_at is loaded");
  assert.ok(filed.share_token);
  assert.deepEqual(d.calls.stamped, [propertyId]);
  assert.equal(await count(sql, "select count(*) c from work_orders where proposal_id = $1", [proposalId]), 1);
  assert.ok(r.workOrderId);
  const audit = "Verbal confirmation recorded by albin@example.com (phone): Pat Client on the phone";
  assert.equal(r.audit, audit);
  const ev = await sql`select detail from proposal_events where proposal_id = ${proposalId} and kind = ${"accepted"}`;
  assert.deepEqual(ev.map((e) => e.detail), [audit]);
  const msg = await sql`select author_role, body from proposal_messages where proposal_id = ${proposalId}`;
  assert.deepEqual(msg.map((m) => m.body), [audit]);
  assert.equal(msg[0].author_role, "contractor");
  const woEv = await sql`select detail from work_order_events where work_order_id = ${r.workOrderId} and detail is not null`;
  assert.ok(woEv.some((e) => e.detail === audit));
  const items = await sql`select review_status from proposal_items where proposal_id = ${proposalId}`;
  assert.equal(items[0].review_status, "accepted");
});

test("verbal accept works for draft and revised; blank note falls back to homeowner name", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql, "alpha");
  for (const status of ["draft", "revised"]) {
    const { proposalId } = await seedProposal(sql, shop, status);
    const r = await acceptProposalVerbalForShop(sql, { proposalId, companyId: shop, actor: "albin@example.com" }, deps().deps);
    assert.equal((await statusOf(sql, proposalId)).status, "accepted");
    assert.equal(r.audit, "Verbal confirmation recorded by albin@example.com (phone): Pat Client — verbal confirmation by phone");
  }
  assert.equal(verbalAuditText("a", "  x   y "), "Verbal confirmation recorded by a (phone): x y");
});

test("verbal accept is idempotent: second call keeps one WO and one audit entry, no second email", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql, "alpha");
  const { proposalId } = await seedProposal(sql, shop, "sent");
  await acceptProposalVerbalForShop(sql, { proposalId, companyId: shop, actor: "a" }, deps().deps);
  const again = await acceptProposalVerbalForShop(sql, { proposalId, companyId: shop, actor: "a" }, deps().deps);
  assert.equal(again.already, true);
  assert.equal(again.sendAcceptedEmail, false);
  assert.equal(await count(sql, "select count(*) c from work_orders where proposal_id = $1", [proposalId]), 1);
  assert.equal(await count(sql, "select count(*) c from proposal_messages where proposal_id = $1", [proposalId]), 1);
});

test("verbal accept rejects another shop's estimate, pending, and completed", async () => {
  const sql = await freshDb();
  const a = await seedShop(sql, "alpha");
  const b = await seedShop(sql, "bravo");
  const mine = await seedProposal(sql, a, "sent");
  await assert.rejects(
    acceptProposalVerbalForShop(sql, { proposalId: mine.proposalId, companyId: b, actor: "b" }, deps().deps),
    /Proposal not found/,
  );
  assert.equal((await statusOf(sql, mine.proposalId)).status, "sent");

  const pending = await seedProposal(sql, a, "pending");
  await assert.rejects(
    acceptProposalVerbalForShop(sql, { proposalId: pending.proposalId, companyId: a, actor: "a" }, deps().deps),
    /waiting on the owner/,
  );
  const done = await seedProposal(sql, a, "completed");
  await assert.rejects(
    acceptProposalVerbalForShop(sql, { proposalId: done.proposalId, companyId: a, actor: "a" }, deps().deps),
    /already marked complete/,
  );
  assert.equal(await count(sql, "select count(*) c from work_orders", []), 0);
});

test("verbal accept is not blocked by an open change-request note; the note stays open and is kept", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql, "gutters");
  const { proposalId } = await seedProposal(sql, shop, "sent");
  // Like Kathy's estimate: the customer left a change request on a line that is not included.
  const lineId = `${proposalId}_drains`;
  await sql`
    insert into proposal_items (id, proposal_id, sort_order, name, qty, unit, unit_price, included, homeowner_note, review_status)
    values (${lineId}, ${proposalId}, 2, ${"Underground Drains check"}, 1, ${"ls"}, 0, ${false}, ${"I do not have underground drains."}, ${"change_review"})
  `;
  await sql`
    insert into proposal_messages (id, proposal_id, author_role, author_name, body)
    values (${crypto.randomUUID()}, ${proposalId}, ${"homeowner"}, ${"Pat Client"}, ${"I do not have underground drains."})
  `;

  const result = await acceptProposalVerbalForShop(
    sql,
    { proposalId, companyId: shop, actor: "albin@example.com", note: "Pat — verbal confirmation by phone" },
    deps().deps,
  );
  assert.equal(result.already, false);
  assert.equal(result.status, "accepted");
  assert.ok(result.workOrderId, "work order created");
  assert.equal((await statusOf(sql, proposalId)).status, "accepted");

  const line = (await sql`select homeowner_note, review_status, included from proposal_items where id = ${lineId}`)[0];
  assert.equal(line.review_status, "change_review", "open note stays open after the phone confirmation");
  assert.equal(line.homeowner_note, "I do not have underground drains.", "note text kept");
  assert.equal(Boolean(line.included), false, "line stays not included");
  assert.equal(
    await count(sql, "select count(*) c from proposal_items where proposal_id = $1 and review_status = 'change_review'", [proposalId]),
    1,
  );
  // An open change request on an included line also stays open.
  await sql`update proposal_items set review_status = 'change_review' where id = ${`${proposalId}_a`}`;
  const second = await seedProposal(sql, shop, "sent");
  await sql`update proposal_items set review_status = 'change_review' where proposal_id = ${second.proposalId}`;
  await acceptProposalVerbalForShop(sql, { proposalId: second.proposalId, companyId: shop, actor: "a" }, deps().deps);
  assert.equal(
    (await sql`select review_status from proposal_items where id = ${`${second.proposalId}_a`}`)[0].review_status,
    "change_review",
  );
  // Customer's own note in the thread is kept, plus the verbal audit entry.
  assert.equal(
    await count(sql, "select count(*) c from proposal_messages where proposal_id = $1 and author_role = 'homeowner'", [proposalId]),
    1,
  );

  // Repeat call stays idempotent.
  const again = await acceptProposalVerbalForShop(sql, { proposalId, companyId: shop, actor: "albin@example.com" }, deps().deps);
  assert.equal(again.already, true);
  assert.equal(await count(sql, "select count(*) c from work_orders where proposal_id = $1", [proposalId]), 1);
});

test("customer's own online accept is still blocked by an open change-request note", async () => {
  const src = await readFile(join(root, "src/lib/housefile/server.ts"), "utf8");
  const start = src.indexOf("export const acceptProposalPublic");
  const fn = src.slice(start, src.indexOf("\nexport const ", start + 10));
  assert.ok(start > 0);
  assert.ok(fn.includes('review_status = ') && fn.includes('change_review'), "public accept checks for open change-request notes");
  assert.match(fn, /Resolve the open notes before this estimate can be accepted\./);
  const verbal = await readFile(join(root, "src/lib/housefile/verbal-accept.ts"), "utf8");
  assert.doesNotMatch(verbal, /Resolve the open notes/);
});

test("server wires acceptProposalVerbal with shop ownership and paid-shop check", async () => {
  const src = await readFile(join(root, "src/lib/housefile/server.ts"), "utf8");
  const start = src.indexOf("export const acceptProposalVerbal");
  const fn = src.slice(start, src.indexOf("\nexport const ", start + 10));
  assert.ok(start > 0);
  assert.match(fn, /authMiddleware/);
  assert.match(fn, /requirePaidShop/);
  assert.match(fn, /companyId: company\.id/);
  assert.match(fn, /writeAcceptedWorkToFiles/);
  assert.match(fn, /deliverAcceptedEstimateEmail/);
});

test("verbal accept: fileAcceptedWork gets company_id and the full row; ensureWorkOrder creates the WO", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql, "alpha");
  const { proposalId, propertyId } = await seedProposal(sql, shop, "sent");
  const d = deps();
  // Stand-in for writeAcceptedWorkToFiles: reads the fields it needs and, like
  // the real one, throws if company_id is missing (NOT NULL on jobs.company_id).
  let filedCompany = null;
  let completedAt = null;
  d.deps.fileAcceptedWork = async (db, proposal) => {
    d.calls.filedRows.push(proposal);
    if (!proposal.company_id) throw new Error("null value in column \"company_id\" violates not-null constraint");
    filedCompany = proposal.company_id;
    const a = proposal.accepted_at;
    completedAt = (a instanceof Date ? a.toISOString() : a ? String(a) : new Date().toISOString()).slice(0, 10);
    await db`
      insert into jobs (id, company_id, property_id, proposal_id, title, summary, completed_at)
      values (${`job_${proposal.id}`}, ${proposal.company_id}, ${proposal.property_id}, ${proposal.id}, ${proposal.title}, ${""}, ${completedAt}::date)
    `;
  };
  const r = await acceptProposalVerbalForShop(sql, { proposalId, companyId: shop, actor: "albin@example.com" }, d.deps);
  assert.equal(filedCompany, shop);
  assert.equal(d.calls.filedRows[0].property_id, propertyId);
  assert.match(completedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(await count(sql, "select count(*) c from jobs where proposal_id = $1", [proposalId]), 1);
  assert.ok(r.workOrderId, "work order id returned");
  const wo = await sql`select id, company_id from work_orders where proposal_id = ${proposalId}`;
  assert.equal(wo.length, 1);
  assert.equal(wo[0].id, r.workOrderId);
  assert.equal(wo[0].company_id, shop);
  assert.ok(r.audit);
});

test("writeAcceptedWorkToFiles handles accepted_at returned as a Date (timestamptz)", async () => {
  const src = await readFile(join(root, "src/lib/housefile/server.ts"), "utf8");
  const start = src.indexOf("async function writeAcceptedWorkToFiles");
  const fn = src.slice(start, src.indexOf("\n}\n", start));
  assert.ok(start > 0);
  assert.match(fn, /instanceof Date/);
  assert.doesNotMatch(fn, /\(proposal\.accepted_at \|\|[^)]*\)\.slice/);
});
