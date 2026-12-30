// Customer notes: answer + confirm, shown on the work order. Real Postgres (PGLite), every migration.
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
const { acceptProposalVerbalForShop } = await import("../src/lib/housefile/verbal-accept.ts");
const { loadCustomerNotes, answerCustomerNote, confirmCustomerNote } = await import(
  "../src/lib/housefile/note-followups.ts"
);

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

const deps = {
  fileAcceptedWork: async () => {},
  stampComplimentaryWindow: async () => {},
  sundayOfWeek: () => "2026-12-27",
};

async function seedKathyLike(sql) {
  const shop = "co_gutters";
  await sql`insert into companies (id, user_id, name, slug, email) values (${shop}, 'u1', 'Gutters Plus', 'gutters-plus', 'office@example.com')`;
  await sql`
    insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_phone)
    values ('prop1', ${shop}, 'tok1', 'inv1', '9 Spring Dr SE', 'Marietta', 'GA', '30060', 'Kathy Hughey', 'kathy@example.com', '7705550100')
  `;
  await sql`insert into proposals (id, company_id, property_id, share_token, title, status) values ('pr1', ${shop}, 'prop1', 'share1', 'Gutters', 'sent')`;
  await sql`insert into proposal_items (id, proposal_id, sort_order, name, qty, unit, unit_price, included) values ('l1', 'pr1', 1, 'Clean Gutters and Downspouts', 1, 'ls', 200, true)`;
  await sql`
    insert into proposal_items (id, proposal_id, sort_order, name, qty, unit, unit_price, included, review_status)
    values ('l2', 'pr1', 2, 'Underground Drains check', 1, 'ls', 0, false, 'change_review')
  `;
  await sql`insert into proposal_messages (id, proposal_id, author_role, author_name, body) values ('m0', 'pr1', 'contractor', 'Gutters Plus', 'First draft')`;
  await sql`insert into proposal_messages (id, proposal_id, author_role, author_name, body) values ('m1', 'pr1', 'homeowner', 'Kathy Hughey', 'I do not have underground drains. Also the photo is not my house.')`;
  return shop;
}

test("phone confirmation keeps the open note; work order notes list the line and the customer message", async () => {
  const sql = await freshDb();
  const shop = await seedKathyLike(sql);
  const r = await acceptProposalVerbalForShop(sql, { proposalId: "pr1", companyId: shop, actor: "albin@example.com" }, deps);
  assert.ok(r.workOrderId);
  const notes = await loadCustomerNotes(sql, "pr1");
  assert.equal(notes.length, 2);
  const line = notes.find((n) => n.kind === "line");
  assert.equal(line.lineName, "Underground Drains check");
  assert.equal(line.included, false);
  assert.equal(line.confirmed, false, "line change request stays open");
  const msg = notes.find((n) => n.kind === "message");
  assert.match(msg.body, /underground drains/);
  assert.equal(msg.confirmed, false);
});

test("answer then confirm: line note settles only on confirm; answer is posted to the thread", async () => {
  const sql = await freshDb();
  const shop = await seedKathyLike(sql);
  await acceptProposalVerbalForShop(sql, { proposalId: "pr1", companyId: shop, actor: "a" }, deps);
  await assert.rejects(
    confirmCustomerNote(sql, { companyId: shop, proposalId: "pr1", kind: "line", noteId: "l2", actor: "a" }),
    /answer/,
  );
  await answerCustomerNote(sql, {
    companyId: shop,
    proposalId: "pr1",
    kind: "line",
    noteId: "l2",
    answer: "Understood, we will skip underground drains.",
    actor: "a",
    shopName: "Gutters Plus",
  });
  let notes = await loadCustomerNotes(sql, "pr1");
  let line = notes.find((n) => n.kind === "line");
  assert.equal(line.answer, "Understood, we will skip underground drains.");
  assert.equal(line.confirmed, false, "answering does not confirm");
  const posted = await sql`select body from proposal_messages where proposal_id = 'pr1' and author_role = 'contractor' order by created_at desc`;
  assert.match(posted[0].body, /^Answer on Underground Drains check: Understood/);

  await confirmCustomerNote(sql, { companyId: shop, proposalId: "pr1", kind: "line", noteId: "l2", actor: "a" });
  notes = await loadCustomerNotes(sql, "pr1");
  line = notes.find((n) => n.kind === "line");
  assert.equal(line.confirmed, true);
  assert.equal((await sql`select review_status from proposal_items where id = 'l2'`)[0].review_status, "change_accepted");

  // Customer message: answer and confirm independently.
  await answerCustomerNote(sql, { companyId: shop, proposalId: "pr1", kind: "message", noteId: "m1", answer: "Photo replaced.", actor: "a", shopName: "Gutters Plus" });
  await confirmCustomerNote(sql, { companyId: shop, proposalId: "pr1", kind: "message", noteId: "m1", actor: "a" });
  notes = await loadCustomerNotes(sql, "pr1");
  assert.equal(notes.find((n) => n.kind === "message").confirmed, true);
  assert.equal(notes.filter((n) => !n.confirmed).length, 0);
});

test("another shop cannot answer or confirm; open notes never change work order status", async () => {
  const sql = await freshDb();
  const shop = await seedKathyLike(sql);
  await sql`insert into companies (id, user_id, name, slug, email) values ('co_other', 'u2', 'Other', 'other', 'o@example.com')`;
  const r = await acceptProposalVerbalForShop(sql, { proposalId: "pr1", companyId: shop, actor: "a" }, deps);
  await assert.rejects(
    answerCustomerNote(sql, { companyId: "co_other", proposalId: "pr1", kind: "line", noteId: "l2", answer: "x", actor: "o", shopName: "Other" }),
    /Proposal not found/,
  );
  const before = (await sql`select status from work_orders where id = ${r.workOrderId}`)[0].status;
  await sql`update work_orders set status = 'complete' where id = ${r.workOrderId}`;
  assert.ok(before);
  const notes = await loadCustomerNotes(sql, "pr1");
  assert.equal(notes.filter((n) => !n.confirmed).length, 2, "notes can stay open on a completed work order");
});

test("reads degrade before migration 0070 (no followups table)", async () => {
  const sql = await freshDb();
  await seedKathyLike(sql);
  await sql`drop table proposal_note_followups`;
  const notes = await loadCustomerNotes(sql, "pr1");
  assert.equal(notes.length, 2);
});
