import type { PriceBookItem } from "./book";

export type WorkCategoryId =
  | "gutters"
  | "paint"
  | "roofing"
  | "siding"
  | "decks"
  | "windows"
  | "doors"
  | "drainage"
  | "concrete"
  | "carpentry"
  | "exterior_trim"
  | "flooring"
  | "fencing"
  | "washing"
  | "screens"
  | "general";

export type WorkCategory = {
  id: WorkCategoryId;
  label: string;
  /** Corresponding quote WORK_TYPES id when one exists, for Start a Quote jumps. */
  workId?: string;
};

export const WORK_CATEGORIES: readonly WorkCategory[] = [
  { id: "gutters", label: "Gutters", workId: "gutters" },
  { id: "paint", label: "Paint", workId: "paint" },
  { id: "roofing", label: "Roofing", workId: "roof" },
  { id: "siding", label: "Siding", workId: "siding" },
  { id: "decks", label: "Decks & Porches", workId: "deck" },
  { id: "windows", label: "Windows", workId: "windows" },
  { id: "doors", label: "Doors", workId: "doors" },
  { id: "drainage", label: "Drainage", workId: "drainage" },
  { id: "concrete", label: "Concrete & Masonry" },
  { id: "carpentry", label: "Framing & Carpentry" },
  { id: "exterior_trim", label: "Exterior Trim & Columns" },
  { id: "flooring", label: "Flooring", workId: "flooring" },
  { id: "fencing", label: "Fencing" },
  { id: "washing", label: "Washing & Cleaning" },
  { id: "screens", label: "Screens" },
  { id: "general", label: "General / Other" },
] as const;

export const WORK_CATEGORY_BY_ID: Record<WorkCategoryId, WorkCategory> = Object.fromEntries(
  WORK_CATEGORIES.map((c) => [c.id, c]),
) as Record<WorkCategoryId, WorkCategory>;

const VALID_CATEGORY_IDS = new Set<string>(WORK_CATEGORIES.map((c) => c.id));

/**
 * Legacy marker an earlier draft of this branch wrote into price_book.trade ("cat:<id>").
 * Nothing writes it any more; it is only decoded so such a value is never shown,
 * copied into a line description or category, or used for a source label.
 */
export const WORK_CATEGORY_TRADE_PREFIX = "cat:";

export function decodeCategoryTrade(trade?: string | null): WorkCategoryId | null {
  if (!trade) return null;
  const trimmed = trade.trim().toLowerCase();
  if (trimmed.startsWith(WORK_CATEGORY_TRADE_PREFIX)) {
    const id = trimmed.slice(WORK_CATEGORY_TRADE_PREFIX.length);
    if (VALID_CATEGORY_IDS.has(id)) return id as WorkCategoryId;
  }
  return null;
}

/** True when trade holds a legacy "cat:" category marker instead of a real trade. */
export function isCategoryMarkerTrade(trade?: string | null): boolean {
  return (trade ?? "").trim().toLowerCase().startsWith(WORK_CATEGORY_TRADE_PREFIX);
}

/**
 * The real trade value: a legacy "cat:<id>" marker is decoded to its category id
 * ("cat:gutters" -> "gutters"); any other value is returned unchanged.
 */
export function plainTrade(trade?: string | null): string {
  const raw = (trade ?? "").trim();
  if (!isCategoryMarkerTrade(raw)) return raw;
  return raw.slice(WORK_CATEGORY_TRADE_PREFIX.length).trim().toLowerCase();
}

/**
 * Trade to store on a product save. A "cat:" marker is never written: an update keeps
 * the row's stored trade (decoded if it was itself a marker), and a new product gets
 * the normal trade for its slot.
 */
export function tradeForSave(input: {
  incoming: string;
  existingTrade?: string | null;
  slotTrade: string;
}): string {
  const incoming = input.incoming.trim();
  if (!isCategoryMarkerTrade(incoming)) return incoming;
  if (input.existingTrade !== undefined && input.existingTrade !== null) {
    const kept = plainTrade(input.existingTrade);
    if (kept) return kept;
  }
  return input.slotTrade;
}

export function workCategoryLabel(id: WorkCategoryId): string {
  return WORK_CATEGORY_BY_ID[id]?.label ?? "General / Other";
}

// ---------------------------------------------------------------------------
// R3.1: Hide import tags in user-facing text while preserving raw data
// ---------------------------------------------------------------------------

