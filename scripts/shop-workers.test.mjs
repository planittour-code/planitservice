// Saved workers for the Work Order assignee dropdown (migration 0064), plus
// graceful behaviour when that migration has not been applied yet.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
await import("./ts-resolve.mjs");
const { addShopWorker, listShopWorkers } = await import("../src/lib/housefile/workers.ts");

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

async function freshDb({ skipWorkers = false } = {}) {
  const pg = new PGlite({ parsers: { 20: Number, 1082: (v) => v }, extensions: { pg_trgm, unaccent } });
  await pg.waitReady;
  const dir = join(root, "migrations");
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (skipWorkers && name === "0064_shop_workers.sql") continue;
    await pg.exec(await readFile(join(dir, name), "utf8"));
  }
  return toSql(async (text, params) => (await pg.query(text, params)).rows);
}

async function seedShop(sql, id) {
  await sql`insert into companies (id, user_id, name, slug, email) values (${id}, ${`user_${id}`}, ${id}, ${id}, ${`office@${id}.example`})`;
}

test("saved workers: add, list sorted, same email updates name, scoped per shop", async () => {
  const sql = await freshDb();
  await seedShop(sql, "co_a");
  await seedShop(sql, "co_b");
  const zed = await addShopWorker(sql, "co_a", { name: " Zed ", email: "Zed@Example.com" });
  assert.equal(zed.email, "zed@example.com");
  assert.equal(zed.name, "Zed");
  await addShopWorker(sql, "co_a", { name: "Amy", email: "amy@example.com" });
  await addShopWorker(sql, "co_b", { name: "Other", email: "other@example.com" });
  // Same email again: rename, no duplicate.
  await addShopWorker(sql, "co_a", { name: "Zed Crew", email: "zed@example.com" });
  const a = await listShopWorkers(sql, "co_a");
  assert.equal(a.ready, true);
  assert.deepEqual(a.workers.map((w) => `${w.name} (${w.email})`), [
    "Amy (amy@example.com)",
    "Zed Crew (zed@example.com)",
  ]);
  const b = await listShopWorkers(sql, "co_b");
  assert.deepEqual(b.workers.map((w) => w.email), ["other@example.com"]);
  await assert.rejects(addShopWorker(sql, "co_a", { name: "", email: "x@example.com" }), /name/);
  await assert.rejects(addShopWorker(sql, "co_a", { name: "Bad", email: "not-an-email" }), /valid email/);
});

test("saved workers degrade gracefully before migration 0064", async () => {
  const sql = await freshDb({ skipWorkers: true });
  await seedShop(sql, "co_a");
  assert.deepEqual(await listShopWorkers(sql, "co_a"), { workers: [], ready: false });
  await assert.rejects(
    addShopWorker(sql, "co_a", { name: "Amy", email: "amy@example.com" }),
    /not available yet/,
  );
});
