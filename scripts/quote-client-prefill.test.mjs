// Regression: Start a Quote never prefills the signed-in shop user as the client,
// and saved shop records fill in the blank client/address fields.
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
const qc = await import(join(root, "src/lib/housefile/quote-client.ts"));
const {
  clientForExistingHouse,
  clientFromRecord,
  exactShopClientMatch,
  fillBlankClientFields,
  loadShopClientRecords,
  searchShopClientRecords,
  shopPeopleFor,
} = qc;

const SHOP = "co_gutters";
const OTHER = "co_other";

async function freshDb() {
  const pg = new PGlite({ parsers: { 20: Number, 1082: (v) => v }, extensions: { pg_trgm, unaccent } });
  await pg.waitReady;
  const dir = join(root, "migrations");
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(await readFile(join(dir, name), "utf8"));
  }
  return pg;
}

/** Tagged-template adapter so the shipped lookup code runs against PGLite. */
function tag(pg) {
  return (strings, ...values) => {
    let text = "";
    strings.forEach((part, i) => {
      text += part;
      if (i < values.length) text += `$${i + 1}`;
    });
    return pg.query(text, values).then((r) => r.rows);
  };
}

async function seed(pg) {
  await pg.query(`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values
    ('u_albin', 'Albin Blomkvest', 'albin@guttersplus.com', true, now(), now()),
    ('u_rod', 'Roderick Sales', 'roderick@guttersplus.com', true, now(), now()),
    ('u_other', 'Other Owner', 'other@example.com', true, now(), now())`);
  await pg.query(`insert into companies (id, user_id, name, trade, email) values
    ($1, 'u_albin', 'Gutters Plus', 'gutters', 'albin@guttersplus.com'),
    ($2, 'u_other', 'Other Shop', 'roof', 'other@example.com')`, [SHOP, OTHER]);
  await pg.query(`insert into company_members (id, company_id, user_id, email, role) values
    ('m1', $1, 'u_albin', 'albin@guttersplus.com', 'owner'),
    ('m2', $1, 'u_rod', 'roderick@guttersplus.com', 'sales')`, [SHOP]);
  const prop = (id, company, address, zip, name, email, phone) =>
    pg.query(
      `insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_phone)
       values ($1, $2, $3, $4, $5, 'Marietta', 'GA', $6, $7, $8, $9)`,
      [id, company, `tok_${id}`, `inv_${id}`, address, zip, name, email, phone],
    );
  await prop("p_steve", SHOP, "3820 Courtyard Dr SE", "30068", "Steve Howell", "stevehowell@bellsouth.net", "770-555-0101");
  await prop("p_luke", SHOP, "3884 Ashford Trail NE", "30062", "Luke Kelley", "lckelley@att.net", null);
  // A house whose stored client is the shop owner himself.
  await prop("p_self", SHOP, "127 Powers Ferry Road", "30067", "Albin Blomkvest", "albin@guttersplus.com", null);
  // A draft saved without a client.
  await prop("p_draft", SHOP, "55 Draft Lane", "30067", "Homeowner", "draft@planitservice.local", null);
  // Another shop's house at a similar address: must never leak.
  await prop("p_other", OTHER, "3820 Courtyard Dr SE", "30068", "Other Tenant", "tenant@example.com", "404-555-0199");
  await pg.query(
    `insert into proposals (id, company_id, property_id, share_token, title, status) values ('pr1', $1, 'p_steve', 'sh_pr1', 'Gutters', 'sent')`,
    [SHOP],
  );
  await pg.query(
    `insert into shop_bookings (id, company_id, shop_email, slot_start, slot_end, service, name, email, phone, address_line, confirmation_code)
     values ('b1', $1, 'albin@guttersplus.com', now(), now() + interval '1 hour', 'gutters', 'Becki Madsen', 'becki@madsenreg.com', '770-555-0142', '1410 Waterford Green Drive', 'CONF1')`,
    [SHOP],
  );
}