/** Returns true if a SKU or tag is an internal import marker (painting-plus, jn:..., raw alphanumeric ID). */
export function isImportTag(raw?: string | null): boolean {
  if (!raw) return false;
  const s = raw.trim();
  if (!s) return false;
  if (/^painting[-_\s]?plus$/i.test(s)) return true;
  if (/^gutters[-_\s]?plus$/i.test(s)) return true;
  if (/^jn:/i.test(s)) return true;
  // Raw opaque JobNimbus / import IDs: 16+ lowercase/digit tokens with both letters and numbers and no spaces
  if (/^[a-z0-9]{16,}$/i.test(s) && /[a-z]/i.test(s) && /\d/.test(s)) return true;
  return false;
}

export function cleanDisplaySku(sku?: string | null): string | null {
  if (!sku) return null;
  const s = sku.trim();
  if (!s || isImportTag(s)) return null;
  const stripped = s
    .replace(/\bjn:[a-z0-9_-]+\b/gi, "")
    .replace(/\bpainting[-_\s]?plus\b/gi, "")
    .replace(/^[\s:·-]+|[\s:·-]+$/g, "")
    .trim();
  if (!stripped || isImportTag(stripped)) return null;
  return stripped;
}

export function cleanDisplayManufacturer(manufacturer?: string | null): string | null {
  if (!manufacturer) return null;
  const s = manufacturer.trim();
  if (!s || isImportTag(s)) return null;
  return s;
}

/** Strips internal import tags ("painting-plus", "jn:...", raw IDs) from display names. */
export function cleanDisplayName(name?: string | null): string {
  if (!name) return "";
  const cleaned = name
    .replace(/\[\s*(?:painting[-_\s]?plus|jn:[^\]]+)\s*\]/gi, " ")
    .replace(/\(\s*(?:painting[-_\s]?plus|jn:[^)]+)\s*\)/gi, " ")
    .replace(/\bjn:[a-z0-9_-]+\b/gi, " ")
    .replace(/(?:^|\s*[|·/-]\s*)painting[-_\s]?plus(?:\s*[|·/-]\s*|$)/gi, " ")
    .replace(/\b[a-z0-9]{20,}\b/g, (tok) => (/[a-z]/.test(tok) && /\d/.test(tok) ? "" : tok))
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s|·/-]+|[\s|·/-]+$/g, "")
    .trim();
  return cleaned || name.trim();
}

/** Identifies the import source of a price_book row (kept as data for CSV export, never used as UI grouping). */
export function priceBookSource(item: Pick<PriceBookItem, "sku" | "manufacturer" | "trade" | "slot">): string {
  const sku = (item.sku ?? "").trim().toLowerCase();
  const mfg = (item.manufacturer ?? "").trim().toLowerCase();
  if (sku === "painting-plus" || sku.startsWith("painting-plus") || mfg.includes("painting-plus")) {
    return "Painting Plus";
  }
  if (sku.startsWith("jn:") && (plainTrade(item.trade) === "gutters" || item.slot === "gutter")) {
    return "Gutters Plus";
  }
  if (sku.startsWith("jn:")) {
    return "JobNimbus Import";
  }
  return "Shop Catalog";
}

// ---------------------------------------------------------------------------
// R1: Work category classification (from CMO final.py / classify.py rules)
// ---------------------------------------------------------------------------

