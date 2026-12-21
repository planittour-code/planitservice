// Regression: accepted (sold, scheduled) proposals stay in Open jobs until a jobs row exists.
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

/** Pull the proposalRows query straight out of listShopIndex so the test runs the shipped SQL. */
async function listShopIndexProposalQuery() {
  const src = await readFile(join(root, "src/lib/housefile/server.ts"), "utf8");
  const start = src.indexOf("export const listShopIndex");
  assert.ok(start >= 0, "listShopIndex not found");
  const body = src.slice(start);
  const m = body.match(/const proposalRows = await sql<\{[\s\S]*?\}>\`([\s\S]*?)\`;/);
  assert.ok(m, "proposalRows query not found in listShopIndex");
  const values = [];
  const text = m[1].replace(/\$\{([^}]*)\}/g, (_, expr) => {
    values.push(expr.trim());
    return `$${values.length}`;
  });
  return { text, values };
}

async function freshDb() {
  const pg = new PGlite({ parsers: { 20: Number, 1082: (v) => v }, extensions: { pg_trgm, unaccent } });
  await pg.waitReady;
  const dir = join(root, "migrations");
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(await readFile(join(dir, name), "utf8"));
  }
  return pg;
}

let n = 0;
async function seedProposal(pg, companyId, status, label) {
  const propertyId = `prop_${(n += 1)}`;
  await pg.query(
    `insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email)
     values ($1, $2, $3, $4, $5, 'Marietta', 'GA', '30067', $6, $7)`,
    [propertyId, companyId, `tok_${propertyId}`, `inv_${propertyId}`, `${n} Test St`, label, `${propertyId}@example.test`],
  );
  const proposalId = `pr_${(n += 1)}`;
  await pg.query(
    `insert into proposals (id, company_id, property_id, share_token, title, status, accepted_at)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [proposalId, companyId, propertyId, `share_${proposalId}`, label, status, status === "accepted" || status === "completed" ? new Date().toISOString() : null],
  );
  return { propertyId, proposalId };
}

async function addJob(pg, companyId, propertyId, proposalId) {
  const jobId = `job_${(n += 1)}`;
  await pg.query(
    `insert into jobs (id, company_id, property_id, proposal_id, title, completed_at) values ($1, $2, $3, $4, $5, current_date)`,
    [jobId, companyId, propertyId, proposalId, "Filed job"],
  );
  return jobId;
}

test("Open jobs: accepted proposal with no jobs row is listed; once filed it is not duplicated", async () => {
  const pg = await freshDb();
  const companyId = "co_open_jobs";
  await pg.query(
    `insert into companies (id, user_id, name, slug, email) values ($1, $2, 'Shop', $1, 'shop@example.test')`,
    [companyId, "user_open_jobs"],
  );
  const other = "co_other";
  await pg.query(
    `insert into companies (id, user_id, name, slug, email) values ($1, $2, 'Other', $1, 'other@example.test')`,
    [other, "user_other"],
  );

  const accepted = await seedProposal(pg, companyId, "accepted", "Igor accepted");
  const sent = await seedProposal(pg, companyId, "sent", "Sent estimate");
  const draft = await seedProposal(pg, companyId, "draft", "Draft estimate");
  const completedNoJob = await seedProposal(pg, companyId, "completed", "Completed");
  const acceptedFiled = await seedProposal(pg, companyId, "accepted", "Accepted and filed");
  await addJob(pg, companyId, acceptedFiled.propertyId, acceptedFiled.proposalId);
  const foreign = await seedProposal(pg, other, "accepted", "Other shop accepted");

  const { text, values } = await listShopIndexProposalQuery();
  const params = values.map((expr) => {
    if (expr === "company.id") return companyId;
    const lit = expr.match(/^"(.*)"$/);
    assert.ok(lit, `unexpected interpolation ${expr}`);
    return lit[1];
  });
  const run = async () => (await pg.query(text, params)).rows.map((r) => r.id);

  // Accepted with no jobs row appears (this is the sold / scheduled work that vanished).
  let ids = await run();
  assert.ok(ids.includes(accepted.proposalId), "accepted proposal without a jobs row should be in openWork");
  assert.ok(ids.includes(sent.proposalId), "sent proposal still listed");
  assert.ok(ids.includes(draft.proposalId), "draft proposal still listed");
  assert.ok(!ids.includes(completedNoJob.proposalId), "completed proposal stays out");
  assert.ok(!ids.includes(acceptedFiled.proposalId), "accepted proposal with a jobs row is not duplicated");
  assert.ok(!ids.includes(foreign.proposalId), "other company's proposals stay out");

  // Filing the accepted proposal moves it out of the proposal rows (it shows once, as the job).
  await addJob(pg, companyId, accepted.propertyId, accepted.proposalId);
  ids = await run();
  assert.ok(!ids.includes(accepted.proposalId), "once a jobs row exists the proposal is not listed again");
  const jobs = await pg.query(`select proposal_id from jobs where company_id = $1 and proposal_id = $2`, [companyId, accepted.proposalId]);
  assert.equal(jobs.rows.length, 1);

  await pg.close();
});

test("Jobs list puts an accepted proposal row under Open jobs", async () => {
  const src = await readFile(join(root, "src/routes/app/properties.tsx"), "utf8");
  assert.match(
    src,
    /const live = sortWorkByDate\(\s*rows\.filter\(\(row\) => row\.kind === "proposal" && row\.status !== "draft" && row\.status !== "pending"\)/,
  );
  assert.match(src, /const open = \[\.\.\.live, \.\.\.currentDone, \.\.\.undated\]/);
});
