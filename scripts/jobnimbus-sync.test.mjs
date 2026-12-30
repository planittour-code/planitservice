// JobNimbus work-order sync for Gutters Plus / Painting Plus (migration 0065).
// Every JobNimbus call is mocked: these tests never touch the live API.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
await import("./ts-resolve.mjs");
const jn = await import("../src/lib/housefile/jobnimbus.ts");
const { ensureWorkOrder } = await import("../src/lib/housefile/work-orders.ts");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const GP = jn.JOBNIMBUS_COMPANY_ID;
const KEY = "test-key-not-real";

function toSql(run) {
  const sql = async (strings, ...values) => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run(text, values);
  };
  sql.query = (text, params = []) => run(text, params);
  return sql;
}

async function freshDb({ skip0065 = false } = {}) {
  const pg = new PGlite({ parsers: { 20: Number, 1082: (v) => v }, extensions: { pg_trgm, unaccent } });
  await pg.waitReady;
  const dir = join(root, "migrations");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  for (const name of files) {
    if (skip0065 && name === "0065_work_order_jobnimbus.sql") continue;
    await pg.exec(await readFile(join(dir, name), "utf8"));
  }
  if (!skip0065) {
    // Idempotent: running 0065 twice must not fail.
    await pg.exec(await readFile(join(dir, "0065_work_order_jobnimbus.sql"), "utf8"));
  }
  const sql = toSql(async (text, params) => (await pg.query(text, params)).rows);
  const tx = (fn) => pg.transaction((t) => fn(toSql(async (text, params) => (await t.query(text, params)).rows)));
  return { pg, sql, tx };
}

let n = 0;
const HO = {
  name: "Igor Semenenko",
  email: "Igor@Example.org",
  phone: "678-555-0100",
  address: "100 Club House Dr",
};

async function seedCompany(sql, id, name) {
  await sql`insert into companies (id, user_id, name, slug, email, shop_paid_at) values (${id}, ${`user_${id}`}, ${name}, ${`slug_${id.slice(0, 8)}`}, ${`office@${id.slice(0, 8)}.example`}, now())`;
}

async function seedWorkOrder(sql, companyId, { title = "Gutters — Clean", items, wo = {} } = {}) {
  const propertyId = `prop_${(n += 1)}`;
  await sql`
    insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_phone)
    values (${propertyId}, ${companyId}, ${`tok_${propertyId}`}, ${`inv_${propertyId}`}, ${HO.address}, ${"Marietta"}, ${"GA"}, ${"30067"}, ${HO.name}, ${HO.email}, ${HO.phone})
  `;
  const proposalId = `pr_${(n += 1)}`;
  await sql`
    insert into proposals (id, company_id, property_id, share_token, title, status, accepted_at)
    values (${proposalId}, ${companyId}, ${propertyId}, ${`share_${proposalId}`}, ${title}, ${"accepted"}, now())
  `;
  const lines = items ?? [
    { name: "Clean Gutters and Downspouts", description: "Full clean", qty: 3, unit_price: 345, color: null, sku: null },
  ];
  let i = 0;
  for (const it of lines) {
    i += 1;
    await sql`
      insert into proposal_items (id, proposal_id, sort_order, name, description, qty, unit, unit_price, included, color, sku)
      values (${`${proposalId}_${i}`}, ${proposalId}, ${i}, ${it.name}, ${it.description ?? null}, ${it.qty}, ${"ea"}, ${it.unit_price}, true, ${it.color ?? null}, ${it.sku ?? null})
    `;
  }
  const made = await ensureWorkOrder(sql, proposalId, "test");
  const id = made.workOrder.id;
  await sql`
    update work_orders set
      assignee_email = ${wo.assignee_email ?? "crew@example.com"},
      start_date = ${wo.start_date ?? null}::date,
      end_date = ${wo.end_date ?? null}::date,
      notes = ${wo.notes ?? null},
      show_prices = ${wo.show_prices ?? true}
    where id = ${id}
  `;
  return { id, proposalId, propertyId, number: made.workOrder.number };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/**
 * Mock JobNimbus. Records every request; routes by method + path.
 * contacts / workorders: arrays returned by the respective searches, matched
 * loosely by which filter field the request used.
 */
const SAMPLE_PRODUCTS = [
  { jnid: "b7ha", name: "Gutter Cleaning", item_type: "material", uom: "Items", is_active: true },
  { jnid: "1eztvx", name: "Gutters and Downspouts", item_type: "material", uom: "Items", is_active: true },
  { jnid: "lhex7udrkl9pl40nzlb7xga", name: "Gutter Repair", item_type: "material", uom: "Items", is_active: true },
  { jnid: "ks593x6w99gfgjbp6fdce04", name: "Caulk and Paint Fascia", item_type: "material", uom: "Items", is_active: true },
  { jnid: "l1xhbsgsr6ibt0mzl8qumxk", name: "Paint", item_type: "material", uom: "Items", is_active: true },
  { jnid: "mm9e6vlm525q6nq5ifnr1j", name: "additional work", item_type: "material", uom: "Items", is_active: true },
];

function mockJobNimbus({ emailHits = [], addressHits = [], externalHits = [], failCreate = null, products = SAMPLE_PRODUCTS } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    const filterRaw = u.searchParams.get("filter");
    const filter = filterRaw ? JSON.parse(filterRaw) : null;
    calls.push({ method, path: u.pathname, filter, body, auth: init.headers?.Authorization });
    assert.ok(u.origin === "https://app.jobnimbus.com", "unexpected host");
    if (method === "GET" && u.pathname === "/api1/contacts") {
      const field = Object.keys(filter.must[0].term)[0];
      return json({ count: 0, results: field === "email" ? emailHits : addressHits });
    }
    if (method === "POST" && u.pathname === "/api1/contacts") {
      return json({ jnid: "contact_new", ...body });
    }
    if (method === "GET" && u.pathname === "/api1/v2/products") {
      const from = Number(u.searchParams.get("from") ?? 0);
      const size = Number(u.searchParams.get("size") ?? 100);
      return json({ count: products.length, results: products.slice(from, from + size) });
    }
    if (method === "GET" && u.pathname === "/api1/v2/workorders") {
      return json({ count: externalHits.length, results: externalHits });
    }
    if (method === "POST" && u.pathname === "/api1/v2/workorders") {
      if (failCreate) return new Response(failCreate.body ?? "bad", { status: failCreate.status });
      return json({ jnid: "wo_jn_1", number: "22601", ...body });
    }
    throw new Error(`unexpected ${method} ${u.pathname}`);
  };
  const posts = (path) => calls.filter((c) => c.method === "POST" && c.path === path);
  return { calls, fetchImpl, posts };
}

