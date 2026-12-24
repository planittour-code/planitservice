import type { PriceBookItem } from "./book";
import { cleanDisplayName, workCategoryForItem, type WorkCategoryId } from "./catalog";
import type { EstimateLine } from "./estimate-lines";

// ---------------------------------------------------------------------------
// R4.3: Measuring Phase A — typed measurements drive line quantities by unit
// ---------------------------------------------------------------------------

export type TypedMeasurements = {
  /** Linear feet (e.g. gutter run, fascia, drip edge) */
  linearFt?: number | null;
  /** Square feet (e.g. exterior paint wall area, siding, deck, flooring) */
  squareFt?: number | null;
  /** Roofing squares (1 square = 100 sq ft) */
  squares?: number | null;
  /** Discrete counts (e.g. downspouts, windows, doors, rooms, items) */
  count?: number | null;
};

export type MeasurementUnitKind = "linearFt" | "squareFt" | "squares" | "count" | null;

export function classifyMeasurementUnit(unit?: string | null): MeasurementUnitKind {
  const u = (unit ?? "").trim().toLowerCase();
  if (!u) return null;
  if (/^(lf|lin\.?\s*ft|linear\s*f(?:ee)?t|ft|feet|foot)$/.test(u)) return "linearFt";
  if (/^(sf|sq\.?\s*ft|sqft|square\s*f(?:ee)?t)$/.test(u)) return "squareFt";
  if (/^(sq|sqs|square|squares)$/.test(u)) return "squares";
  if (/^(ea|each|unit|units|ct|count|item|items|pc|pcs|piece|pieces|window|windows|door|doors|room|rooms|downspout|downspouts)$/.test(u)) {
    return "count";
  }
  return null;
}

/**
 * Returns the quantity implied by typed measurements for a given unit.
 * If squares isn't entered directly but squareFt is, converts squareFt / 100 (rounded to 1 decimal).
 */
export function quantityFromMeasurements(
  unit: string | null | undefined,
  m: TypedMeasurements,
): number | null {
  const kind = classifyMeasurementUnit(unit);
  if (!kind) return null;
  const valid = (v: number | null | undefined) =>
    typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

  if (kind === "linearFt") return valid(m.linearFt);
  if (kind === "squareFt") return valid(m.squareFt);
  if (kind === "squares") {
    const direct = valid(m.squares);
    if (direct != null) return direct;
    const sf = valid(m.squareFt);
    return sf != null ? Math.round((sf / 100) * 10) / 10 : null;
  }
  if (kind === "count") return valid(m.count);
  return null;
}

/**
 * Applies typed measurements to a list of EstimateLines by matching each line's unit.
 * Lines whose unit has no matching typed measurement keep their existing qty untouched.
 */
export function applyMeasurementsToLines(
  lines: EstimateLine[],
  m: TypedMeasurements,
): { lines: EstimateLine[]; updatedCount: number } {
  let updatedCount = 0;
  const next = lines.map((line) => {
    const q = quantityFromMeasurements(line.unit, m);
    if (q == null) return line;
    const nextQty = String(q);
    if (nextQty === line.qty) return line;
    updatedCount += 1;
    return { ...line, qty: nextQty };
  });
  return { lines: next, updatedCount };
}

/**
 * Extracts typed measurements from free-text job descriptions (e.g. "140 lf gutters, 2400 sf paint, 22 sq roof, 4 downspouts").
 */
export function parseMeasurementsFromText(text: string): TypedMeasurements {
  const out: TypedMeasurements = {};
  const lf = text.match(/(\d+(?:\.\d+)?)\s*(?:lf|lin\.?\s*ft|linear\s*f(?:ee)?t|feet|ft)\b/i);
  if (lf) out.linearFt = Number(lf[1]);

  const sf = text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:sf|sq\.?\s*ft|sqft|square\s*f(?:ee)?t)\b/i);
  if (sf) out.squareFt = Number(sf[1].replace(/,/g, ""));

  const sq = text.match(/(\d+(?:\.\d+)?)\s*(?:squares?|sqs?)\b/i);
  if (sq) out.squares = Number(sq[1]);

  const ct = text.match(
    /(\d+)\s*(?:ea|each|windows?|doors?|rooms?|downspouts?|corners?|elbows?|basins?|units?)\b/i,
  );
  if (ct) out.count = Number(ct[1]);

  return out;
}

// ---------------------------------------------------------------------------
// R4.2: Review-first price-book matcher (deterministic; no external paid AI)
// ---------------------------------------------------------------------------

export type SuggestedLine = {
  bookItem: PriceBookItem;
  category: WorkCategoryId;
  displayName: string;
  unit: string;
  qty: number;
  /** Strictly from the shop's own price book (sell ?? cost ?? 0). Never invented. */
  unitPrice: number;
  unitCost: number | null;
  score: number;
  reasons: string[];
};