const EXACT_OVERRIDES: Record<string, WorkCategoryId> = {
  // Gutters Plus overrides (from CMO final.py gp_over)
  "hangers roof mount": "gutters",
  "excessive debris": "gutters",
  "general inspection": "gutters",
  "re-pitch and re-secure": "gutters",
  "removal of old material": "gutters",
  "rivets": "gutters",
  "senox warranty": "gutters",
  "service partners warranty": "gutters",
  "spectra warranty": "gutters",
  "spray paint": "gutters",
  "french drain and waterproofing system": "drainage",
  "box vent / turtle vent": "roofing",
  "sonolastic np 1™ sealant": "roofing",
  "caulk and paint fascia": "paint",

  // Painting Plus overrides (from CMO final.py pp_over)
  "chimney siding replacement": "siding",
  "fascia replacement wood": "siding",
  "fascia wrap": "siding",
  "hardie shingle® siding (shake)": "siding",
  "hardie shingle® siding staggard edge installation": "siding",
  "hardieplank fascia": "siding",
  "hardie® fascia 1x6": "siding",
  "hardie® fascia 1x8": "siding",
  "tyvek® drainvent™ rainscreen": "siding",
  "vinyl siding starter strip": "siding",
  "replace bird boxes": "siding",
  "fireplace/chimney chase": "siding",
  "flexible flashing radius / arched window": "windows",
  "window and door flashing": "windows",
  "window flashing": "windows",
  "zip system™ stretch tape – window sill flashing": "windows",
  "lvl ridge beam": "carpentry",
  "pavers cambridge cobble®": "concrete",
  "pvc skirt / fascia board 1x12x18 for stairs": "decks",
  "option- paint siding": "paint",
  "duration": "paint",
  "garage floor paint": "paint",
  "garage paint": "paint",
  "prep & paint": "paint",
  "sealant (caulking)": "paint",
  "french dooe": "doors",
  "renaissance aria": "decks",
  "renaissance classico": "decks",
  "renaissance contempo": "decks",
  "renaissance fresco": "decks",
  "renaissance moderno": "decks",
  "dry below system": "decks",
  "front door stain": "paint",
  "front door stain and seal": "paint",
  "h&c colortop concrete stain": "concrete",
};

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(text));
}

const GENERAL_OTHER_PATTERNS = [
  /\bdumpster\b/,
  /\btrip\s*charge\b/,
  /\bclean\s*up\b/,
  /\bcleanup\b/,
  /\bbranch\s+pruning\b/,
  /\bdryer\s+vent\s+(?:clean|cover)\b/,
  /\bexcessive\s+height\b/,
  /\bcap\s+removal\b/,
  /\bpermit\b/,
  /\bmobilization\b/,
  /\bhaul\s*away\b/,
  /\bdisposal\b/,
];

/**
 * Classifies a product name into a canonical shared WorkCategoryId using the CMO's
 * name-based rules across Gutters Plus and Painting Plus.
 */