test("gating: only Gutters Plus / Painting Plus company id is enabled", () => {
  assert.equal(GP, "3782fad3-6814-41b2-a43f-3f92290e1264");
  assert.equal(jn.isJobNimbusEnabledCompany(GP), true);
  for (const other of ["co_other", "", null, undefined, GP.toUpperCase(), `${GP} `, "gutters-plus", "painting-plus"]) {
    assert.equal(jn.isJobNimbusEnabledCompany(other), false, String(other));
  }
});

test("gating: another company is rejected server-side and nothing JobNimbus is returned to its UI", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, "co_other", "Other Roofing");
  const wo = await seedWorkOrder(sql, "co_other");
  const mock = mockJobNimbus();
  await assert.rejects(
    tx((t) => jn.syncWorkOrderToJobNimbus(t, "co_other", wo.id, "test", { apiKey: KEY, fetchImpl: mock.fetchImpl })),
    /only available for Gutters Plus/,
  );
  assert.equal(mock.calls.length, 0);
  const info = await jn.jobNimbusPanelInfo(sql, "co_other", { id: wo.id, proposal_id: wo.proposalId }, []);
  assert.deepEqual(info, {
    jobNimbusEnabled: false,
    jobNimbusReady: false,
    jobNimbus: null,
    jobNimbusDefaultType: "gutter_cleaning",
  });
});

test("missing JOBNIMBUS_API_KEY returns a clear error and calls nothing", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP);
  const mock = mockJobNimbus();
  const saved = process.env.JOBNIMBUS_API_KEY;
  delete process.env.JOBNIMBUS_API_KEY;
  try {
    await assert.rejects(
      tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { fetchImpl: mock.fetchImpl })),
      (err) => err.message === jn.JOBNIMBUS_NOT_CONFIGURED,
    );
    await assert.rejects(
      tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: "   ", fetchImpl: mock.fetchImpl })),
      /not configured/,
    );
  } finally {
    if (saved !== undefined) process.env.JOBNIMBUS_API_KEY = saved;
  }
  assert.equal(mock.calls.length, 0);
});