async function shopRecords(pg, sessionEmail = "albin@guttersplus.com", userId = "u_albin") {
  const sql = tag(pg);
  const company = (await sql`select * from companies where id = ${SHOP}`)[0];
  const shop = await shopPeopleFor(sql, company, { userId, email: sessionEmail });
  const records = await loadShopClientRecords(sql, company.id, shop);
  return { shop, records };
}

test("Start a Quote does not seed the client from the signed-in user", async () => {
  const src = await readFile(join(root, "src/routes/app/new.tsx"), "utf8");
  assert.doesNotMatch(src, /setHomeownerName\(\(n\) => n \|\| user\.displayName/);
  assert.doesNotMatch(src, /setHomeownerEmail\(\(e\) => e \|\| user\.primaryEmail/);
  assert.match(src, /const \[homeownerName, setHomeownerName\] = useState\(""\)/);
  assert.match(src, /const \[homeownerEmail, setHomeownerEmail\] = useState\(""\)/);
  assert.match(src, /lookupQuoteClients/);
});

test("lookup endpoint is shop-scoped and authenticated", async () => {
  const src = await readFile(join(root, "src/lib/housefile/server.ts"), "utf8");
  const start = src.indexOf("export const lookupQuoteClients");
  assert.ok(start >= 0, "lookupQuoteClients missing");
  const body = src.slice(start, src.indexOf("export const getQuoteHouse", start));
  assert.match(body, /authMiddleware/);
  assert.match(body, /companyFor\(sql, context\.userId, session\?\.email\)/);
  assert.match(body, /lookupQuoteClientMatches\(/);
  assert.match(body, /companyId: company\.id/);
  const helper = await readFile(join(root, "src/lib/housefile/quote-client.ts"), "utf8");
  const queries = helper.match(/from (properties|shop_bookings)[\s\S]*?(order by|$)/g) ?? [];
  assert.ok(queries.length >= 2);
  for (const q of queries) assert.match(q, /company_id = \$\{/);
});

test("shop people include owner, team and company emails", async () => {
  const pg = await freshDb();
  await seed(pg);
  const { shop } = await shopRecords(pg, "roderick@guttersplus.com", "u_rod");
  for (const e of ["albin@guttersplus.com", "roderick@guttersplus.com"]) assert.ok(shop.emails.includes(e), e);
  assert.ok(shop.names.includes("albin blomkvest"));
  assert.ok(!shop.emails.includes("other@example.com"));
  await pg.close();
});

test("saved records never leak another shop and blank the shop's own client", async () => {
  const pg = await freshDb();
  await seed(pg);
  const { records } = await shopRecords(pg);
  assert.ok(records.every((r) => r.name !== "Other Tenant" && r.email !== "tenant@example.com"));
  const self = records.find((r) => r.propertyId === "p_self");
  assert.ok(self);
  assert.equal(self.name, "");
  assert.equal(self.email, "");
  const draft = records.find((r) => r.propertyId === "p_draft");
  assert.equal(draft.name, "");
  assert.equal(draft.email, "");
  const steve = records.find((r) => r.propertyId === "p_steve");
  assert.equal(steve.name, "Steve Howell");
  assert.equal(steve.email, "stevehowell@bellsouth.net");
  assert.ok(records.some((r) => r.source === "booking" && r.name === "Becki Madsen"));
  await pg.close();
});

test("lookup matches by address, client name, email and phone", async () => {
  const pg = await freshDb();
  await seed(pg);
  const { records } = await shopRecords(pg);
  assert.equal(searchShopClientRecords(records, { address: "3820 Court" })[0]?.propertyId, "p_steve");
  assert.equal(searchShopClientRecords(records, { address: "3820 courtyard drive southeast" })[0]?.propertyId, "p_steve");
  assert.equal(searchShopClientRecords(records, { name: "luke" })[0]?.propertyId, "p_luke");
  assert.equal(searchShopClientRecords(records, { email: "stevehowell@" })[0]?.propertyId, "p_steve");
  assert.equal(searchShopClientRecords(records, { phone: "555-0142" })[0]?.name, "Becki Madsen");
  assert.equal(searchShopClientRecords(records, { name: "Other Tenant" }).length, 0);
  // Typing the contractor's own name/email suggests nothing of his as a client.
  for (const hit of searchShopClientRecords(records, { email: "albin@guttersplus" })) {
    assert.notEqual(hit.email, "albin@guttersplus.com");
  }
  await pg.close();
});

test("exact address or email match fills only the blanks", async () => {
  const pg = await freshDb();
  await seed(pg);
  const { records } = await shopRecords(pg);
  const byAddress = exactShopClientMatch(records, { addressLine: "3820 Courtyard Drive SE", zip: "", email: "" });
  assert.equal(byAddress?.propertyId, "p_steve");
  const filled = fillBlankClientFields(
    { addressLine: "3820 Courtyard Drive SE", city: "", state: "GA", zip: "", name: "Steve H.", email: "", phone: "" },
    byAddress,
    "GA",
  );
  assert.equal(filled.name, "Steve H.", "typed name is kept");
  assert.equal(filled.email, "stevehowell@bellsouth.net");
  assert.equal(filled.phone, "770-555-0101");
  assert.equal(filled.city, "Marietta");
  assert.equal(filled.zip, "30068");

  const byEmail = exactShopClientMatch(records, { addressLine: "", zip: "", email: "LCKELLEY@att.net" });
  assert.equal(byEmail?.propertyId, "p_luke");
  const filled2 = fillBlankClientFields(
    { addressLine: "", city: "", state: "GA", zip: "", name: "", email: "LCKELLEY@att.net", phone: "" },
    byEmail,
    "GA",
  );
  assert.equal(filled2.addressLine, "3884 Ashford Trail NE");
  assert.equal(filled2.name, "Luke Kelley");
  assert.equal(filled2.email, "LCKELLEY@att.net", "typed email is kept");

  // The shop owner's own stored client is never filled back in.
  const self = exactShopClientMatch(records, { addressLine: "127 Powers Ferry Road", zip: "30067", email: "" });
  const filled3 = fillBlankClientFields(
    { addressLine: "127 Powers Ferry Road", city: "", state: "GA", zip: "", name: "", email: "", phone: "" },
    self,
    "GA",
  );
  assert.equal(filled3.name, "");
  assert.equal(filled3.email, "");
  await pg.close();
});

test("existing house keeps a real client, replaces the shop's own client with the typed one", () => {
  const shop = { emails: ["albin@guttersplus.com"], names: ["albin blomkvest"] };
  assert.deepEqual(clientFromRecord({ name: "Albin Blomkvest", email: "albin@guttersplus.com" }, shop), { name: "", email: "" });
  const real = clientForExistingHouse(
    { name: "Steve Howell", email: "stevehowell@bellsouth.net" },
    { name: "Someone Else", email: "else@example.com" },
    shop,
  );
  assert.equal(real.name, "Steve Howell");
  assert.equal(real.replaceStored, false);
  const fixed = clientForExistingHouse(
    { name: "Albin Blomkvest", email: "albin@guttersplus.com" },
    { name: "Jane Doe", email: "Jane@Example.com" },
    shop,
  );
  assert.deepEqual(fixed, { name: "Jane Doe", email: "jane@example.com", replaceStored: true });
  const stillShop = clientForExistingHouse(
    { name: "Albin Blomkvest", email: "albin@guttersplus.com" },
    { name: "Albin Blomkvest", email: "albin@guttersplus.com" },
    shop,
  );
  assert.equal(stillShop.replaceStored, false);
});

test("Start a Quote asks for the client first: row 1 Homeowner/Email/Phone, row 2 Street, row 3 City/State/ZIP", async () => {
  const src = await readFile(join(root, "src/routes/app/new.tsx"), "utf8");
  const stepStart = src.indexOf("{shownStep === 1 && (");
  const stepEnd = src.indexOf("Next — photos and measurements", stepStart);
  assert.ok(stepStart >= 0 && stepEnd > stepStart);
  const step = src.slice(stepStart, stepEnd);
  const at = (needle) => {
    const i = step.indexOf(needle);
    assert.ok(i >= 0, `missing ${needle}`);
    return i;
  };
  const name = at('<Field label="Homeowner"');
  const email = at('label="Email"');
  const phone = at('<Field label="Phone"');
  const clientList = at("<ClientMatchList matches={clientMatches}");
  const street = at('<Label htmlFor="street">');
  const streetList = at("matches={streetMatches}");
  const city = at('<Field label="City"');
  const state = at('<Field label="State"');
  const zip = at('<Field label="ZIP"');
  assert.ok(name < email && email < phone, "Homeowner, Email, Phone in that order");
  assert.ok(phone < clientList && clientList < street, "client dropdown sits right below row 1");
  assert.ok(street < streetList && streetList < city, "street dropdown sits below row 2");
  assert.ok(city < state && state < zip, "City, State, ZIP in row 3");
  assert.match(step, /sm:grid-cols-3/);
  assert.match(src, /rec\.source === "jobnimbus" \? "JobNimbus" : "Saved"/);
});

const GP = "3782fad3-6814-41b2-a43f-3f92290e1264";

function fakeJobNimbus(contacts, opts = {}) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    if (opts.hang) return new Promise(() => {});
    if (opts.status && opts.status !== 200) return { ok: false, status: opts.status, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ count: contacts.length, results: contacts }) };
  };
  return { impl, calls };
}

