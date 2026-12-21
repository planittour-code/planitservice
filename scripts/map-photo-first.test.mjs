// Address map saved as the first Property Record photo, against PGLite with every migration.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import "./ts-resolve.mjs";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { unaccent } from "@electric-sql/pglite/contrib/unaccent";
const {
  ensureMapPhotoFirst,
  heroPhoto,
  isMapPhoto,
  MAP_PHOTO_CATEGORY,
  sortPhotosMapFirst,
} = await import("../src/lib/housefile/map-photo.ts");
const { aerialUrl } = await import("../src/lib/housefile/geocode.ts");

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

let n = 0;
async function seedProperty(sql) {
  const co = `co_map_${(n += 1)}`;
  await sql`insert into companies (id, user_id, name, slug, email) values (${co}, ${`user_${co}`}, ${"Gutters Plus"}, ${co}, ${`office@${co}.example`})`;
  const id = `prop_map_${n}`;
  await sql`
    insert into properties (id, company_id, share_token, invite_token, address_line, city, state, zip, homeowner_name, homeowner_email)
    values (${id}, ${co}, ${`tok_${id}`}, ${`inv_${id}`}, ${"129 Powers Ferry Rd"}, ${"Marietta"}, ${"GA"}, ${"30067"}, ${"Pat"}, ${"pat@example.com"})
  `;
  return id;
}

// Same insert the add-photo server functions run, with distinct timestamps.
async function addUserPhoto(sql, propertyId, label, category = "exterior") {
  await sql`
    insert into property_photos (id, property_id, src, caption, category, uploaded_by, created_at)
    values (${`ph_${label}_${propertyId}`}, ${propertyId}, ${`data:image/jpeg;base64,${label}`}, ${label}, ${category}, ${"contractor"},
      ${new Date(Date.UTC(2026, 11, 21, 12, n, label.length)).toISOString()})
  `;
  n += 1;
}

// Same ordering loadHouse uses for the Property Record photo gallery.
async function gallery(sql, propertyId) {
  return sql`
    select * from property_photos where property_id = ${propertyId}
    order by case when category = ${MAP_PHOTO_CATEGORY} then 0 else 1 end, created_at desc
  `;
}

const located = async () => ({ lat: 33.9304, lng: -84.4733 });
const notLocated = async () => ({});

test("(a) first user photo on an address with a map saves the map, and it lists first", async () => {
  const sql = await freshDb();
  const id = await seedProperty(sql);
  await addUserPhoto(sql, id, "front");
  assert.equal(await ensureMapPhotoFirst(sql, id, located), "saved");
  const photos = await gallery(sql, id);
  assert.equal(photos.length, 2);
  assert.ok(isMapPhoto(photos[0]));
  assert.equal(photos[0].src, aerialUrl(33.9304, -84.4733));
  assert.equal(photos[0].caption, "Address map");
  assert.equal(photos[1].caption, "front");
});

test("(b) a second user photo does not duplicate the map image", async () => {
  const sql = await freshDb();
  const id = await seedProperty(sql);
  await addUserPhoto(sql, id, "front");
  await ensureMapPhotoFirst(sql, id, located);
  await addUserPhoto(sql, id, "backyard", "general");
  assert.equal(await ensureMapPhotoFirst(sql, id, located), "exists");
  await addUserPhoto(sql, id, "roof", "roof");
  assert.equal(await ensureMapPhotoFirst(sql, id, located), "exists");
  const photos = await gallery(sql, id);
  assert.equal(photos.filter(isMapPhoto).length, 1);
  assert.equal(photos.length, 4);
  assert.ok(isMapPhoto(photos[0]));
});

test("(c) no map/coordinates for the address: adding a user photo still succeeds", async () => {
  const sql = await freshDb();
  const id = await seedProperty(sql);
  await addUserPhoto(sql, id, "front");
  assert.equal(await ensureMapPhotoFirst(sql, id, notLocated), "no-map");
  const failing = async () => {
    throw new Error("geocoder down");
  };
  assert.equal(await ensureMapPhotoFirst(sql, id, failing), "error");
  await addUserPhoto(sql, id, "side", "general");
  const photos = await gallery(sql, id);
  assert.equal(photos.length, 2);
  assert.equal(photos.filter(isMapPhoto).length, 0);
});

test("(d) the map image stays first even when user photos are newer or exterior", async () => {
  const sql = await freshDb();
  const id = await seedProperty(sql);
  await addUserPhoto(sql, id, "older", "general");
  await ensureMapPhotoFirst(sql, id, located);
  // Newer uploads after the map was saved, including exterior ones.
  await sql`
    insert into property_photos (id, property_id, src, caption, category, uploaded_by, created_at)
    values (${`ph_future_${id}`}, ${id}, ${"data:image/jpeg;base64,newer"}, ${"newer"}, ${"exterior"}, ${"homeowner"}, ${"2099-01-01T00:00:00Z"})
  `;
  const photos = await gallery(sql, id);
  assert.ok(isMapPhoto(photos[0]));
  assert.deepEqual(photos.slice(1).map((p) => p.caption), ["newer", "older"]);
  assert.ok(isMapPhoto(heroPhoto(photos)));
  assert.ok(isMapPhoto(sortPhotosMapFirst([...photos].reverse())[0]));

  // Property lists use the same map-first cover pick.
  const cover = await sql`
    select (select ph.src from property_photos ph where ph.property_id = p.id
      order by case when ph.category = 'map' then 0 when ph.category = 'exterior' then 1 else 2 end, ph.created_at desc limit 1) as cover_src
    from properties p where p.id = ${id}
  `;
  assert.equal(cover[0].cover_src, photos[0].src);
});

test("no user photos: the map is not saved on its own", async () => {
  const sql = await freshDb();
  const id = await seedProperty(sql);
  assert.equal(await ensureMapPhotoFirst(sql, id, located), "no-photos");
  assert.equal((await gallery(sql, id)).length, 0);
});

test("hero falls back to the exterior photo when no map is saved", () => {
  const photos = [
    { id: "1", category: "general", src: "a" },
    { id: "2", category: "exterior", src: "b" },
  ];
  assert.equal(heroPhoto(photos).src, "b");
  assert.equal(heroPhoto([]), undefined);
});
