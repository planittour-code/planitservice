// Migration 0063: read-only reporting role plus aggregate-only views.
// Static checks on the SQL, then a PGLite run of every migration with sample rows.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILE = "0063_reporting_readonly.sql";
const text = await readFile(join(root, "migrations", FILE), "utf8");
/** The SQL without comments, lowercased, for pattern checks. */
const code = text
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n")
  .toLowerCase();

test("numbered right after 0062 and named like the others", async () => {
  const names = (await readdir(join(root, "migrations"))).filter((f) => f.endsWith(".sql")).sort();
  assert.ok(names.includes(FILE));
  const earlier = names.filter((n) => n < FILE);
  assert.equal(earlier.at(-1), "0062_invoices.sql");
  assert.equal(names.filter((n) => n.startsWith("0063_")).length, 1, "one 0063");
});

test("no password literal anywhere", () => {
  assert.ok(!/\bpassword\b\s*['"]/i.test(text), "password followed by a literal");
  assert.ok(!/\bencrypted\s+password\b/i.test(code));
  assert.ok(!/postgres(ql)?:\/\/[^\s]*:[^\s@]*@/i.test(text), "no connection string with credentials");
  assert.ok(!/with\s+password/i.test(code));
});

test("role is locked down: no bypassrls, no superuser, read only, bounded", () => {
  assert.ok(code.includes("nobypassrls"));
  assert.ok(!/(?<!no)bypassrls/.test(code), "bypassrls is never granted");
  assert.ok(!/(?<!no)superuser/.test(code));
  assert.ok(!/(?<!no)createdb/.test(code) && !/(?<!no)createrole/.test(code));
  assert.ok(code.includes("noinherit"));
  assert.ok(code.includes("default_transaction_read_only = on"));
  assert.ok(code.includes("statement_timeout = '15s'"));
  assert.ok(code.includes("idle_in_transaction_session_timeout='30s'"));
  assert.ok(code.includes("connection limit 3"));
  assert.ok(!/grant\s+(?!usage on schema reporting|select on all tables in schema reporting)[^;]*to\s+reporting_ro/.test(code.replace(/alter default privileges[^;]*;/g, "")), "only usage on reporting and select on reporting tables are granted");
});

test("no grants on public; public access is revoked from the role", () => {
  assert.ok(code.includes("revoke all on schema public from reporting_ro"));
  assert.ok(code.includes("revoke all on all tables in schema public from reporting_ro"));
  assert.ok(!/grant[^;]*\bpublic\b[^;]*to\s+reporting_ro/.test(code.replace(/in schema reporting/g, "")));
  assert.ok(!/grant[^;]*(on schema public|in schema public)/.test(code.replace(/revoke[^;]*;/g, "")));
});

test("anon, authenticated and PUBLIC lose the reporting schema", () => {
  assert.ok(code.includes("revoke all on schema reporting from public"));
  assert.ok(code.includes("revoke all on schema reporting from anon"));
  assert.ok(code.includes("revoke all on schema reporting from authenticated"));
});

test("views are definer views with an explicit owner", () => {
  const views = [...code.matchAll(/create or replace view (reporting\.\w+) with \(security_invoker = false\)/g)].map((m) => m[1]);
  assert.deepEqual(views.sort(), ["reporting.estimate_requests_daily", "reporting.estimates_sent_daily", "reporting.signups_daily"]);
  assert.equal((code.match(/create (or replace )?view/g) ?? []).length, views.length, "every view sets security_invoker = false");
  for (const v of views) assert.ok(code.includes(`alter view ${v} owner to postgres`), v);
  assert.ok(!code.includes("security_invoker = true"));
});

test("the final select of every view is aggregates only", () => {
  const PII = /\b(email|name|phone|address_line|homeowner_name|homeowner_email|homeowner_phone|token|body|notes|title|subject|html|id)\b/;
  const viewSql = code.split(/create or replace view /).slice(1);
  assert.equal(viewSql.length, 3);
  for (const v of viewSql) {
    const name = v.split(" ")[0];
    // the last top-level select list: from the final 'select' that follows the CTEs, to its 'from'
    const body = v.slice(v.indexOf(" as") + 3, v.indexOf("do $$") > 0 ? v.indexOf("do $$") : undefined);
    const finals = body.split(/\n\)\n|\),\n/).pop();
    const finalSelect = finals.slice(finals.lastIndexOf("select"));
    const list = finalSelect.slice(6, finalSelect.search(/\bfrom\b/));
    const cols = [];
    let depth = 0;
    let cur = "";
    for (const ch of list) {
      if (ch === "(") depth += 1;
      if (ch === ")") depth -= 1;
      if (ch === "," && depth === 0) {
        cols.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    if (cur.trim()) cols.push(cur.trim());
    for (const c of cols) {
      const out = c.split(/\bas\b/).pop().trim();
      const ok =
        /^(day|is_test|role_today)$/.test(out) ||
        /count\(/.test(c) ||
        /^coalesce\((a|b)\.(day|is_test|\w+), 0\) as \w+$/.test(c) ||
        /^coalesce\((a|b)\.(day|is_test), (a|b)\.(day|is_test)\) as (day|is_test)$/.test(c);
      assert.ok(ok, `${name}: unexpected output column '${c}'`);
      assert.ok(!PII.test(out), `${name}: column name looks like row data: ${out}`);
    }
    assert.ok(/group by|full join/.test(finalSelect), `${name}: aggregated`);
  }
});

test("test data is split out with is_test, using the agreed markers", () => {
  for (const marker of ["coder qa%", "planittour+qa%", "homeowner.test+ps@example.com", "123 test street%", "test -%"]) {
    assert.ok(code.includes(marker), marker);
  }
  assert.equal((code.match(/is_test/g) ?? []).length >= 9, true);
});

test("reporting is not added to the Data API config", async () => {
  for (const f of ["supabase/config.toml", "netlify.toml"]) {
    const t = await readFile(join(root, f), "utf8").catch(() => "");
    assert.ok(!/reporting/.test(t), f);
  }
});

// ---- behavior on PGLite ----------------------------------------------------------------------
let pg;
before(async () => {
  pg = new PGlite({ extensions: { pg_trgm, unaccent } });
  await pg.waitReady;
  const names = (await readdir(join(root, "migrations"))).filter((f) => f.endsWith(".sql")).sort();
  for (const n of names) await pg.exec(await readFile(join(root, "migrations", n), "utf8"));
  await pg.exec(`
    insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values
      ('u1', 'Real Owner', 'real@example.com', true, '2026-12-10 15:00:00+00', now()),
      ('u2', 'Real Homeowner', 'home@example.com', true, '2026-12-10 16:00:00+00', now()),
      ('u3', 'Coder QA Phone-only', 'planittour+qa1@example.com', true, '2026-12-10 17:00:00+00', now()),
      ('u4', 'Late Night', 'late@example.com', true, '2026-12-11 02:30:00+00', now());
    insert into companies (id, user_id, name) values ('co_shop', 'u1', 'Shop One');
    insert into homeowner_profiles (user_id, plan, status) values ('u2', 'basic', 'active');
    insert into properties (id, company_id, share_token, invite_token, invite_status, address_line, city, state, zip, homeowner_name, homeowner_email, notes, created_at) values
      ('p_real', 'co_household', 'sa', 'ia', 'sent', '10 Oak St', 'X', 'GA', '30067', 'Real Person', 'rp@example.com', null, '2026-12-10 15:00:00+00'),
      ('p_test', 'co_household', 'sb', 'ib', 'sent', '123 Test Street', 'X', 'GA', '30067', 'Pat', 'pat@example.com', null, '2026-12-10 15:00:00+00'),
      ('s_web', 'co_shop', 'sc', 'ic', 'sent', '10 Oak St', 'X', 'GA', '30067', 'Real Person', 'rp@example.com', 'Opened from web. Work requested: Paint.', '2026-12-10 15:00:00+00'),
      ('s_voice', 'co_shop', 'sd', 'id', 'sent', '12 Elm St', 'X', 'GA', '30067', 'V Caller', 'v@example.com', 'Opened from voice. Work requested: Paint.', '2026-12-10 15:00:00+00');
    insert into file_work_invites (id, property_id, invited_by_user_id, shop_email, shop_name, title, body, share_token, status, created_at) values
      ('i1', 'p_real', 'mailer', 's@example.com', 'Shop One', 'Paint', 'b', 't1', 'open', '2026-12-10 15:00:00+00'),
      ('i2', 'p_test', 'mailer', 's@example.com', 'Shop One', 'Paint', 'b', 't2', 'open', '2026-12-10 15:00:00+00'),
      ('i3', 'p_real', 'u1', 's@example.com', 'Shop One', 'Paint', 'b', 't3', 'open', '2026-12-10 15:00:00+00');
    insert into proposals (id, company_id, property_id, share_token, title, status, sent_at, created_at) values
      ('pr1', 'co_shop', 'p_real', 'x1', 'Roof', 'sent', '2026-12-10 18:00:00+00', now()),
      ('pr2', 'co_shop', 'p_test', 'x2', 'Roof', 'sent', '2026-12-10 18:00:00+00', now());
    insert into proposal_sends (id, proposal_id, to_email, subject, html, body_text, created_at, delivered_at, opened_at) values
      ('s1', 'pr1', 'rp@example.com', 'Sub', 'h', 't', '2026-12-10 18:00:00+00', '2026-12-10 18:01:00+00', '2026-12-10 19:00:00+00'),
      ('s2', 'pr1', 'rp@example.com', 'Sub', 'h', 't', '2026-12-10 18:30:00+00', null, null);
  `);
});

test("signups group by New York day, role and test flag; counts only", async () => {
  const { rows } = await pg.query("select to_char(day, 'YYYY-MM-DD') as d, * from reporting.signups_daily order by day, role_today, is_test");
  assert.deepEqual(Object.keys(rows[0]).filter((k) => k !== "d").sort(), ["day", "is_test", "role_today", "signups"]);
  const find = (day, role, t) => rows.find((r) => r.d === day && r.role_today === role && r.is_test === t);
  assert.equal(find("2026-12-10", "shop", false).signups, 1);
  assert.equal(find("2026-12-10", "homeowner", false).signups, 1);
  assert.equal(find("2026-12-10", "none", true).signups, 1);
  // 02:30 UTC on the 11th is 9:30 pm on the 10th in New York.
  assert.equal(find("2026-12-10", "none", false).signups, 1);
  assert.ok(!rows.some((r) => r.d === "2026-12-11"), JSON.stringify(rows));
});

test("estimates sent: proposals and email states, test split", async () => {
  const { rows } = await pg.query("select * from reporting.estimates_sent_daily where is_test = false and day = '2026-12-10'");
  assert.equal(rows.length, 1, JSON.stringify(rows));
  assert.equal(rows[0].proposals_sent, 1);
  assert.equal(rows[0].emails_sent, 2);
  assert.equal(rows[0].emails_delivered, 1);
  assert.equal(rows[0].emails_opened, 1);
  assert.equal(rows[0].emails_bounced, 0);
  const t = await pg.query("select * from reporting.estimates_sent_daily where is_test = true and day = '2026-12-10'");
  assert.equal(t.rows[0].proposals_sent, 1);
});

test("estimate requests: public-form invites, named invites and shop leads, test split", async () => {
  const real = (await pg.query("select * from reporting.estimate_requests_daily where is_test = false")).rows[0];
  assert.equal(real.invites_public_form, 1);
  assert.equal(real.invites_shop_named, 1);
  assert.equal(real.shop_leads_web, 1);
  assert.equal(real.shop_leads_voice, 1);
  const test = (await pg.query("select * from reporting.estimate_requests_daily where is_test = true")).rows[0];
  assert.equal(test.invites_public_form, 1);
});

test("every reporting column is a day, a flag, a role label or a count", async () => {
  const { rows } = await pg.query(
    "select table_name, column_name, data_type from information_schema.columns where table_schema = 'reporting'",
  );
  for (const c of rows) {
    const ok = c.column_name === "day" || c.column_name === "is_test" || c.column_name === "role_today" || c.data_type === "integer" || c.data_type === "bigint";
    assert.ok(ok, `${c.table_name}.${c.column_name} (${c.data_type})`);
  }
});

test("the role exists with no password and the settings applied", async () => {
  const r = (await pg.query("select rolcanlogin, rolbypassrls, rolsuper, rolinherit, rolconnlimit, rolpassword is not null as has_pw from pg_roles r left join pg_authid a on a.rolname = r.rolname where r.rolname = 'reporting_ro'").catch(async () =>
    pg.query("select rolcanlogin, rolbypassrls, rolsuper, rolinherit, rolconnlimit, false as has_pw from pg_roles where rolname = 'reporting_ro'"))).rows[0];
  assert.ok(r, "reporting_ro exists");
  assert.equal(r.rolcanlogin, true);
  assert.equal(r.rolbypassrls, false);
  assert.equal(r.rolsuper, false);
  assert.equal(r.rolinherit, false);
  assert.equal(r.rolconnlimit, 3);
  assert.equal(r.has_pw, false);
});

test("reporting_ro reads the views but not public tables, and cannot write", async () => {
  await pg.exec("set role reporting_ro");
  try {
    const ok = await pg.query("select count(*)::int as n from reporting.signups_daily");
    assert.ok(ok.rows[0].n > 0);
    for (const q of [
      'select * from public."user" limit 1',
      "select * from public.properties limit 1",
      "select * from public.proposal_sends limit 1",
      "insert into reporting.signups_daily values (now()::date, 'x', false, 1)",
      "create table public.zzz (id int)",
    ]) {
      await assert.rejects(() => pg.query(q), /permission denied|cannot|read-only/i, q);
    }
  } finally {
    await pg.exec("reset role");
  }
});