const JN_CONTACTS = [
  { jnid: "jn_kristi", display_name: "Kristi Howell", email: "kristi@example.com", home_phone: "6782329072", address_line1: "4600 Chartley Way", city: "Marietta", state_text: "GA", zip: "30068", is_active: true },
  { jnid: "jn_steve", display_name: "Steve Howell", email: "stevehowell@bellsouth.net", mobile_phone: "7704034550", address_line1: "3820 Courtyard Dr SE", city: "Marietta", state_text: "GA", zip: "30068", is_active: true },
  { jnid: "jn_owner", display_name: "Albin Blomkvest", email: "albin@guttersplus.com", address_line1: "129 Powers Ferry Rd", is_active: true },
  { jnid: "jn_inactive", display_name: "Old Howell", email: "old@example.com", is_active: false },
];

test("JobNimbus filter uses case-insensitive wildcard clauses across name, email, phone and address", () => {
  const f = qc.jobNimbusContactFilter({ name: "Howell" });
  assert.ok(f && Array.isArray(f.should));
  assert.ok(f.should.some((c) => c.wildcard?.display_name === "*howell*"));
  const p = qc.jobNimbusContactFilter({ phone: "(678) 232-9072" });
  assert.deepEqual(
    p.should.map((c) => Object.keys(c.wildcard)[0]).sort(),
    ["home_phone", "mobile_phone", "work_phone"],
  );
  assert.equal(qc.jobNimbusContactFilter({ name: "a" }), null);
  assert.ok(!JSON.stringify(qc.jobNimbusContactFilter({ name: "ho*well" })).includes("ho*well"));
});

