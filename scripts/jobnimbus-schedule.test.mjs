// JobNimbus schedule and assignee payload. No live JobNimbus calls.
import assert from "node:assert/strict";
import test from "node:test";
await import("./ts-resolve.mjs");
const jn = await import("../src/lib/housefile/jobnimbus.ts");

const base = {
  contactJnid: "c1",
  type: "gutter_cleaning",
  proposalTitle: "Gutters",
  property: { address_line: "9 Spring Dr SE", city: "Marietta", state: "GA", zip: "30060", homeowner_name: "Kathy", homeowner_email: null, homeowner_phone: null },
  items: [],
};

function wo(extra) {
  return { id: "w1", number: 5, assignee_email: "albin@guttersplus.com", start_date: "2026-12-31", end_date: "2026-12-31", notes: null, show_prices: true, ...extra };
}

test("start time is sent in Eastern time and end defaults to one hour later", () => {
  const p = jn.buildJobNimbusWorkOrderPayload({ ...base, workOrder: wo({ start_time: "10:00" }), ownerId: "4t4ri" });
  assert.equal(p.all_day, false);
  assert.equal(p.date_start, Date.UTC(2026, 11, 31, 15) / 1000);
  assert.equal(p.date_end, Date.UTC(2026, 11, 31, 16) / 1000);
  assert.deepEqual(p.owners, [{ id: "4t4ri" }]);
  assert.equal(p.all_day_start_date, undefined);
  assert.equal(p.all_day_end_date, undefined);
});

test("late start rolls the one-hour end to the next Eastern day", () => {
  const p = jn.buildJobNimbusWorkOrderPayload({ ...base, workOrder: wo({ start_time: "23:30" }) });
  assert.equal(p.date_start, Date.UTC(2027, 0, 1, 4, 30) / 1000);
  assert.equal(p.date_end, Date.UTC(2027, 0, 1, 5, 30) / 1000);
  assert.equal(p.owners, undefined);
});

test("explicit end time is kept", () => {
  const p = jn.buildJobNimbusWorkOrderPayload({ ...base, workOrder: wo({ start_time: "09:00", end_time: "11:30" }) });
  assert.equal(p.date_start, Date.UTC(2026, 11, 31, 14) / 1000);
  assert.equal(p.date_end, Date.UTC(2026, 11, 31, 16, 30) / 1000);
});

test("no start time sends an all-day span instead of a zero-length midnight event", () => {
  const p = jn.buildJobNimbusWorkOrderPayload({ ...base, workOrder: wo({}) });
  assert.equal(p.all_day, true);
  assert.equal(p.date_start, Date.UTC(2026, 11, 31, 5) / 1000);
  assert.equal(p.date_end, Date.UTC(2027, 0, 1, 5) / 1000);
  assert.ok(p.date_end > p.date_start);
  assert.ok(!("all_day_start_date" in p));
});

test("daylight saving: 10:00 AM Eastern in July is 14:00 UTC", () => {
  assert.equal(jn.easternDateTimeUnix("2026-07-15", "10:00"), Date.UTC(2026, 6, 15, 14) / 1000);
});

test("worker email matches an active JobNimbus user", async () => {
  const fetchImpl = async (url) => {
    assert.match(String(url), /\/account\/users$/);
    return new Response(JSON.stringify({ users: [
      { id: "old", email: "Albin@guttersplus.com", is_active: false },
      { id: "4t4ri", email: "albin@guttersplus.com", is_active: true },
    ] }), { status: 200 });
  };
  assert.equal(await jn.findJobNimbusUserIdByEmail(fetchImpl, "k", "ALBIN@guttersplus.com"), "4t4ri");
  assert.equal(await jn.findJobNimbusUserIdByEmail(fetchImpl, "k", "nobody@example.com"), null);
});
