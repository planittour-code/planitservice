// Co-Owner invites from Settings → Team: invite as "owner", claim on sign-in,
// upgrade Sales → Owner, resend unclaimed owner invites, safe removal.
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
  addTeamMemberRecord,
  normalizeTeamRole,
  removeTeamMemberRecord,
  teamMemberForResend,
} = await import("../src/lib/housefile/team.ts");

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
  return toSql(async (text, params) => (await pg.query(text, params)).rows);
}

async function addUser(sql, id, email) {
  await sql`insert into "user" (id, name, email, "emailVerified") values (${id}, ${id}, ${email}, ${true})`;
}

/** Shop with no paid sales seats, owned by user_albin. */
async function seedShop(sql) {
  await addUser(sql, "user_albin", "albin@example.com");
  await sql`
    insert into companies (id, user_id, name, slug, email, extra_seats)
    values (${"co_shop"}, ${"user_albin"}, ${"Gutters Plus"}, ${"gutters-plus"}, ${"albin@example.com"}, ${0})
  `;
  await sql`
    insert into company_members (id, company_id, user_id, email, role)
    values (${"m_albin"}, ${"co_shop"}, ${"user_albin"}, ${"albin@example.com"}, ${"owner"})
  `;
  const rows = await sql`select id, user_id, email, extra_seats from companies where id = ${"co_shop"}`;
  return rows[0];
}

async function member(sql, email) {
  const rows = await sql`
    select id, email, user_id, role from company_members
    where company_id = ${"co_shop"} and lower(email) = ${email}
  `;
  return rows[0];
}

/** Same resolution order as shopFor(): owned shop, membership by user id, pending invite by email. */
async function resolveOnSignIn(sql, userId, email) {
  const owned = await sql`select id from companies where user_id = ${userId} and id <> 'co_household' limit 1`;
  if (owned[0]) return { companyId: owned[0].id, role: "owner" };
  const byUser = await sql`
    select m.company_id, m.role from company_members m join companies c on c.id = m.company_id
    where m.user_id = ${userId} and c.id <> 'co_household' limit 1
  `;
  if (byUser[0]) return { companyId: byUser[0].company_id, role: byUser[0].role === "owner" ? "owner" : "sales" };
  const mail = email.trim().toLowerCase();
  const byEmail = await sql`
    select c.id as company_id, m.id as member_id, m.role as member_role
    from company_members m join companies c on c.id = m.company_id
    where lower(m.email) = ${mail} and c.id <> 'co_household' limit 1
  `;
  if (!byEmail[0]) return null;
  await sql`update company_members set user_id = ${userId} where id = ${byEmail[0].member_id}`;
  return {
    companyId: byEmail[0].company_id,
    role: byEmail[0].member_role === "owner" ? "owner" : "sales",
  };
}

test("normalizeTeamRole defaults to sales", () => {
  assert.equal(normalizeTeamRole(undefined), "sales");
  assert.equal(normalizeTeamRole("sales"), "sales");
  assert.equal(normalizeTeamRole("owner"), "owner");
  assert.equal(normalizeTeamRole("admin"), "sales");
});

test("inviting a new member as owner creates a pending owner row even with 0 sales seats", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql);
  const res = await addTeamMemberRecord(sql, shop, { email: " Charlie@Example.com ", role: "owner" });
  assert.equal(res.ok, true);
  assert.equal(res.status, "invited");
  assert.equal(res.memberRole, "owner");
  assert.equal(res.sendInvite, true);
  const row = await member(sql, "charlie@example.com");
  assert.equal(row.role, "owner");
  assert.equal(row.user_id, null);

  // Sales invites still respect the seat cap.
  const sales = await addTeamMemberRecord(sql, shop, { email: "rep@example.com", role: "sales" });
  assert.equal(sales.ok, false);
  assert.equal(sales.status, "needSeat");
});

test("when the invited email signs in, it links user_id and grants owner", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql);
  await addTeamMemberRecord(sql, shop, { email: "charlie@example.com", role: "owner" });
  await addUser(sql, "user_charlie", "charlie@example.com");
  const resolved = await resolveOnSignIn(sql, "user_charlie", "Charlie@Example.com");
  assert.deepEqual(resolved, { companyId: "co_shop", role: "owner" });
  const row = await member(sql, "charlie@example.com");
  assert.equal(row.user_id, "user_charlie");
  assert.equal(row.role, "owner");
  // Next sign-in resolves by user id, still owner.
  assert.deepEqual(await resolveOnSignIn(sql, "user_charlie", "charlie@example.com"), {
    companyId: "co_shop",
    role: "owner",
  });
});

test("invite links an existing account right away", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql);
  await addUser(sql, "user_charlie", "charlie@example.com");
  const res = await addTeamMemberRecord(sql, shop, { email: "charlie@example.com", role: "owner" });
  assert.equal(res.userId, "user_charlie");
  assert.equal((await member(sql, "charlie@example.com")).user_id, "user_charlie");
});