test("contact found by email: no contact created; WO created, stored, and logged", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP, {
    title: "Gutters — Gutter Cleaning Maintenance Plan",
    wo: { start_date: "2026-12-27", end_date: "2026-12-28", notes: "Gate code 1234" },
  });
  const mock = mockJobNimbus({ emailHits: [{ jnid: "contact_email", email: "igor@example.org", is_active: true }] });
  const r = await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "albin@example.com", { apiKey: KEY, fetchImpl: mock.fetchImpl }));
  assert.equal(r.alreadySynced, false);
  assert.equal(r.jobNimbus.work_order_id, "wo_jn_1");
  assert.equal(r.jobNimbus.number, "22601");
  assert.equal(r.jobNimbus.contact_id, "contact_email");
  assert.ok(r.jobNimbus.synced_at);
  assert.equal(mock.posts("/api1/contacts").length, 0);
  const created = mock.posts("/api1/v2/workorders");
  assert.equal(created.length, 1);
  assert.deepEqual(created[0].body.related, [{ id: "contact_email" }]);
  assert.equal(created[0].body.external_id, wo.id);
  for (const c of mock.calls) assert.equal(c.auth, `Bearer ${KEY}`);
  // Email lookup happens before any address lookup.
  const contactGets = mock.calls.filter((c) => c.method === "GET" && c.path === "/api1/contacts");
  assert.ok(Object.keys(contactGets[0].filter.must[0].term).includes("email"));

  const row = (await sql`select jobnimbus_work_order_id, jobnimbus_number from work_orders where id = ${wo.id}`)[0];
  assert.equal(row.jobnimbus_work_order_id, "wo_jn_1");
  const events = await sql`select kind, detail, actor from work_order_events where work_order_id = ${wo.id} and kind = 'jobnimbus'`;
  assert.equal(events.length, 1);
  assert.equal(events[0].detail, "Sent to JobNimbus (WO #22601)");

  const info = await jn.jobNimbusPanelInfo(sql, GP, { id: wo.id, proposal_id: wo.proposalId }, []);
  assert.equal(info.jobNimbusEnabled, true);
  assert.equal(info.jobNimbusReady, true);
  assert.equal(info.jobNimbus.number, "22601");
  assert.equal(info.jobNimbusDefaultType, "gutter_cleaning");
});

test("contact lookup falls back to address, then creates the contact if missing", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const a = await seedWorkOrder(sql, GP);
  const byAddress = mockJobNimbus({ emailHits: [], addressHits: [{ jnid: "contact_addr", address_line1: HO.address, is_active: true }] });
  const r1 = await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, a.id, "test", { apiKey: KEY, fetchImpl: byAddress.fetchImpl }));
  assert.equal(r1.jobNimbus.contact_id, "contact_addr");
  assert.equal(byAddress.posts("/api1/contacts").length, 0);
  const fields = byAddress.calls
    .filter((c) => c.method === "GET" && c.path === "/api1/contacts")
    .map((c) => Object.keys(c.filter.must[0].term)[0]);
  assert.deepEqual(fields, ["email", "email", "address_line1"]);

  const b = await seedWorkOrder(sql, GP);
  const missing = mockJobNimbus({ emailHits: [], addressHits: [] });
  const r2 = await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, b.id, "test", { apiKey: KEY, fetchImpl: missing.fetchImpl }));
  assert.equal(r2.jobNimbus.contact_id, "contact_new");
  const contactPosts = missing.posts("/api1/contacts");
  assert.equal(contactPosts.length, 1);
  assert.deepEqual(contactPosts[0].body, {
    first_name: "Igor",
    last_name: "Semenenko",
    display_name: "Igor Semenenko",
    address_line1: HO.address,
    city: "Marietta",
    state_text: "GA",
    zip: "30067",
    record_type_name: "Customer",
    source_name: "Gutters Plus Website",
    location: { id: 1 },
    email: HO.email,
    mobile_phone: HO.phone,
  });
  assert.deepEqual(missing.posts("/api1/v2/workorders")[0].body.related, [{ id: "contact_new" }]);
});

test("idempotent: already synced in DB returns stored link without calling JobNimbus", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP);
  const first = mockJobNimbus({ emailHits: [{ jnid: "c1", email: "igor@example.org" }] });
  await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: KEY, fetchImpl: first.fetchImpl }));
  const second = mockJobNimbus();
  const r = await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: KEY, fetchImpl: second.fetchImpl }));
  assert.equal(r.alreadySynced, true);
  assert.equal(r.jobNimbus.work_order_id, "wo_jn_1");
  assert.equal(second.calls.length, 0);
  assert.equal(first.posts("/api1/v2/workorders").length, 1);
});

