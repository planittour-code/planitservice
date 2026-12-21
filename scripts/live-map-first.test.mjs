// Live address map stays image #1; uploaded photos follow as #2, #3, ...
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import "./ts-resolve.mjs";

const {
  clampSlideIndex,
  estimateGalleryPhotos,
  isSavedMapPhoto,
  liveMapFirstSlides,
  uploadedPhotoSrcs,
  uploadedPhotos,
} = await import("../src/lib/housefile/live-map-gallery.ts");
const { aerialUrl } = await import("../src/lib/housefile/geocode.ts");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(join(root, p), "utf8");

const savedMap = { id: "m", src: aerialUrl(33.95, -84.55), category: "map" };
const front = { id: "a", src: "data:image/jpeg;base64,AAA", category: "exterior" };
const gutters = { id: "b", src: "data:image/jpeg;base64,BBB", category: "general" };
const roof = { id: "c", src: "data:image/jpeg;base64,CCC", category: "job" };

test("with no photos the live map is the only slide, #1", () => {
  const slides = liveMapFirstSlides([], true);
  assert.deepEqual(slides, [{ kind: "map", position: 1 }]);
});

test("after photos are added the live map stays #1 and photos are #2, #3, ...", () => {
  const slides = liveMapFirstSlides([front, gutters, roof], true);
  assert.equal(slides[0].kind, "map");
  assert.deepEqual(
    slides.map((s) => [s.kind, s.position]),
    [
      ["map", 1],
      ["photo", 2],
      ["photo", 3],
      ["photo", 4],
    ],
  );
  assert.deepEqual(
    slides.slice(1).map((s) => s.photo.id),
    ["a", "b", "c"],
  );
});

test("removing a photo keeps the live map first and renumbers the rest", () => {
  const slides = liveMapFirstSlides([front, roof], true);
  assert.deepEqual(
    slides.map((s) => s.position),
    [1, 2, 3],
  );
  assert.equal(slides[0].kind, "map");
});

test("with no address the photos start at #1", () => {
  const slides = liveMapFirstSlides([front, gutters], false);
  assert.deepEqual(
    slides.map((s) => [s.kind, s.position]),
    [
      ["photo", 1],
      ["photo", 2],
    ],
  );
  assert.deepEqual(liveMapFirstSlides([], false), []);
});

test("saved static copies of the map are never listed as uploaded photos", () => {
  assert.equal(isSavedMapPhoto(savedMap), true);
  assert.equal(isSavedMapPhoto({ src: aerialUrl(1, 2), category: "general" }), true);
  assert.equal(isSavedMapPhoto(front), false);
  assert.deepEqual(uploadedPhotos([savedMap, front, gutters]), [front, gutters]);
  assert.deepEqual(uploadedPhotoSrcs([savedMap.src, front.src]), [front.src]);
  const slides = liveMapFirstSlides([savedMap, front], true);
  assert.deepEqual(
    slides.map((s) => s.kind),
    ["map", "photo"],
  );
  assert.equal(slides[1].photo.id, "a");
});

test("a Featured photo leads the uploaded photos (right after the live map)", () => {
  assert.deepEqual(
    estimateGalleryPhotos([front, gutters, roof], roof.src).map((p) => p.src),
    [roof.src, front.src, gutters.src],
  );
  assert.deepEqual(
    estimateGalleryPhotos([front, gutters], null).map((p) => p.src),
    [front.src, gutters.src],
  );
  // A featured photo that is not on the record still shows after the map.
  assert.deepEqual(
    estimateGalleryPhotos([front], "/houses/maple-front.jpg").map((p) => p.src),
    ["/houses/maple-front.jpg", front.src],
  );
  // A featured photo that is a saved map copy is ignored.
  assert.deepEqual(
    estimateGalleryPhotos([savedMap, front], savedMap.src).map((p) => p.src),
    [front.src],
  );
});

test("slide index stays inside the list when photos are removed", () => {
  assert.equal(clampSlideIndex(3, 2), 1);
  assert.equal(clampSlideIndex(-1, 4), 0);
  assert.equal(clampSlideIndex(2, 0), 0);
  assert.equal(clampSlideIndex(1, 4), 1);
});

test("the static saved-map-photo logic from the first PR #27 commit is gone", async () => {
  const server = await read("src/lib/housefile/server.ts");
  assert.doesNotMatch(server, /ensureMapPhotoFirst|MAP_PHOTO_CATEGORY/);
  const wizard = await read("src/routes/app/new.tsx");
  assert.doesNotMatch(wizard, /aerialUrl|MAP_PHOTO_SRC_PREFIX/);
  await assert.rejects(read("src/lib/housefile/map-photo.ts"));
});

test("every address view renders the live map gallery or Street View ahead of photos", async () => {
  for (const p of [
    "src/components/proposal-doc.tsx",
    "src/routes/home/$id.tsx",
    "src/routes/manage/$id.tsx",
    "src/routes/house.$token.tsx",
    "src/routes/invite.$token.tsx",
  ]) {
    assert.match(await read(p), /<LiveMapGallery/, p);
  }
  const banner = await read("src/components/quote-house-banner.tsx");
  assert.match(banner, /<LiveMapGallery/);
  assert.doesNotMatch(banner, /hero \?/);
  const grid = await read("src/components/house-panels.tsx");
  assert.match(grid, /Live map · 1/);
  const lookup = await read("src/components/address-lookup.tsx");
  assert.doesNotMatch(lookup, /tease\.photo \?/);
  const gallery = await read("src/components/live-map-gallery.tsx");
  assert.match(gallery, /<StreetView/);
});