test("JobNimbus contacts map to records and drop the shop's own people and inactive contacts", () => {
  const shop = { emails: ["albin@guttersplus.com"], names: ["albin blomkvest"] };
  const kristi = qc.jobNimbusContactToRecord(JN_CONTACTS[0], shop);
  assert.equal(kristi.source, "jobnimbus");
  assert.equal(kristi.propertyId, null);
  assert.equal(kristi.phone, "6782329072");
  assert.equal(kristi.addressLine, "4600 Chartley Way");
  assert.equal(qc.jobNimbusContactToRecord(JN_CONTACTS[2], shop), null);
  assert.equal(qc.jobNimbusContactToRecord(JN_CONTACTS[3], shop), null);
});

test("merge keeps PlanitService records first and appends only new JobNimbus contacts", async () => {
  const pg = await freshDb();
  await seed(pg);
  const { shop, records } = await shopRecords(pg);
  const remote = JN_CONTACTS.map((c) => qc.jobNimbusContactToRecord(c, shop)).filter(Boolean);
  const merged = qc.mergeClientRecords(records, remote);
  const steve = merged.filter((r) => r.email === "stevehowell@bellsouth.net");
  assert.equal(steve.length, 1, "Steve is not duplicated");
  assert.equal(steve[0].propertyId, "p_steve", "the Property Record stays linked");
  assert.equal(steve[0].phone, "770-555-0101");
  const kristi = merged.find((r) => r.email === "kristi@example.com");
  assert.equal(kristi?.source, "jobnimbus");
  assert.ok(merged.findIndex((r) => r.source === "property") < merged.findIndex((r) => r.source === "jobnimbus"));
  await pg.close();
});

