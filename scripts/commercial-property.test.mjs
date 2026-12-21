// Commercial properties: migration columns, tagging, listShopIndex fields, and the UI entry points.
import "./ts-resolve.mjs";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATION = "0066_property_type_commercial.sql";

async function freshDb({ upTo } = {}) {
  const pg = new PGlite({ parsers: { 20: Number, 1082: (v) => v }, extensions: { pg_trgm, unaccent } });
  await pg.waitReady;
  const dir = join(root, "migrations");
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (upTo && name >= upTo) continue;
    await pg.exec(await readFile(join(dir, name), "utf8"));
  }
  return pg;
}

async function insertProperty(pg, companyId, id, extra = {}) {
  await pg.query(
    `insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email)
     values ($1, $2, $3, $4, $5, 'Atlanta', 'GA', '30327', $6, $7)`,
    [id, companyId, `tok_${id}`, `inv_${id}`, `${id} Club Dr`, extra.name ?? "Igor", `${id}@example.test`],
  );
}

/** Pull a query out of listShopIndex so the test runs the shipped SQL. */
async function listShopIndexQuery(which) {
  const src = await readFile(join(root, "src/lib/housefile/server.ts"), "utf8");
  const start = src.indexOf("export const listShopIndex");
  assert.ok(start >= 0, "listShopIndex not found");
  const body = src.slice(start, src.indexOf("export const sendRepeatServiceCampaign"));
  const re =
    which === "houses"
      ? /const properties = await sql<PropertyListRow>`([\s\S]*?)`;/
      : which === "proposals"
        ? /const proposalRows = await sql<\{[\s\S]*?\}>`([\s\S]*?)`;/
        : /const jobRows = await sql<\{[\s\S]*?\}>`([\s\S]*?)`;/;
  const m = body.match(re);
  assert.ok(m, `${which} query not found in listShopIndex`);
  const values = [];
  const text = m[1].replace(/\$\{([^}]*)\}/g, (_, expr) => {
    values.push(expr.trim());
    return `$${values.length}`;
  });
  return { text, values };
}

const companyParam = (companyId) => (expr) => {
  if (expr === "company.id") return companyId;
  const lit = expr.match(/^"(.*)"$/);
  assert.ok(lit, `unexpected interpolation ${expr}`);
  return lit[1];
};

test("migration 0066 adds property_type (default residential) and organization_name, idempotently", async () => {
  const pg = await freshDb({ upTo: MIGRATION });
  const before = await pg.query(
    `select column_name from information_schema.columns where table_name = 'properties' and column_name in ('property_type', 'organization_name')`,
  );
  assert.equal(before.rows.length, 0, "columns should not exist before 0066");
  await pg.query(`insert into companies (id, user_id, name, slug, email) values ('co_old', 'u_old', 'Shop', 'co_old', 'old@example.test')`);
  await insertProperty(pg, "co_old", "prop_old");

  const sql = await readFile(join(root, "migrations", MIGRATION), "utf8");
  await pg.exec(sql);
  await pg.exec(sql); // safe to run twice

  const cols = await pg.query(
    `select column_name, column_default, is_nullable from information_schema.columns
     where table_name = 'properties' and column_name in ('property_type', 'organization_name') order by column_name`,
  );
  assert.deepEqual(
    cols.rows.map((r) => r.column_name),
    ["organization_name", "property_type"],
  );
  const type = cols.rows.find((r) => r.column_name === "property_type");
  assert.match(String(type.column_default), /residential/);
  assert.equal(type.is_nullable, "NO");

  const old = await pg.query(`select property_type, organization_name from properties where id = 'prop_old'`);
  assert.equal(old.rows[0].property_type, "residential", "existing properties stay residential");
  assert.equal(old.rows[0].organization_name, null);

  await insertProperty(pg, "co_old", "prop_new");
  const fresh = await pg.query(`select property_type from properties where id = 'prop_new'`);
  assert.equal(fresh.rows[0].property_type, "residential");

  await assert.rejects(
    pg.query(`update properties set property_type = 'industrial' where id = 'prop_new'`),
    /properties_property_type_check/,
  );
  await pg.close();
});