export type ProposalSuggestion = {
  engine: "deterministic-price-book";
  suggestedCategory: WorkCategoryId | null;
  detectedMeasurements: TypedMeasurements;
  lines: SuggestedLine[];
};

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "for", "of", "to", "in", "on", "at", "with", "by",
  "from", "need", "needs", "want", "wants", "replace", "install", "new", "old", "house",
  "home", "job", "quote", "proposal", "estimate", "work", "please", "add", "some", "all",
  "front", "back", "side", "left", "right", "around", "about", "approx", "approximately",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ""))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function stem(token: string): string {
  if (token.length > 4 && token.endsWith("ing")) return token.slice(0, -3);
  if (token.length > 4 && token.endsWith("es")) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith("s")) return token.slice(0, -1);
  return token;
}

/**
 * Review-first proposal assist:
 * Given a short job description, optional saved property facts, optional last job summary,
 * and typed measurements, suggests ONLY lines from the shop's own active price_book.
 * Never invents prices outside the price book and never sends a proposal.
 */
export function suggestLinesFromPriceBook(input: {
  description: string;
  book: PriceBookItem[];
  propertyFacts?: Record<string, string>;
  lastJobTitle?: string | null;
  measurements?: TypedMeasurements;
  limit?: number;
}): ProposalSuggestion {
  const activeBook = input.book.filter((b) => b.active !== false);
  const desc = input.description.trim();
  const parsedFromText = parseMeasurementsFromText(desc);
  const mergedMeasurements: TypedMeasurements = {
    linearFt: input.measurements?.linearFt ?? parsedFromText.linearFt ?? null,
    squareFt: input.measurements?.squareFt ?? parsedFromText.squareFt ?? null,
    squares: input.measurements?.squares ?? parsedFromText.squares ?? null,
    count: input.measurements?.count ?? parsedFromText.count ?? null,
  };

  // Combine description + relevant property facts + last job title as context
  const factText = Object.entries(input.propertyFacts ?? {})
    .filter(([, v]) => Boolean(v?.trim()))
    .map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`)
    .join(" ");

  const descTokens = tokenize(desc).map(stem);
  const contextTokens = tokenize([factText, input.lastJobTitle ?? ""].join(" ")).map(stem);
  if (descTokens.length === 0 && contextTokens.length === 0) {
    return {
      engine: "deterministic-price-book",
      suggestedCategory: null,
      detectedMeasurements: mergedMeasurements,
      lines: [],
    };
  }

  const descSet = new Set(descTokens);
  const ctxSet = new Set(contextTokens);
  const descLower = desc.toLowerCase();

  const categoryVotes = new Map<WorkCategoryId, number>();
  const scored: SuggestedLine[] = [];

  for (const item of activeBook) {
    const displayName = cleanDisplayName(item.product_name);
    const cat = workCategoryForItem(item);
    const nameTokens = tokenize(displayName).map(stem);
    const extraTokens = tokenize([item.description ?? "", item.manufacturer ?? "", cat].join(" ")).map(stem);

    let score = 0;
    const reasons: string[] = [];

    // Direct phrase match
    if (displayName.length >= 4 && descLower.includes(displayName.toLowerCase())) {
      score += 12;
      reasons.push("Exact name match");
    }

    // Token matches in product name (high weight)
    let nameHits = 0;
    for (const tok of nameTokens) {
      if (descSet.has(tok)) {
        score += 4;
        nameHits += 1;
      } else if (ctxSet.has(tok)) {
        score += 1;
      }
    }
    if (nameHits > 0) {
      reasons.push(`Matches ${nameHits} keyword${nameHits === 1 ? "" : "s"} in name`);
    }

    // Token matches in description / category
    let extraHits = 0;
    for (const tok of extraTokens) {
      if (descSet.has(tok)) {
        score += 1.5;
        extraHits += 1;
      }
    }
    if (extraHits > 0 && nameHits === 0) {
      reasons.push("Matches scope description");
    }

    // Slight boost if item has a price set in the shop's price book
    if (score > 0 && (item.sell != null || item.cost != null)) {
      score += 0.5;
    }

    if (score < 3) continue;

    categoryVotes.set(cat, (categoryVotes.get(cat) ?? 0) + score);

    const qty = quantityFromMeasurements(item.unit, mergedMeasurements) ?? 1;
    const unitPrice = item.sell != null ? item.sell : item.cost != null ? item.cost : 0;

    scored.push({
      bookItem: item,
      category: cat,
      displayName,
      unit: item.unit || "ea",
      qty,
      unitPrice,
      unitCost: item.cost ?? null,
      score,
      reasons,
    });
  }

  scored.sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName));

  let suggestedCategory: WorkCategoryId | null = null;
  let bestCatScore = 0;
  for (const [cat, s] of categoryVotes.entries()) {
    if (s > bestCatScore) {
      bestCatScore = s;
      suggestedCategory = cat;
    }
  }

  return {
    engine: "deterministic-price-book",
    suggestedCategory,
    detectedMeasurements: mergedMeasurements,
    lines: scored.slice(0, input.limit ?? 10),
  };
}