test("lookup calls JobNimbus only for Gutters Plus / Painting Plus with a key, and falls back on error or timeout", async () => {
  const jn = await import(join(root, "src/lib/housefile/jobnimbus.ts"));
  assert.equal(jn.isJobNimbusEnabledCompany(GP), true);
  assert.equal(jn.isJobNimbusEnabledCompany(OTHER), false);
  const pg = await freshDb();
  await seed(pg);
  const sql = tag(pg);
  const { shop } = await shopRecords(pg);

  // Other shops never call JobNimbus.
  let other = fakeJobNimbus(JN_CONTACTS);
  let matches = await qc.lookupQuoteClientMatches({
    sql, companyId: SHOP, shop, query: { name: "howell" },
    jobNimbus: { enabled: jn.isJobNimbusEnabledCompany(OTHER), apiKey: "k", fetchImpl: other.impl },
  });
  assert.equal(other.calls.length, 0);
  assert.ok(matches.every((m) => m.source !== "jobnimbus"));

  // No key: no call.
  other = fakeJobNimbus(JN_CONTACTS);
  await qc.lookupQuoteClientMatches({
    sql, companyId: SHOP, shop, query: { name: "howell" },
    jobNimbus: { enabled: true, apiKey: "", fetchImpl: other.impl },
  });
  assert.equal(other.calls.length, 0);

  // Enabled: JobNimbus matches are merged, owner excluded, request authorized.
  const ok = fakeJobNimbus(JN_CONTACTS);
  matches = await qc.lookupQuoteClientMatches({
    sql, companyId: SHOP, shop, query: { name: "howell" },
    jobNimbus: { enabled: true, apiKey: "secret-key", fetchImpl: ok.impl },
  });
  assert.equal(ok.calls.length, 1);
  assert.match(ok.calls[0].url, /^https:\/\/app\.jobnimbus\.com\/api1\/contacts\?/);
  assert.equal(ok.calls[0].init.headers.Authorization, "Bearer secret-key");
  assert.ok(matches.some((m) => m.source === "jobnimbus" && m.name === "Kristi Howell"));
  assert.ok(!matches.some((m) => m.email === "albin@guttersplus.com" || m.name === "Albin Blomkvest"));
  assert.equal(matches.filter((m) => m.email === "stevehowell@bellsouth.net").length, 1);

  // Error: DB matches still returned.
  const bad = fakeJobNimbus([], { status: 500 });
  matches = await qc.lookupQuoteClientMatches({
    sql, companyId: SHOP, shop, query: { name: "steve" },
    jobNimbus: { enabled: true, apiKey: "k", fetchImpl: bad.impl },
  });
  assert.equal(matches[0]?.propertyId, "p_steve");

  // Timeout: DB matches still returned quickly.
  const hung = fakeJobNimbus([], { hang: true });
  const t0 = Date.now();
  matches = await qc.lookupQuoteClientMatches({
    sql, companyId: SHOP, shop, query: { name: "steve" },
    jobNimbus: { enabled: true, apiKey: "k", fetchImpl: hung.impl, timeoutMs: 200 },
  });
  assert.ok(Date.now() - t0 < 2000, "timeout falls back promptly");
  assert.equal(matches[0]?.propertyId, "p_steve");
  await pg.close();
});

test("lookup endpoint gates JobNimbus with the Gutters Plus company check and the server key", async () => {
  const src = await readFile(join(root, "src/lib/housefile/server.ts"), "utf8");
  const start = src.indexOf("export const lookupQuoteClients");
  const body = src.slice(start, src.indexOf("export const getQuoteHouse", start));
  assert.match(body, /enabled: isJobNimbusEnabledCompany\(company\.id\)/);
  assert.match(body, /apiKey: process\.env\.JOBNIMBUS_API_KEY/);
});