export function classifyProductName(
  productName: string,
  hint?: { source?: string; trade?: string | null; slot?: string | null },
): WorkCategoryId {
  const cleaned = cleanDisplayName(productName);
  const n = cleaned.toLowerCase().trim();
  if (!n) return "general";

  const exact = EXACT_OVERRIDES[n];
  if (exact) return exact;

  // Dumpster, trip charge, cleanup and similar general items -> General / Other
  if (matchesAny(n, GENERAL_OTHER_PATTERNS)) {
    return "general";
  }

  const isGuttersSource =
    hint?.source === "Gutters Plus" ||
    hint?.slot === "gutter" ||
    hint?.slot === "gutter_guard" ||
    plainTrade(hint?.trade) === "gutters";

  if (isGuttersSource) {
    // Gutters Plus rules (CMO classify.py gp())
    if (
      matchesAny(n, [
        /roof/, /shingle/, /\bgaf\b/, /flashing/, /ridge/, /vent\s+boot/, /roof\s+boot/,
        /perma-boot/, /felt\s+paper/, /ice\s+and\s+water/, /chimney\s+cricket/, /chimney\s+pan/,
        /skylight/, /drip\s+edge\s+for\s+rake/, /coil\s+nails/, /plastic\s+cap\s+nails/,
        /valley\s+shield/, /cap\s+shingle/, /starter\s+shingle/, /standing\s+seam/,
        /roof\s+stack/, /roof\s+wash/, /roof\s+clean/, /vent\s+stacks/, /kick\s+out/,
      ])
    ) {
      if (matchesAny(n, [/roof\s*&\s*gutter/, /branch/, /tree/])) return "gutters";
      return "roofing";
    }
    if (
      matchesAny(n, [
        /drain/, /catch\s+basin/, /french/, /ezflow/, /flo-well/, /creek/, /river\s+bed/,
        /clean\s*out/, /flex\s+pipe/, /emitter/, /erosion/, /backfill/, /sinkhole/,
        /foundation\s+drainage/, /\bnds\b/, /square\s+to\s+round/, /underground\s+pipes/,
        /\bgrade\b/, /grading/, /\bsoil\b/, /pathway/, /paver/, /hardscape/, /retaining/,
        /irrigation/, /trees\s+and\s+shrubs/,
      ])
    ) {
      return "drainage";
    }
    if (
      matchesAny(n, [
        /gutter/, /guitter/, /downspout/, /down\s*spout/, /downpipe/, /down\s*pipe/,
        /elbow/, /miter/, /end\s*cap/, /endcap/, /hanger/, /outlet/, /conductor/, /collector/,
        /\bleaf\b/, /screen/, /roll-?lock/, /step\s+lock/, /\bguard\b/, /\bcover\b/,
        /copper\s+with\s+mesh/, /bulldog/, /wedge/, /rain/, /diverter/, /splash/, /corner/,
        /drip\s+edge\s+for\s+gutter/, /pest/, /rodent/, /flat\s+lock/, /flex\s+grate/, /high\s+flow/,
      ])
    ) {
      return "gutters";
    }
    if (matchesAny(n, [/fascia/, /soffit/, /carpentry/, /wood/, /hardie/, /house\s+wrap/, /chimney\s+siding/, /rebuild\s+decorative/])) {
      return "siding";
    }
    if (matchesAny(n, [/paint/, /caulk/, /sealant/])) return "paint";
    if (matchesAny(n, [/window/])) return "windows";
    if (matchesAny(n, [/door/])) return "doors";
    if (matchesAny(n, [/under\s+deck/, /deck/])) return "decks";
    return "general";
  }

  // Unified Painting Plus + general catalog rules (CMO classify.py pp())
  if (
    matchesAny(n, [
      /^paint/, /painting/, /primer/, /^second\s+coat/, /touch\s+up/,
      /upgrade\s+to\s+emerald/, /upgrade\s+to\s+max/, /romabio/, /loxon/,
      /kem\s+kromik/, /gardz/, /liquid\s+mask/, /^masking/, /caulk\s+and\s+prep/,
      /sealant\s*\(caulking\)/, /products\s+to\s+be\s+used/, /vinylsafe/,
      /popcorn\s+ceiling/, /wallpaper/, /duration\s+exterior/, /sherwin/,
    ])
  ) {
    if (matchesAny(n, [/deck\s+stain/, /stain\s+deck/])) return "decks";
    return "paint";
  }

  // Gutters MUST be checked before roofing/siding so gutter items from Painting Plus go under Gutters (R1.2)
  if (
    matchesAny(n, [
      /gutter/, /guitter/, /downpipe/, /downspout/, /down\s*pipe/, /down\s*spout/,
      /conductor\s+box/, /collector\s+box/, /\bleaf\s*(?:guard|screen|filter|relief)/,
      /drip\s+edge\s*\(gutter\)/, /copper\s+round/, /roll-?lock/, /bulldog/,
    ])
  ) {
    return "gutters";
  }

  if (
    matchesAny(n, [
      /deck/, /timbertech|\btimber\b/, /trex/, /deckorators/, /kdat/, /\bipe\b/, /\brail/, /baluster/,
      /lattice/, /post\s+cap/, /post\s+wrap/, /^lpc\s/, /\blpc\s/, /ledger/, /joist/,
      /fastener/, /pergola/, /under\s+deck/, /drink\s+rail/, /hidden\s+fastener/,
      /stain/, /seal\s+deck/, /pylex/, /treated\s+post/, /handrail/, /skirt\s+board/,
      /rdi\s+cable/, /miratec.*skirt/, /fortress/,
    ])
  ) {
    if (matchesAny(n, [/fence/, /fencing/, /gate\s+kit/])) return "fencing";
    return "decks";
  }

  if (
    matchesAny(n, [
      /roof/, /shingle/, /\bgaf\b/, /flashing/, /ridge/, /\bvent\b/, /underlayment/,
      /ice\s*&\s*water/, /drip\s+edge/, /drip\s+cap/, /pipe\s+boot/, /perma-boot/,
      /skylight/, /valley/, /starter\s+strip/, /low\s+slope/, /cap\s+sheet/, /base\s+sheet/,
      /chimney/, /cor-\s*a/, /power\s+fan/, /satellite/, /kool\s+seal/,
      /dormer\s+construction/, /eyebrow/, /kick\s+out/, /fascia/, /bird\s+boxes/, /rafters/,
    ])
  ) {
    return "roofing";
  }

  if (matchesAny(n, [/window/, /glazing/, /\bsill\b/, /picture\s+window/, /enerlux/, /western\s+window/, /\bmull\b/])) {
    return "windows";
  }

  if (matchesAny(n, [/\bdoor/, /therma/, /threshold/, /weather-?stripping/])) {
    return "doors";
  }

  if (
    matchesAny(n, [
      /siding/, /hardie/, /house\s+wrap/, /tyvek/, /tyvec/, /zip\s+system/, /zip\s+tape/,
      /corner\s+board/, /corners/, /soffit/, /vinyl/, /shutters/, /rain\s*screen/, /low-e/,
      /batten/, /trim\s+coil/, /frieze/, /cornice/, /rake\s+moulding/, /pvc\s+band/,
      /pvc\s+skirt/, /pvc\s+foundation/, /versatex/, /miratec/, /mull\s+strip/,
    ])
  ) {
    return "siding";
  }

  if (matchesAny(n, [/drain/, /irrigation/, /underground\s+pipes/, /catch\s+basin/, /french\s+drain/])) {
    return "drainage";
  }

  if (
    matchesAny(n, [
      /concrete/, /paver/, /driveway/, /retaining/, /foundation/, /footing/, /footers/,
      /\bpier\b/, /wire\s+mesh/, /fill\s+dirt/, /grading/, /walk\s*way/, /landing/,
    ])
  ) {
    return "concrete";
  }

  if (matchesAny(n, [/fence/, /fencing/])) return "fencing";
  if (matchesAny(n, [/flooring/, /level\s+quick/, /\btile\b/, /thinset/])) return "flooring";
  if (matchesAny(n, [/pressure\s+wash/, /washing/, /\bclean\b/])) return "washing";

  if (
    matchesAny(n, [
      /fram/, /lumber/, /\bosb\b/, /sheathing/, /ply\s*wood/, /nails/, /\blvl\b/,
      /drywall/, /insulation/, /\bwall\b/, /knee\s+wall/, /carpentry/, /treated\s+wood/,
      /screws/, /masonry\s+epoxy/,
    ])
  ) {
    return "carpentry";
  }

  if (matchesAny(n, [/column/, /corbel/, /portico/, /porch/, /pediment/, /crown\s+molding/, /\btrim\b/, /step$/])) {
    return "exterior_trim";
  }

  if (matchesAny(n, [/screen/])) return "screens";

  return "general";
}

