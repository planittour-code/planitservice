import type { PropertyPhoto, ProposalItem } from "./types";

// ---------------------------------------------------------------------------
// R6.4: Crossover logos stored backward-compatibly in proposals.logo_src (zero migration)
// ---------------------------------------------------------------------------

export type ProposalLogoSelection = {
  /** Primary logo (null = sending shop's default logo) */
  primary: string | null;
  /** Extra logos for crossover jobs (e.g. Gutters Plus + Painting Plus on one proposal) */
  extras: string[];
};

const MULTI_LOGO_PREFIX = "logos:";

/**
 * Parses proposals.logo_src into primary + extra crossover logos.
 * Backward compatible with plain URL / data:image strings and null.
 */
export function parseProposalLogos(raw?: string | null): ProposalLogoSelection {
  if (!raw || !raw.trim()) return { primary: null, extras: [] };
  const s = raw.trim();
  if (s.startsWith(MULTI_LOGO_PREFIX)) {
    try {
      const parsed = JSON.parse(s.slice(MULTI_LOGO_PREFIX.length)) as {
        primary?: string | null;
        extras?: string[];
      };
      const primary = typeof parsed.primary === "string" && parsed.primary.trim() ? parsed.primary.trim() : null;
      const extras = Array.isArray(parsed.extras)
        ? [...new Set(parsed.extras.filter((x): x is string => typeof x === "string" && x.trim().length > 0))]
            .filter((x) => x !== primary)
        : [];
      return { primary, extras };
    } catch {
      return { primary: null, extras: [] };
    }
  }
  // Defense in depth: anything that looks like the multi-logo encoding is never an image.
  if (/^logos:/i.test(s)) return { primary: null, extras: [] };
  return { primary: s, extras: [] };
}

/** True for image sources that are safe to put in an <img src>. */
export function isRenderableLogoSrc(src?: string | null): boolean {
  const s = (src ?? "").trim();
  if (!s || /^logos:/i.test(s)) return false;
  return s.startsWith("data:image/") || s.startsWith("/") || /^https?:\/\//i.test(s);
}

/**
 * The single image to use wherever only one proposal logo is shown (primary pick,
 * else the sending shop logo). Never returns a "logos:{...}" encoding.
 */
export function primaryProposalLogoSrc(proposalLogoSrc?: string | null, shopLogo?: string | null): string | null {
  const primary = parseProposalLogos(proposalLogoSrc).primary;
  if (isRenderableLogoSrc(primary)) return primary;
  return isRenderableLogoSrc(shopLogo) ? shopLogo!.trim() : null;
}

/**
 * Serializes primary + extra logos back into proposals.logo_src.
 * Uses plain string when no extras are chosen so legacy code stays 100% compatible.
 */
export function serializeProposalLogos(primary: string | null, extras: string[]): string | null {
  const cleanPrimary = primary?.trim() || null;
  const cleanExtras = [...new Set(extras.map((x) => x.trim()).filter(Boolean))].filter(
    (x) => x !== cleanPrimary,
  );
  if (cleanExtras.length === 0) return cleanPrimary;
  return MULTI_LOGO_PREFIX + JSON.stringify({ primary: cleanPrimary, extras: cleanExtras });
}

/**
 * Resolves the ordered list of logo srcs to display on a proposal.
 * Sending shop's logo is ALWAYS the default when no primary override is chosen (R6.4).
 */
export function resolvedProposalLogos(input: {
  shopLogo?: string | null;
  proposalLogoSrc?: string | null;
  fallbackLogo?: string | null;
}): string[] {
  const parsed = parseProposalLogos(input.proposalLogoSrc);
  const lead = parsed.primary || input.shopLogo?.trim() || input.fallbackLogo?.trim() || null;
  const out: string[] = [];
  if (isRenderableLogoSrc(lead)) out.push(lead!);
  for (const extra of parsed.extras) {
    if (isRenderableLogoSrc(extra) && !out.includes(extra)) out.push(extra);
  }
  return out;
}

// ---------------------------------------------------------------------------
// R6.5: Line photos (linked via property_photos.category = "line:<item_id>")
// ---------------------------------------------------------------------------

export const LINE_PHOTO_CATEGORY_PREFIX = "line:";

export function isLinePhoto(photo: { category?: string | null }): boolean {
  return (photo.category ?? "").trim().startsWith(LINE_PHOTO_CATEGORY_PREFIX);
}

/** Friendly gallery badge for a photo category; never shows a raw "line:<id>". */
export function photoCategoryLabel(category?: string | null): string {
  const c = (category ?? "").trim();
  if (c.startsWith(LINE_PHOTO_CATEGORY_PREFIX)) return "Proposal line";
  return c;
}

export function linePhotoCategory(itemId: string): string {
  return `${LINE_PHOTO_CATEGORY_PREFIX}${itemId}`;
}

/**
 * Finds photos attached to a specific proposal line from the property's photo gallery.
 * Supports explicit "line:<itemId>" links plus caption-matched "job" photos from older quotes.
 */
export function photosForProposalLine(
  item: Pick<ProposalItem, "id" | "name">,
  housePhotos: readonly PropertyPhoto[],
): PropertyPhoto[] {
  const key = linePhotoCategory(item.id);
  const exact = housePhotos.filter((ph) => ph.category === key);
  if (exact.length > 0) return exact;
  const nameLower = item.name.trim().toLowerCase();
  if (!nameLower) return [];
  return housePhotos.filter(
    (ph) => ph.category === "job" && (ph.caption ?? "").trim().toLowerCase() === nameLower,
  );
}

// ---------------------------------------------------------------------------
// R6.6 & R6.7: Live Street View confirmation stored in property_facts (zero migration)
// Per Google Maps Platform Terms of Service §3.2.3(a)-(b), Street View imagery
// is NOT stored or cached; it is rendered live and only the shop's confirmation
// state is persisted in property_facts.
// ---------------------------------------------------------------------------

export const STREET_VIEW_CONFIRM_FACT_KEY = "street_view_front_status";

export type StreetViewStatus = "pending" | "confirmed" | "rejected";

export function parseStreetViewStatus(facts: readonly { field_key: string; value: string }[]): StreetViewStatus {
  const row = facts.find((f) => f.field_key === STREET_VIEW_CONFIRM_FACT_KEY);
  const v = row?.value?.trim().toLowerCase();
  if (v === "confirmed") return "confirmed";
  if (v === "rejected") return "rejected";
  return "pending";
}