test("upgrading an existing sales member to owner frees the sales seat", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql);
  await sql`
    insert into company_members (id, company_id, user_id, email, role)
    values (${"m_rep"}, ${"co_shop"}, ${null}, ${"rep@example.com"}, ${"sales"})
  `;
  const res = await addTeamMemberRecord(sql, shop, { email: "rep@example.com", role: "owner" });
  assert.equal(res.status, "upgraded");
  assert.equal(res.memberRole, "owner");
  assert.equal(res.sendInvite, true, "pending sales invite gets the Co-Owner invite");
  const row = await member(sql, "rep@example.com");
  assert.equal(row.role, "owner");
  assert.equal(row.id, "m_rep");
  const sales = await sql`select count(*)::int as c from company_members where company_id = ${"co_shop"} and role = 'sales'`;
  assert.equal(sales[0].c, 0);

  // Claimed sales member: upgraded without another invite email.
  await addUser(sql, "user_rep2", "rep2@example.com");
  await sql`
    insert into company_members (id, company_id, user_id, email, role)
    values (${"m_rep2"}, ${"co_shop"}, ${"user_rep2"}, ${"rep2@example.com"}, ${"sales"})
  `;
  const res2 = await addTeamMemberRecord(sql, shop, { email: "rep2@example.com", role: "owner" });
  assert.equal(res2.status, "upgraded");
  assert.equal(res2.sendInvite, false);
  assert.equal((await member(sql, "rep2@example.com")).role, "owner");

  // Re-inviting an owner as sales never downgrades.
  const down = await addTeamMemberRecord(sql, shop, { email: "rep2@example.com", role: "sales" });
  assert.equal(down.status, "already");
  assert.equal((await member(sql, "rep2@example.com")).role, "owner");
});

test("the primary shop creator is never downgraded or duplicated", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql);
  for (const role of ["sales", "owner"]) {
    const res = await addTeamMemberRecord(sql, shop, { email: "albin@example.com", role });
    assert.equal(res.status, "already");
    assert.equal(res.memberRole, "owner");
  }
  assert.equal((await member(sql, "albin@example.com")).role, "owner");
});

test("resending an unclaimed owner invite works; claimed co-owners and the creator do not", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql);
  await addTeamMemberRecord(sql, shop, { email: "charlie@example.com", role: "owner" });
  const pending = await member(sql, "charlie@example.com");
  const target = await teamMemberForResend(sql, shop, pending.id);
  assert.equal(target.email, "charlie@example.com");
  assert.equal(target.memberRole, "owner");

  await assert.rejects(teamMemberForResend(sql, shop, "m_albin"), /shop owner/);

  await sql`update company_members set user_id = ${"user_charlie"} where id = ${pending.id}`;
  await assert.rejects(teamMemberForResend(sql, shop, pending.id), /already joined/);

  // Sales seats can still be resent as before.
  await sql`
    insert into company_members (id, company_id, user_id, email, role)
    values (${"m_rep"}, ${"co_shop"}, ${null}, ${"rep@example.com"}, ${"sales"})
  `;
  assert.equal((await teamMemberForResend(sql, shop, "m_rep")).memberRole, "sales");
  await assert.rejects(teamMemberForResend(sql, { ...shop, id: "co_other" }, "m_rep"), /not on this shop/);
});

test("removal never removes yourself, the shop creator, and works for co-owners", async () => {
  const sql = await freshDb();
  const shop = await seedShop(sql);
  await addTeamMemberRecord(sql, shop, { email: "charlie@example.com", role: "owner" });
  const charlie = await member(sql, "charlie@example.com");
  await sql`update company_members set user_id = ${"user_charlie"} where id = ${charlie.id}`;

  // Primary owner cannot remove self.
  await assert.rejects(
    removeTeamMemberRecord(sql, shop, { userId: "user_albin", email: "albin@example.com" }, "m_albin"),
    /yourself/,
  );
  // Co-owner cannot remove self.
  await assert.rejects(
    removeTeamMemberRecord(sql, shop, { userId: "user_charlie", email: "charlie@example.com" }, charlie.id),
    /yourself/,
  );
  // Co-owner cannot remove the shop creator.
  await assert.rejects(
    removeTeamMemberRecord(sql, shop, { userId: "user_charlie", email: "charlie@example.com" }, "m_albin"),
    /creator/,
  );
  // Primary owner can remove a co-owner.
  const removed = await removeTeamMemberRecord(
    sql,
    shop,
    { userId: "user_albin", email: "albin@example.com" },
    charlie.id,
  );
  assert.equal(removed.memberRole, "owner");
  assert.equal(await member(sql, "charlie@example.com"), undefined);

  // Sales removal still works.
  await sql`
    insert into company_members (id, company_id, user_id, email, role)
    values (${"m_rep"}, ${"co_shop"}, ${null}, ${"rep@example.com"}, ${"sales"})
  `;
  assert.equal(
    (await removeTeamMemberRecord(sql, shop, { userId: "user_albin", email: "albin@example.com" }, "m_rep"))
      .memberRole,
    "sales",
  );
});

test("shopFor still maps a member row role of owner to owner", async () => {
  const src = await readFile(join(root, "src/lib/housefile/server.ts"), "utf8");
  const shopFor = src.slice(src.indexOf("async function shopFor("), src.indexOf("async function requirePaidShop("));
  assert.match(shopFor, /member_role === "owner" \? "owner" : "sales"/);
  assert.match(shopFor, /update company_members set user_id = \$\{userId\}/);
  assert.match(src, /if \(role !== "owner"\) throw new Error\("Only the owner can add the sales team\."\)/);
});

test("Settings → Team exposes the Owner role choice in the invite form", async () => {
  const src = await readFile(join(root, "src/routes/app/settings.tsx"), "utf8");
  const team = src.slice(src.indexOf("function TeamSection()"));
  assert.match(team, /\["owner", "Owner \(full access\)"\]/);
  assert.match(team, /\["sales", "Sales"\]/);
  assert.match(team, /addTeamMember\(\{ data: \{ email, role: inviteRole \} \}\)/);
  assert.match(team, /Owner · invite not claimed/);
  assert.match(team, /Make Co-Owner/);
  assert.match(team, /full access to Settings, Price Book, Leads, Campaigns, Team/);
});