test("idempotent: existing external_id in JobNimbus is linked, not duplicated", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP);
  const mock = mockJobNimbus({ externalHits: [{ jnid: "wo_existing", number: "21000", external_id: wo.id }] });
  const r = await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: KEY, fetchImpl: mock.fetchImpl }));
  assert.equal(r.alreadySynced, true);
  assert.equal(r.jobNimbus.work_order_id, "wo_existing");
  assert.equal(r.jobNimbus.number, "21000");
  assert.equal(mock.posts("/api1/v2/workorders").length, 0);
  assert.equal(mock.posts("/api1/contacts").length, 0);
  const ext = mock.calls.find((c) => c.method === "GET" && c.path === "/api1/v2/workorders");
  assert.deepEqual(ext.filter, { must: [{ term: { external_id: wo.id } }] });
  const events = await sql`select detail from work_order_events where work_order_id = ${wo.id} and kind = 'jobnimbus'`;
  assert.equal(events[0].detail, "Linked to existing JobNimbus work order (WO #21000)");
});

test("a JobNimbus error is reported cleanly and nothing is stored", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP);
  const mock = mockJobNimbus({ failCreate: { status: 401, body: "unauthorized" } });
  await assert.rejects(
    tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: KEY, fetchImpl: mock.fetchImpl })),
    /rejected the API key/,
  );
  const stored = await jn.readJobNimbusState(sql, GP, wo.id);
  assert.equal(stored.state, null);
});

test("another company's work order id cannot be synced through the enabled company", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  await seedCompany(sql, "co_other2", "Other");
  const other = await seedWorkOrder(sql, "co_other2");
  const mock = mockJobNimbus();
  await assert.rejects(
    tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, other.id, "test", { apiKey: KEY, fetchImpl: mock.fetchImpl })),
    /Work order not found/,
  );
  assert.equal(mock.calls.length, 0);
});

test("payload: items respect show_prices, dates, notes, and workflow type", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const items = [
    { name: "Clean Gutters and Downspouts", description: "Full clean", qty: 3, unit_price: 345, color: "White", sku: "GC-3" },
    { name: "Underground Drains check", description: null, qty: 1, unit_price: 0 },
  ];
  const shown = await seedWorkOrder(sql, GP, {
    items,
    wo: { start_date: "2026-12-27", end_date: "2026-12-28", notes: "Use side gate", show_prices: true },
  });
  const m1 = mockJobNimbus({ emailHits: [{ jnid: "c1", email: "igor@example.org" }] });
  await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, shown.id, "test", { apiKey: KEY, fetchImpl: m1.fetchImpl }));
  const p1 = m1.posts("/api1/v2/workorders")[0].body;
  assert.deepEqual(p1.location, { id: 1 });
  assert.equal(p1.record_type, 10);
  assert.equal(p1.status, 40);
  assert.equal(p1.type, "workorder");
  assert.equal(p1.all_day, true);
  assert.equal(p1.all_day_start_date, undefined);
  assert.equal(p1.all_day_end_date, undefined);
  assert.ok(!("all_day_start_date" in p1) && !("all_day_end_date" in p1));
  // Midnight America/New_York (EST, UTC-5) on 12/27/2026 = 05:00 UTC.
  assert.equal(p1.date_start, Date.UTC(2026, 11, 27, 5) / 1000);
  // No start time: all-day through the end date, ending at the next midnight.
  assert.equal(p1.date_end, Date.UTC(2026, 11, 29, 5) / 1000);
  assert.deepEqual(p1.items[0], {
    jnid: "b7ha",
    name: "Gutter Cleaning",
    cost: 0,
    description: "Clean Gutters and Downspouts\nFull clean",
    quantity: 3,
    price: 345,
    amount: 1035,
    uom: "Items",
    item_type: "material",
    color: "White",
    sku: "GC-3",
    photos: [],
  });
  assert.equal(p1.items[1].amount, 0);
  assert.match(p1.internal_note, new RegExp(`PlanitService WO-${String(shown.number).padStart(4, "0")}`));
  assert.match(p1.internal_note, /Proposal: Gutters — Clean/);
  assert.match(p1.internal_note, /Assigned worker: crew@example\.com/);
  assert.match(p1.internal_note, /Notes: Use side gate/);
  assert.match(p1.internal_note, /100 Club House Dr, Marietta, GA 30067/);

  const hidden = await seedWorkOrder(sql, GP, { items, wo: { show_prices: false } });
  const m2 = mockJobNimbus({ emailHits: [{ jnid: "c1", email: "igor@example.org" }] });
  await tx((t) =>
    jn.syncWorkOrderToJobNimbus(t, GP, hidden.id, "test", { apiKey: KEY, fetchImpl: m2.fetchImpl, type: "inspection" }),
  );
  const p2 = m2.posts("/api1/v2/workorders")[0].body;
  assert.equal(p2.items[0].price, 0);
  assert.equal(p2.items[0].amount, 0);
  assert.equal(p2.items[0].quantity, 3);
  assert.equal(p2.record_type, 19);
  assert.equal(p2.status, 58);
  assert.equal(p2.all_day, undefined);
  assert.equal(p2.date_start, undefined);
});

