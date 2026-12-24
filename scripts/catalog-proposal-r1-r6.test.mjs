import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (specifier.startsWith(".") && context.parentURL) {
        const candidate = new URL(`${specifier}.ts`, context.parentURL);
        if (existsSync(fileURLToPath(candidate))) {
          return { url: candidate.href, shortCircuit: true };
        }
      }
      throw err;
    }
  },
});

const {
  cleanDisplayManufacturer,
  cleanDisplayName,
  cleanDisplaySku,
  plainTrade,
  tradeForSave,
  exportCompleteCatalogCsv,
  groupCatalogByCategory,
  matchesCatalogSearch,
  priceBookSource,
  workCategoryForItem,
} = await import("../src/lib/housefile/catalog.ts");
const { bookLabel, hydrateBook, productInvoiceDescription } = await import("../src/lib/housefile/book.ts");
const { catalogLinesFromBook, toQuoteLines } = await import("../src/lib/housefile/estimate-lines.ts");
const {
  applyMeasurementsToLines,
  parseMeasurementsFromText,
  quantityFromMeasurements,
  suggestLinesFromPriceBook,
} = await import("../src/lib/housefile/proposal-assist.ts");
const {
  linePhotoCategory,
  isLinePhoto,
  parseProposalLogos,
  photoCategoryLabel,
  primaryProposalLogoSrc,
  parseStreetViewStatus,
  photosForProposalLine,
  resolvedProposalLogos,
  serializeProposalLogos,
  STREET_VIEW_CONFIRM_FACT_KEY,
} = await import("../src/lib/housefile/proposal-media.ts");
function makeItem(overrides) {
  return {
    id: overrides.id ?? "item-1",
    company_id: "comp-1",
    trade: overrides.trade ?? "paint",
    slot: overrides.slot ?? "exterior_paint",
    manufacturer: overrides.manufacturer ?? null,
    product_name: overrides.product_name ?? "Sample",
    sku: overrides.sku ?? "painting-plus",
    color: overrides.color ?? null,
    unit: overrides.unit ?? "ea",
    cost: overrides.cost ?? 10,
    sell: overrides.sell ?? 20,
    warranty_years: null,
    warranty_terms: null,
    description: overrides.description ?? null,
    active: overrides.active ?? true,
    photo: overrides.photo ?? null,
  };
}

// ---------------------------------------------------------------------------
// R1: Work-category classification across Gutters Plus & Painting Plus
// ---------------------------------------------------------------------------

test("R1: gutter items from Painting Plus classify under Gutters (work type, not source)", () => {
  const item = makeItem({
    product_name: "6 in. Seamless Aluminum Gutter",
    trade: "paint",
    slot: "exterior_paint",
    sku: "painting-plus",
  });
  assert.equal(workCategoryForItem(item), "gutters");
  assert.equal(priceBookSource(item), "Painting Plus");
});

test("R1: dumpster, trip charge, cleanup, branch pruning go to General / Other", () => {
  for (const name of [
    "Dumpster 15 Yd.",
    "Trip Charge",
    "Clean Up",
    "Branch pruning",
    "Dryer vent clean",
    "Excessive Height",
  ]) {
    const item = makeItem({
      product_name: name,
      trade: "gutters",
      slot: "gutter",
      sku: "jn:abc123",
    });
    assert.equal(workCategoryForItem(item), "general", `Expected ${name} -> general`);
  }
});

test("R1: drainage, roofing, siding, decks, windows, doors, paint classify cleanly", () => {
  const cases = [
    ["Catch Basin 18''", "gutters", "gutter", "jn:krj123", "drainage"],
    ["FRENCH DRAIN AND WATERPROOFING SYSTEM", "gutters", "gutter", "jn:llc123", "drainage"],
    ["GAF Timberline HDZ Shingles", "paint", "exterior_paint", "painting-plus", "roofing"],
    ["HardiePlank Fascia", "paint", "exterior_paint", "painting-plus", "siding"],
    ["Trex Transcend Decking", "paint", "exterior_paint", "painting-plus", "decks"],
    ["Picture Window Replacement", "paint", "exterior_paint", "painting-plus", "windows"],
    ["Therma-Tru Entry Door", "paint", "exterior_paint", "painting-plus", "doors"],
    ["Duration Exterior", "paint", "exterior_paint", "SW 7008", "paint"],
  ];
  for (const [product_name, trade, slot, sku, expected] of cases) {
    assert.equal(
      workCategoryForItem(makeItem({ product_name, trade, slot, sku })),
      expected,
      `Expected ${product_name} -> ${expected}`,
    );
  }
});