function tradeFallbackCategory(trade?: string | null): WorkCategoryId | null {
  const t = plainTrade(trade).toLowerCase();
  switch (t) {
    case "gutters":
    case "gutter":
      return "gutters";
    case "paint":
    case "painting":
      return "paint";
    case "roofing":
    case "roof":
      return "roofing";
    case "siding":
      return "siding";
    case "decks":
    case "deck":
    case "porch":
      return "decks";
    case "windows":
    case "window":
      return "windows";
    case "doors":
    case "door":
      return "doors";
    case "drainage":
      return "drainage";
    case "flooring":
      return "flooring";
    default:
      return null;
  }
}

/**
 * Resolves the shared work category for any price_book row.
 * 0. A valid stored price_book.work_category (shop reassignment) wins.
 * 1. A legacy "cat:<id>" marker in trade (never written now) is still honoured as the category.
 * 2. Name-based rules place items by work type regardless of Painting Plus / Gutters Plus source.
 * 3. Non-import rows without a name match fall back to their trade; everything else -> General / Other.
 */
/**
 * R1.3: the shop's stored reassignment (price_book.work_category) when it is set and
 * names a known category. Null, blank, unknown, or absent (migration 0067 not applied)
 * returns null so the name rules decide.
 */
export function storedWorkCategory(value?: string | null): WorkCategoryId | null {
  if (value == null) return null;
  const id = String(value).trim().toLowerCase();
  return VALID_CATEGORY_IDS.has(id) ? (id as WorkCategoryId) : null;
}

/**
 * Validates a reassignment request. null or "" clears it (back to the name rules).
 * Returns { ok: false } for anything that isn't a known category id.
 */
export function parseWorkCategoryInput(
  value: unknown,
): { ok: true; value: WorkCategoryId | null } | { ok: false } {
  if (value == null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };
  const id = value.trim().toLowerCase();
  if (!id) return { ok: true, value: null };
  return VALID_CATEGORY_IDS.has(id) ? { ok: true, value: id as WorkCategoryId } : { ok: false };
}

/** True for Postgres undefined_column (42703), e.g. price_book.work_category before migration 0067. */
export function isUndefinedColumnError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "42703") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /column .*does not exist/i.test(msg);
}

export const WORK_CATEGORY_UNAVAILABLE_MESSAGE =
  "Saving a category isn't available yet: the catalog update that adds stored categories hasn't been applied to the database. Products keep their automatic categories.";