test("default work-order type from proposal title and items", () => {
  assert.equal(jn.defaultJobNimbusWorkOrderType("Gutters — Gutter Cleaning Maintenance Plan"), "gutter_cleaning");
  assert.equal(jn.defaultJobNimbusWorkOrderType("Gutters"), "gutter_cleaning");
  assert.equal(jn.defaultJobNimbusWorkOrderType("Seamless gutter installation"), "gutter_install");
  assert.equal(jn.defaultJobNimbusWorkOrderType("Gutters", ["Install 6in seamless gutter"]), "gutter_install");
  assert.equal(jn.defaultJobNimbusWorkOrderType("Fascia board repair"), "gutter_carpentry");
  assert.equal(jn.defaultJobNimbusWorkOrderType("Exterior painting"), "gutter_carpentry");
  assert.equal(jn.defaultJobNimbusWorkOrderType("Roof inspection"), "inspection");
  assert.equal(jn.defaultJobNimbusWorkOrderType(null), "gutter_cleaning");
  assert.deepEqual(
    jn.JOBNIMBUS_WORK_ORDER_TYPES.map((t) => [jn.JOBNIMBUS_TYPE_INFO[t].record_type, jn.JOBNIMBUS_TYPE_INFO[t].status]),
    [
      [10, 40],
      [11, 44],
      [20, 59],
      [19, 58],
    ],
  );
});

test("dates: Eastern midnight handles daylight saving time", () => {
  assert.equal(jn.easternMidnightUnix("2026-07-04"), Date.UTC(2026, 6, 4, 4) / 1000);
  assert.equal(jn.easternMidnightUnix("2026-12-27"), Date.UTC(2026, 11, 27, 5) / 1000);
  assert.equal(jn.toJobNimbusDay("2026-01-05"), "01/05/2026");
});

test("before migration 0065: reads degrade and sending is refused before any JobNimbus call", async () => {
  const { sql, tx } = await freshDb({ skip0065: true });
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP);
  const info = await jn.jobNimbusPanelInfo(sql, GP, { id: wo.id, proposal_id: wo.proposalId }, []);
  assert.equal(info.jobNimbusEnabled, true);
  assert.equal(info.jobNimbusReady, false);
  assert.equal(info.jobNimbus, null);
  const mock = mockJobNimbus();
  await assert.rejects(
    tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: KEY, fetchImpl: mock.fetchImpl })),
    /0065/,
  );
  assert.equal(mock.calls.length, 0);
});

test("UI and server gate JobNimbus to the enabled company", async () => {
  const panel = await readFile(join(root, "src/components/work-order-panel.tsx"), "utf8");
  assert.match(panel, /bundle!\.jobNimbusEnabled \?/);
  assert.match(panel, /if \(!info\.jobNimbusEnabled\) return null;/);
  assert.match(panel, /Send to JobNimbus/);
  const server = await readFile(join(root, "src/lib/housefile/server.ts"), "utf8");
  assert.match(server, /export const sendWorkOrderToJobNimbus/);
  assert.doesNotMatch(panel, /JOBNIMBUS_API_KEY/);
  const mod = await readFile(join(root, "src/lib/housefile/jobnimbus.ts"), "utf8");
  assert.match(mod, /isJobNimbusEnabledCompany\(companyId\)/);
});