test("R1: a legacy cat: marker in trade is still read as the category (defense in depth)", () => {
  const item = makeItem({
    product_name: "Dumpster 15 Yd.",
    trade: "cat:roofing",
    slot: "gutter",
    sku: "jn:abc123",
  });
  assert.equal(workCategoryForItem(item), "roofing");
});

test("trade bug: product saves never write a cat: marker and keep the stored trade", () => {
  // Update with a marker keeps the row's existing trade.
  assert.equal(tradeForSave({ incoming: "cat:roofing", existingTrade: "paint", slotTrade: "paint" }), "paint");
  // Update where the stored trade was itself a marker: decoded, never re-written as cat:.
  assert.equal(tradeForSave({ incoming: "cat:gutters", existingTrade: "cat:gutters", slotTrade: "gutters" }), "gutters");
  // New product with a marker gets the slot's normal trade.
  assert.equal(tradeForSave({ incoming: "cat:drainage", slotTrade: "gutters" }), "gutters");
  // Normal trades pass through unchanged.
  assert.equal(tradeForSave({ incoming: "windows", existingTrade: "paint", slotTrade: "paint" }), "windows");
});

test("trade bug: Materials UI never sends cat: and preserves trade on edit", () => {
  const ui = readFileSync(new URL("../src/routes/app/book.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /encodeCategoryTrade/);
  assert.doesNotMatch(ui, /cat:/);
  assert.match(ui, /trade: initial\?\.id \? \(initial\.trade \?\? def\.trade\) : def\.trade/);
  const server = readFileSync(new URL("../src/lib/housefile/server.ts", import.meta.url), "utf8");
  assert.match(server, /tradeToSave = tradeForSave/);
  assert.doesNotMatch(server, /trade = \$\{data\.trade\}/);
});

test("trade bug: cat: markers are decoded before descriptions, line categories, source labels and hydration", () => {
  assert.equal(plainTrade("cat:gutters"), "gutters");
  assert.equal(plainTrade("paint"), "paint");
  assert.equal(plainTrade(null), "");

  const marked = makeItem({
    id: "m1",
    product_name: "Copper Round Downspout",
    trade: "cat:gutters",
    slot: "gutter",
    sku: "jn:l2g68y6rquq1aatxq4czouv",
    description: null,
    warranty_terms: null,
  });
  assert.equal(priceBookSource(marked), "Gutters Plus");
  assert.equal(workCategoryForItem({ ...marked, product_name: "Zzz unmatched", trade: "cat:gutters" }) !== undefined, true);

  const hydrated = hydrateBook({ ...marked });
  assert.equal(hydrated.trade, "gutters");

  const bare = { ...marked, product_name: "Misc item", sku: null, manufacturer: null };
  const catalog = catalogLinesFromBook([bare]);
  assert.equal(catalog.length, 1);
  assert.ok(!catalog[0].description.includes("cat:"), "fallback description must not show cat:");

  const quote = toQuoteLines(
    [{ id: "l1", bookId: "m1", item: "6 in. Seamless Gutter", description: "", qty: "2", cost: "", price: "10", photos: [], unit: "lf" }],
    [marked],
  );
  assert.equal(quote[0].category, "gutters");
});

test("line photos: gallery badge shows a friendly label, never the raw line:<id>", () => {
  assert.equal(photoCategoryLabel("line:3f2a-abc"), "Proposal line");
  assert.equal(photoCategoryLabel("exterior"), "exterior");
  assert.equal(isLinePhoto({ category: "line:3f2a-abc" }), true);
  assert.equal(isLinePhoto({ category: "job" }), false);
  const panels = readFileSync(new URL("../src/components/house-panels.tsx", import.meta.url), "utf8");
  assert.match(panels, /<Badge variant="muted">\{photoCategoryLabel\(p\.category\)\}<\/Badge>/);
  assert.doesNotMatch(panels, /<Badge variant="muted">\{p\.category\}<\/Badge>/);
  assert.doesNotMatch(panels, /alt=\{p\.caption \|\| p\.category\}/);
});

test("line photos: property cover queries skip line: photos", () => {
  const server = readFileSync(new URL("../src/lib/housefile/server.ts", import.meta.url), "utf8");
  const covers = server.match(/as cover_src/g) ?? [];
  const guarded = server.match(/ph\.category not like 'line:%'/g) ?? [];
  assert.ok(covers.length >= 5);
  assert.equal(guarded.length, covers.length);
});

test("logos: a logos:{...} value is never returned as an image src", () => {
  const multi = serializeProposalLogos(null, ["/painting.png"]);
  assert.ok(multi.startsWith("logos:"));
  assert.equal(primaryProposalLogoSrc(multi, "/shop.png"), "/shop.png");
  assert.equal(primaryProposalLogoSrc("logos:{broken", "/shop.png"), "/shop.png");
  assert.equal(primaryProposalLogoSrc("LOGOS:{}", null), null);
  assert.equal(parseProposalLogos("LOGOS:{}").primary, null);
  assert.deepEqual(resolvedProposalLogos({ shopLogo: "/shop.png", proposalLogoSrc: multi }), ["/shop.png", "/painting.png"]);
  assert.deepEqual(
    resolvedProposalLogos({ shopLogo: "logos:{}", proposalLogoSrc: serializeProposalLogos(null, ["logos:{}"]) }),
    [],
  );
  assert.equal(primaryProposalLogoSrc("/picked.png", "/shop.png"), "/picked.png");

  // Every reader of a proposal's logo_src goes through the parsers.
  const doc = readFileSync(new URL("../src/components/proposal-doc.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(doc, /src=\{(proposal|bundle\.proposal)\.logo_src/);
  assert.doesNotMatch(doc, /chosen: proposal\.logo_src/);
});

// ---------------------------------------------------------------------------
// R2: Shared category grouping, unified search, complete active CSV export
// ---------------------------------------------------------------------------

test("R2: groupCatalogByCategory shares categories across both companies and skips inactive rows", () => {
  const items = [
    makeItem({ id: "1", product_name: "Downspout 3x4 Aluminum", trade: "paint", slot: "exterior_paint", sku: "painting-plus" }),
    makeItem({ id: "2", product_name: "Bulldog Gutter Guard", trade: "gutters", slot: "gutter", sku: "jn:12345" }),
    makeItem({ id: "3", product_name: "Catch Basin 12''", trade: "gutters", slot: "gutter", sku: "jn:99999" }),
    makeItem({ id: "4", product_name: "Archived Gutter", trade: "gutters", slot: "gutter", sku: "jn:00000", active: false }),
  ];
  const groups = groupCatalogByCategory(items);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].category.id, "gutters");
  assert.equal(groups[0].items.length, 2);
  assert.equal(groups[1].category.id, "drainage");
  assert.equal(groups[1].items.length, 1);
});

test("R2: matchesCatalogSearch searches name, description, manufacturer, SKU, and category", () => {
  const item = makeItem({
    product_name: "Duration Exterior",
    manufacturer: "Sherwin-Williams",
    sku: "SW 7008",
    description: "Premium acrylic satin coating for siding",
  });
  assert.equal(matchesCatalogSearch(item, "sherwin"), true);
  assert.equal(matchesCatalogSearch(item, "SW 7008"), true);
  assert.equal(matchesCatalogSearch(item, "acrylic coating"), true);
  assert.equal(matchesCatalogSearch(item, "paint"), true);
  assert.equal(matchesCatalogSearch(item, "copper downspout"), false);
});

test("R2: exportCompleteCatalogCsv exports all active rows with exact columns and RFC4180 escaping", () => {
  const items = [
    makeItem({
      id: "1",
      product_name: 'Catch Basin 12", Heavy Duty',
      description: "Line 1\nLine 2",
      unit: "ea",
      cost: 45,
      sell: 95,
      manufacturer: "NDS",
      sku: "jn:krjg33mf14rl5ocbb03jizb",
      trade: "gutters",
      slot: "gutter",
    }),
    makeItem({
      id: "2",
      product_name: "Inactive Item",
      active: false,
    }),
  ];
  const csv = exportCompleteCatalogCsv(items);
  const rows = csv.split("\r\n");
  assert.equal(rows[0], "category,name,description,unit,cost,sell,manufacturer,sku,source");
  assert.ok(csv.includes('Drainage,"Catch Basin 12"", Heavy Duty","Line 1\nLine 2",ea,45,95,NDS,jn:krjg33mf14rl5ocbb03jizb,Gutters Plus'));
  assert.ok(!csv.includes("Inactive Item"));
});

// ---------------------------------------------------------------------------
// R3: Hide import tags (painting-plus, jn:, raw IDs) in display helpers
// ---------------------------------------------------------------------------

test("R3: hides painting-plus, jn: and raw JobNimbus IDs while preserving real SKUs", () => {
  assert.equal(cleanDisplaySku("painting-plus"), null);
  assert.equal(cleanDisplaySku("jn:krjg33mf14rl5ocbb03jizb"), null);
  assert.equal(cleanDisplaySku("krjg33mf14rl5ocbb03jizb"), null);
  assert.equal(cleanDisplaySku("SW 7008"), "SW 7008");
  assert.equal(cleanDisplayManufacturer("painting-plus"), null);
  assert.equal(cleanDisplayManufacturer("Sherwin-Williams"), "Sherwin-Williams");
  assert.equal(cleanDisplayName("6 in. Gutter [painting-plus] jn:9tib6"), "6 in. Gutter");

  const imported = makeItem({
    product_name: "Column Wrap",
    manufacturer: "painting-plus",
    sku: "painting-plus",
    description: "Wrap exterior porch column.",
  });
  assert.equal(bookLabel(imported), "Column Wrap");
  assert.ok(!productInvoiceDescription(imported).includes("painting-plus"));

  const realSku = makeItem({
    product_name: "Duration Exterior",
    manufacturer: "Sherwin-Williams",
    sku: "SW 7008",
  });
  assert.equal(bookLabel(realSku), "Sherwin-Williams · Duration Exterior · SW 7008");
  assert.ok(productInvoiceDescription(realSku).includes("SKU SW 7008"));
});

// ---------------------------------------------------------------------------
// R4: Measurement-to-quantity mapping & review-first price-book assist
// ---------------------------------------------------------------------------

test("R4: typed measurements drive line quantities by unit (lf, sf, sq, ea)", () => {
  const m = { linearFt: 145, squareFt: 2400, squares: null, count: 6 };
  assert.equal(quantityFromMeasurements("lf", m), 145);
  assert.equal(quantityFromMeasurements("sf", m), 2400);
  assert.equal(quantityFromMeasurements("sq", m), 24); // derived from 2400 sf / 100
  assert.equal(quantityFromMeasurements("ea", m), 6);
  assert.equal(quantityFromMeasurements("Items", m), 6);
  assert.equal(quantityFromMeasurements("job", m), null);

  const lines = [
    { id: "a", bookId: "b1", item: "6 in. Gutter", description: "", qty: "1", cost: "4", price: "11", photos: [], unit: "lf" },
    { id: "b", bookId: "b2", item: "Downspout", description: "", qty: "1", cost: "20", price: "65", photos: [], unit: "ea" },
    { id: "c", bookId: "", item: "Cleanup", description: "", qty: "1", cost: "", price: "150", photos: [], unit: "job" },
  ];
  const { lines: updated, updatedCount } = applyMeasurementsToLines(lines, m);
  assert.equal(updatedCount, 2);
  assert.equal(updated[0].qty, "145");
  assert.equal(updated[1].qty, "6");
  assert.equal(updated[2].qty, "1");
});

test("R4: parseMeasurementsFromText and suggestLinesFromPriceBook suggest only price-book items", () => {
  const parsed = parseMeasurementsFromText("Replace 160 lf aluminum gutters and 5 downspouts");
  assert.equal(parsed.linearFt, 160);
  assert.equal(parsed.count, 5);

  const book = [
    makeItem({ id: "g1", product_name: "6 in. Aluminum Gutter", trade: "gutters", slot: "gutter", unit: "lf", cost: 4, sell: 12 }),
    makeItem({ id: "g2", product_name: "Downspout 3x4 Aluminum", trade: "gutters", slot: "gutter", unit: "ea", cost: 20, sell: 65 }),
    makeItem({ id: "p1", product_name: "Interior Eggshell Paint", trade: "paint", slot: "interior_paint", unit: "sf", cost: 0.4, sell: 1.5 }),
  ];

  const res = suggestLinesFromPriceBook({
    description: "Replace 160 lf aluminum gutters and 5 downspouts",
    book,
  });
  assert.equal(res.engine, "deterministic-price-book");
  assert.equal(res.suggestedCategory, "gutters");
  assert.ok(res.lines.length >= 2);
  // Every suggested line comes strictly from the provided price book with book price
  for (const s of res.lines) {
    const orig = book.find((b) => b.id === s.bookItem.id);
    assert.ok(orig);
    assert.equal(s.unitPrice, orig.sell);
  }
  const gutterLine = res.lines.find((l) => l.bookItem.id === "g1");
  const dsLine = res.lines.find((l) => l.bookItem.id === "g2");
  assert.equal(gutterLine?.qty, 160);
  assert.equal(dsLine?.qty, 5);
});

// ---------------------------------------------------------------------------
// R6: Crossover logos, line photos, and Street View confirmation state
// ---------------------------------------------------------------------------

test("R6: crossover logos keep shop logo default and serialize backward-compatibly", () => {
  assert.deepEqual(parseProposalLogos(null), { primary: null, extras: [] });
  assert.deepEqual(parseProposalLogos("/logo-a.png"), { primary: "/logo-a.png", extras: [] });
  assert.equal(serializeProposalLogos("/logo-a.png", []), "/logo-a.png");

  const encoded = serializeProposalLogos(null, ["/logo-paint.png", "/logo-paint.png"]);
  assert.ok(encoded?.startsWith("logos:"));
  assert.deepEqual(
    resolvedProposalLogos({ shopLogo: "/logo-gutters.png", proposalLogoSrc: encoded }),
    ["/logo-gutters.png", "/logo-paint.png"],
  );
});

test("R6: photosForProposalLine resolves explicit line:<id> links and legacy caption matches", () => {
  const photos = [
    { id: "p1", property_id: "prop1", src: "data:image/jpeg;base64,AAA", caption: "Gutters", category: linePhotoCategory("item-1"), uploaded_by: "contractor", created_at: "" },
    { id: "p2", property_id: "prop1", src: "data:image/jpeg;base64,BBB", caption: "Fascia Repair", category: "job", uploaded_by: "contractor", created_at: "" },
  ];
  assert.equal(photosForProposalLine({ id: "item-1", name: "6 in. Gutters" }, photos).length, 1);
  assert.equal(photosForProposalLine({ id: "item-2", name: "Fascia Repair" }, photos).length, 1);
  assert.equal(photosForProposalLine({ id: "item-3", name: "Unrelated" }, photos).length, 0);
});

test("R6: parseStreetViewStatus reads confirmation state from property_facts", () => {
  assert.equal(parseStreetViewStatus([]), "pending");
  assert.equal(parseStreetViewStatus([{ field_key: STREET_VIEW_CONFIRM_FACT_KEY, value: "confirmed" }]), "confirmed");
  assert.equal(parseStreetViewStatus([{ field_key: STREET_VIEW_CONFIRM_FACT_KEY, value: "rejected" }]), "rejected");
});