export function workCategoryForItem(
  item: Pick<PriceBookItem, "product_name" | "trade" | "slot" | "sku" | "manufacturer"> & {
    work_category?: string | null;
  },
): WorkCategoryId {
  // R1.3: a stored shop reassignment wins over the name rules when valid.
  const stored = storedWorkCategory(item.work_category);
  if (stored) return stored;

  const explicit = decodeCategoryTrade(item.trade);
  if (explicit) return explicit;

  const source = priceBookSource(item);
  const byName = classifyProductName(item.product_name, {
    source,
    trade: plainTrade(item.trade),
    slot: item.slot,
  });
  if (byName !== "general") return byName;

  // If the product is explicitly a general/other item (dumpster, trip charge, cleanup, etc.), keep General / Other
  const cleanedLower = cleanDisplayName(item.product_name).toLowerCase();
  if (matchesAny(cleanedLower, GENERAL_OTHER_PATTERNS)) {
    return "general";
  }

  // For bulk JobNimbus/Painting Plus imports, unplaced items go to General / Other (R1.3)
  if (source === "Painting Plus" || source === "Gutters Plus" || source === "JobNimbus Import") {
    return "general";
  }

  return tradeFallbackCategory(item.trade) ?? "general";
}

// ---------------------------------------------------------------------------
// R2: Search & Complete Active Catalog CSV Export
// ---------------------------------------------------------------------------

export function matchesCatalogSearch(item: PriceBookItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const cat = workCategoryForItem(item);
  const catLabel = workCategoryLabel(cat).toLowerCase();
  const haystack = [
    cleanDisplayName(item.product_name),
    item.product_name,
    item.description ?? "",
    item.manufacturer ?? "",
    item.sku ?? "",
    item.color ?? "",
    item.unit ?? "",
    catLabel,
    cat,
  ]
    .join(" ")
    .toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  return terms.every((term) => haystack.includes(term));
}

export type CategoryGroup = {
  category: WorkCategory;
  items: PriceBookItem[];
};

export function groupCatalogByCategory(items: PriceBookItem[], query = ""): CategoryGroup[] {
  const buckets = new Map<WorkCategoryId, PriceBookItem[]>();
  for (const item of items) {
    if (item.active === false) continue;
    if (query && !matchesCatalogSearch(item, query)) continue;
    const catId = workCategoryForItem(item);
    const list = buckets.get(catId) ?? [];
    list.push(item);
    buckets.set(catId, list);
  }
  const groups: CategoryGroup[] = [];
  for (const category of WORK_CATEGORIES) {
    const rows = buckets.get(category.id);
    if (!rows || rows.length === 0) continue;
    rows.sort((a, b) =>
      cleanDisplayName(a.product_name).localeCompare(cleanDisplayName(b.product_name), undefined, {
        sensitivity: "base",
      }),
    );
    groups.push({ category, items: rows });
  }
  return groups;
}

function csvEscape(value: string | number | null | undefined): string {
  if (value == null) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * R2.3: Exports every active price_book row for the shop as CSV.
 * Columns: category, name, description, unit, cost, sell, manufacturer, sku, source
 */
export function exportCompleteCatalogCsv(items: PriceBookItem[]): string {
  const header = "category,name,description,unit,cost,sell,manufacturer,sku,source";
  const active = items.filter((item) => item.active !== false);
  const sorted = [...active].sort((a, b) => {
    const ca = workCategoryLabel(workCategoryForItem(a));
    const cb = workCategoryLabel(workCategoryForItem(b));
    if (ca !== cb) return ca.localeCompare(cb);
    return cleanDisplayName(a.product_name).localeCompare(cleanDisplayName(b.product_name), undefined, {
      sensitivity: "base",
    });
  });
  const lines = sorted.map((item) => {
    const category = workCategoryLabel(workCategoryForItem(item));
    const name = cleanDisplayName(item.product_name);
    const description = item.description ?? "";
    const unit = item.unit ?? "";
    const cost = item.cost == null ? "" : item.cost;
    const sell = item.sell == null ? "" : item.sell;
    const manufacturer = cleanDisplayManufacturer(item.manufacturer) ?? "";
    const sku = item.sku ?? "";
    const source = priceBookSource(item);
    return [category, name, description, unit, cost, sell, manufacturer, sku, source]
      .map(csvEscape)
      .join(",");
  });
  return [header, ...lines].join("\r\n");
}