/** Wrap a sql runner so `date` columns come back as JS Date objects, like raw node-postgres / PGLite. */
function withPgDateObjects(sql) {
  const conv = (rows) =>
    rows.map((row) => {
      if (!row || typeof row !== "object") return row;
      const out = { ...row };
      for (const k of ["start_date", "end_date"]) {
        if (typeof out[k] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(out[k])) out[k] = new Date(`${out[k]}T00:00:00.000Z`);
      }
      return out;
    });
  const wrapped = async (strings, ...values) => conv(await sql(strings, ...values));
  wrapped.query = async (text, params = []) => conv(await sql.query(text, params));
  return wrapped;
}

test("regression: Postgres Date objects for start_date/end_date serialize to valid JobNimbus dates", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP, { wo: { start_date: "2026-12-22", end_date: "2026-12-22" } });
  const mock = mockJobNimbus({ emailHits: [{ jnid: "contact_email", email: "igor@example.org", is_active: true }] });
  await tx((t) =>
    jn.syncWorkOrderToJobNimbus(withPgDateObjects(t), GP, wo.id, "test", { apiKey: KEY, fetchImpl: mock.fetchImpl }),
  );
  const created = mock.posts("/api1/v2/workorders");
  assert.equal(created.length, 1);
  const body = created[0].body;
  assert.equal(body.type, "workorder");
  assert.equal(body.all_day, true);
  assert.equal(body.all_day_start_date, undefined);
  assert.equal(body.all_day_end_date, undefined);
  assert.ok(!("all_day_start_date" in body) && !("all_day_end_date" in body));
  assert.ok(Number.isFinite(body.date_start), `date_start finite, got ${body.date_start}`);
  assert.ok(Number.isFinite(body.date_end), `date_end finite, got ${body.date_end}`);
  assert.equal(body.date_start, Date.UTC(2026, 11, 22, 5) / 1000);
  assert.doesNotMatch(JSON.stringify(body), /undefined/);
});

test("payload builder accepts Date objects and drops malformed date strings", () => {
  const base = {
    contactJnid: "c1",
    type: "gutter_cleaning",
    proposalTitle: "Gutters",
    property: { address_line: "1 Main", city: "Marietta", state: "GA", zip: "30067", homeowner_name: "A", homeowner_email: null, homeowner_phone: null },
    items: [],
  };
  const p = jn.buildJobNimbusWorkOrderPayload({
    ...base,
    workOrder: { id: "w1", number: 1, assignee_email: null, start_date: new Date("2026-12-22T00:00:00.000Z"), end_date: new Date("2026-12-23T00:00:00.000Z"), notes: null, show_prices: true },
  });
  assert.equal(p.type, "workorder");
  assert.equal(p.all_day, true);
  assert.equal(p.date_start, Date.UTC(2026, 11, 22, 5) / 1000);
  assert.equal(p.date_end, Date.UTC(2026, 11, 24, 5) / 1000);
  assert.equal(p.all_day_start_date, undefined);
  assert.equal(p.all_day_end_date, undefined);
  const bad = jn.buildJobNimbusWorkOrderPayload({
    ...base,
    workOrder: { id: "w1", number: 1, assignee_email: null, start_date: "Tue Dec 22", end_date: null, notes: null, show_prices: true },
  });
  assert.equal(bad.all_day, undefined);
  assert.equal(bad.all_day_start_date, undefined);
  assert.equal(jn.isoDateDay(new Date("invalid")), null);
  assert.equal(jn.isoDateDay("2026-12-22T05:00:00Z"), "2026-12-22");
});

test("a leading 'Bearer ' prefix on the API key is stripped", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP);
  const mock = mockJobNimbus({ emailHits: [{ jnid: "contact_email", email: "igor@example.org", is_active: true }] });
  await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: `Bearer ${KEY}`, fetchImpl: mock.fetchImpl }));
  assert.ok(mock.calls.length > 0);
  for (const c of mock.calls) assert.equal(c.auth, `Bearer ${KEY}`);
});

test("403 is reported as denied access with detail, not as a bad key", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP);
  const mock = mockJobNimbus({ failCreate: { status: 403, body: "not permitted" } });
  await assert.rejects(
    tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: KEY, fetchImpl: mock.fetchImpl })),
    (e) => /denied access \(403\)/.test(e.message) && !/rejected the API key/.test(e.message),
  );
});

const CATALOG = SAMPLE_PRODUCTS;