test("a property can be created and switched to commercial with a company / property name", async () => {
  const pg = await freshDb();
  await pg.query(`insert into companies (id, user_id, name, slug, email) values ('co_c', 'u_c', 'Shop', 'co_c', 'c@example.test')`);
  await pg.query(
    `insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email, property_type, organization_name)
     values ('prop_acc', 'co_c', 'tok_acc', 'inv_acc', '1 Club Dr', 'Atlanta', 'GA', '30327', 'Igor', 'igor@example.test', 'commercial', 'Atlanta Country Club')`,
  );
  await insertProperty(pg, "co_c", "prop_igor");
  // One-click switch on the Property Record (updatePropertyType).
  await pg.query(`update properties set property_type = 'commercial', organization_name = 'Atlanta Country Club' where id = 'prop_igor'`);
  const rows = await pg.query(`select id, property_type, organization_name from properties where company_id = 'co_c' order by id`);
  assert.deepEqual(rows.rows, [
    { id: "prop_acc", property_type: "commercial", organization_name: "Atlanta Country Club" },
    { id: "prop_igor", property_type: "commercial", organization_name: "Atlanta Country Club" },
  ]);
  // Switching back keeps the saved name but reads as residential.
  await pg.query(`update properties set property_type = 'residential' where id = 'prop_igor'`);
  const back = await pg.query(`select property_type from properties where id = 'prop_igor'`);
  assert.equal(back.rows[0].property_type, "residential");
  await pg.close();
});

test("listShopIndex returns property_type and organization_name on houses, open proposals, and jobs", async () => {
  const pg = await freshDb();
  const companyId = "co_idx";
  await pg.query(`insert into companies (id, user_id, name, slug, email) values ($1, 'u_idx', 'Shop', $1, 'idx@example.test')`, [companyId]);
  await insertProperty(pg, companyId, "prop_club");
  await insertProperty(pg, companyId, "prop_home");
  await pg.query(`update properties set property_type = 'commercial', organization_name = 'Atlanta Country Club' where id = 'prop_club'`);
  await pg.query(
    `insert into proposals (id, company_id, property_id, share_token, title, status) values
     ('pr_club', $1, 'prop_club', 'share_club', 'Club gutters', 'accepted'),
     ('pr_home', $1, 'prop_home', 'share_home', 'House gutters', 'sent')`,
    [companyId],
  );
  await pg.query(
    `insert into jobs (id, company_id, property_id, proposal_id, title, completed_at) values ('job_club', $1, 'prop_club', null, 'Club wash', current_date)`,
    [companyId],
  );

  for (const which of ["houses", "proposals", "jobs"]) {
    const { text, values } = await listShopIndexQuery(which);
    const rows = (await pg.query(text, values.map(companyParam(companyId)))).rows;
    assert.ok(rows.length >= 1, `${which}: expected rows`);
    for (const row of rows) {
      assert.ok("property_type" in row, `${which}: property_type missing`);
      assert.ok("organization_name" in row, `${which}: organization_name missing`);
    }
    const commercial = rows.filter((r) => r.property_type === "commercial");
    assert.ok(commercial.length >= 1, `${which}: commercial row missing`);
    for (const row of commercial) assert.equal(row.organization_name, "Atlanta Country Club");
    if (which !== "jobs") assert.ok(rows.some((r) => r.property_type === "residential"), `${which}: residential row missing`);
  }
  await pg.close();
});

test("sign-up offers Commercial Property beside Homeowner; Start a Quote, Property Record, Jobs and Customers expose the type", async () => {
  const read = (p) => readFile(join(root, p), "utf8");
  const tracks = await read("src/components/audience-tracks.tsx");
  assert.match(tracks, /label: "Commercial Property"/);
  assert.match(tracks, /ALL_CHOICES = \[CHOICES\[0\], COMMERCIAL_CHOICE,/);
  assert.match(tracks, /search: \{ type: "commercial"/);

  const signup = await read("src/routes/homeowner.tsx");
  assert.match(signup, /label: "Homeowner" \},\s*\{ id: "commercial", label: "Commercial Property" \}/);
  assert.match(signup, /Company \/ Property Name \(optional\)/);
  assert.match(signup, /type=commercial/);

  const add = await read("src/routes/home/add.tsx");
  assert.match(add, /search\.type === "commercial" \? "commercial" : "residential"/);
  assert.match(add, /propertyType,/);

  const server = await read("src/lib/housefile/server.ts");
  assert.match(server, /export const updatePropertyType = createServerFn/);
  assert.match(server, /propertyType\?: "residential" \| "commercial"/);

  const quote = await read("src/routes/app/new.tsx");
  assert.match(quote, /<PropertyTypeToggle/);
  assert.match(quote, /<OrganizationNameField/);
  assert.match(quote, /propertyType,\n\s*organizationName:/);

  const record = await read("src/routes/app/properties.$id.tsx");
  assert.match(record, /<PropertyTypeEditor/);
  assert.match(record, /updatePropertyType\(/);

  for (const p of ["src/routes/app/properties.tsx", "src/routes/app/customers.tsx"]) {
    const src = await read(p);
    assert.match(src, /<PropertyTypeFilterBar/, `${p} missing Commercial filter`);
  }
  assert.match(await read("src/routes/app/properties.tsx"), /<CommercialBadge/);
});