test("catalog match: 'Clean Gutters and Downspouts' maps to 'Gutter Cleaning' (b7ha)", () => {
  const m = jn.matchJobNimbusProduct("Clean Gutters and Downspouts", CATALOG);
  assert.equal(m.jnid, "b7ha");
  assert.equal(jn.matchJobNimbusProduct("gutter repair", CATALOG).jnid, "lhex7udrkl9pl40nzlb7xga");
  assert.equal(jn.matchJobNimbusProduct("Repair gutters", CATALOG).jnid, "lhex7udrkl9pl40nzlb7xga");
  assert.equal(jn.matchJobNimbusProduct("Special Chimney Cap Seal", CATALOG).jnid, "mm9e6vlm525q6nq5ifnr1j");
  assert.equal(jn.matchJobNimbusProduct("anything", []), null);
  // Inactive products are ignored.
  assert.equal(jn.matchJobNimbusProduct("Gutter Repair", [{ ...CATALOG[2], is_active: false }, CATALOG[5]]).jnid, "mm9e6vlm525q6nq5ifnr1j");
});

test("catalog products are paginated and inactive/id-less products are dropped", async () => {
  const all = Array.from({ length: 150 }, (_, i) => ({ jnid: `p${i}`, name: `Product ${i}`, is_active: true }));
  all[3] = { jnid: "p3", name: "Old", is_active: false };
  all[4] = { name: "No id", is_active: true };
  const calls = [];
  const fetchImpl = async (url) => {
    const u = new URL(url);
    calls.push(u.search);
    const from = Number(u.searchParams.get("from"));
    const size = Number(u.searchParams.get("size"));
    return json({ count: all.length, results: all.slice(from, from + size) });
  };
  const list = await jn.listJobNimbusProducts(KEY, fetchImpl);
  assert.equal(list.length, 148);
  assert.deepEqual(calls, ["?size=100&from=0", "?size=100&from=100"]);
  assert.ok(!list.some((p) => p.jnid === "p3" || p.name === "No id"));
});

test("sync: line items carry the catalog product jnid and keep the PlanitService title in description", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const items = [
    { name: "Clean Gutters and Downspouts", description: "Full clean", qty: 3, unit_price: 345 },
    { name: "Special Chimney Cap Seal", description: null, qty: 1, unit_price: 75 },
    { name: "Gutter Repair", description: "Fix corner", qty: 1, unit_price: 120 },
  ];
  const wo = await seedWorkOrder(sql, GP, { items });
  const mock = mockJobNimbus({ emailHits: [{ jnid: "c1", email: "igor@example.org" }] });
  await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: KEY, fetchImpl: mock.fetchImpl }));
  assert.ok(mock.calls.some((c) => c.method === "GET" && c.path === "/api1/v2/products"));
  const sent = mock.posts("/api1/v2/workorders")[0].body.items;
  assert.equal(sent.length, 3);

  assert.equal(sent[0].jnid, "b7ha");
  assert.equal(sent[0].name, "Gutter Cleaning");
  assert.equal(sent[0].cost, 0);
  assert.equal(sent[0].item_type, "material");
  assert.equal(sent[0].uom, "Items");
  assert.equal(sent[0].description, "Clean Gutters and Downspouts\nFull clean");
  assert.equal(sent[0].quantity, 3);
  assert.equal(sent[0].price, 345);
  assert.equal(sent[0].amount, 1035);

  assert.equal(sent[1].jnid, "mm9e6vlm525q6nq5ifnr1j");
  assert.equal(sent[1].name, "additional work");
  assert.equal(sent[1].cost, 0);
  assert.equal(sent[1].description, "Special Chimney Cap Seal");

  assert.equal(sent[2].jnid, "lhex7udrkl9pl40nzlb7xga");
  assert.equal(sent[2].name, "Gutter Repair");
  assert.equal(sent[2].description, "Fix corner");
  for (const it of sent) assert.ok(it.jnid, "every line item references a catalog product");
});

test("payload builder without products keeps the previous item shape", () => {
  const mapped = jn.mapJobNimbusItems([{ name: "Clean Gutters and Downspouts", description: null, qty: 1, unit_price: 10 }], true);
  assert.equal(mapped[0].jnid, undefined);
  assert.equal(mapped[0].name, "Clean Gutters and Downspouts");
});

test("send maps the worker email to JobNimbus owners and sends the start time", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const wo = await seedWorkOrder(sql, GP, {
    wo: { assignee_email: "albin@guttersplus.com", start_date: "2026-12-31", end_date: "2026-12-31" },
  });
  await sql`update work_orders set start_time = ${'10:00'}, end_time = ${'11:00'} where id = ${wo.id}`;
  const posts = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    if (method === "GET" && u.pathname === "/api1/account/users") {
      return json({ users: [{ id: "4t4ri", email: "albin@guttersplus.com", is_active: true }] });
    }
    if (method === "GET" && u.pathname === "/api1/contacts") return json({ count: 1, results: [{ jnid: "c1", email: "Igor@Example.org" }] });
    if (method === "GET" && u.pathname === "/api1/v2/products") return json({ count: 0, results: [] });
    if (method === "GET" && u.pathname === "/api1/v2/workorders") return json({ count: 0, results: [] });
    if (method === "POST" && u.pathname === "/api1/v2/workorders") {
      posts.push(body);
      return json({ jnid: "wo_new", number: "22999" });
    }
    throw new Error(`unexpected ${method} ${u.pathname}`);
  };
  const result = await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, wo.id, "test", { apiKey: KEY, fetchImpl }));
  assert.equal(result.alreadySynced, false);
  assert.equal(result.assigneeNote ?? null, null);
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].owners, [{ id: "4t4ri" }]);
  assert.equal(posts[0].all_day, false);
  assert.equal(posts[0].date_start, Date.UTC(2026, 11, 31, 15) / 1000);
  assert.equal(posts[0].date_end, Date.UTC(2026, 11, 31, 16) / 1000);
});

test("unmatched worker still sends, and a rejected owners field is retried without it", async () => {
  const { sql, tx } = await freshDb();
  await seedCompany(sql, GP, "Gutters Plus");
  const unmatched = await seedWorkOrder(sql, GP, {
    wo: { assignee_email: "nobody@example.com", start_date: "2026-12-31", end_date: "2026-12-31" },
  });
  const posts = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    if (method === "GET" && u.pathname === "/api1/account/users") {
      return json({ users: [{ id: "4t4ri", email: "albin@guttersplus.com", is_active: true }] });
    }
    if (method === "GET" && u.pathname === "/api1/contacts") return json({ count: 1, results: [{ jnid: "c1" }] });
    if (method === "GET" && u.pathname === "/api1/v2/products") return json({ count: 0, results: [] });
    if (method === "GET" && u.pathname === "/api1/v2/workorders") return json({ count: 0, results: [] });
    if (method === "POST" && u.pathname === "/api1/contacts") return json({ jnid: "c_new" });
    if (method === "POST" && u.pathname === "/api1/v2/workorders") {
      posts.push(body);
      return json({ jnid: "wo_unmatched", number: "22998" });
    }
    throw new Error(`unexpected ${method} ${u.pathname}`);
  };
  const result = await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, unmatched.id, "test", { apiKey: KEY, fetchImpl }));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].owners, undefined);
  assert.match(result.assigneeNote ?? "", /not matched/);

  const rejected = await seedWorkOrder(sql, GP, {
    wo: { assignee_email: "albin@guttersplus.com", start_date: "2026-12-31", end_date: "2026-12-31" },
  });
  const attempts = [];
  const rejectOwners = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    if (method === "GET" && u.pathname === "/api1/account/users") {
      return json({ users: [{ id: "4t4ri", email: "albin@guttersplus.com", is_active: true }] });
    }
    if (method === "GET" && u.pathname === "/api1/contacts") return json({ count: 1, results: [{ jnid: "c1" }] });
    if (method === "GET" && u.pathname === "/api1/v2/products") return json({ count: 0, results: [] });
    if (method === "GET" && u.pathname === "/api1/v2/workorders") return json({ count: 0, results: [] });
    if (method === "POST" && u.pathname === "/api1/contacts") return json({ jnid: "c_new" });
    if (method === "POST" && u.pathname === "/api1/v2/workorders") {
      attempts.push(body);
      if (body.owners) return new Response("owners invalid", { status: 400 });
      return json({ jnid: "wo_retry", number: "22997" });
    }
    throw new Error(`unexpected ${method} ${u.pathname}`);
  };
  const retried = await tx((t) => jn.syncWorkOrderToJobNimbus(t, GP, rejected.id, "test", { apiKey: KEY, fetchImpl: rejectOwners }));
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[0].owners, [{ id: "4t4ri" }]);
  assert.equal(attempts[1].owners, undefined);
  assert.match(retried.assigneeNote ?? "", /did not accept the assignee/);
  assert.equal(retried.jobNimbus.number, "22997");
});
