import type { Sql } from "@/lib/db";

/** Shown when someone types a street that already belongs to another household. */
export const CLAIMED_ADDRESS_MESSAGE =
  "This address has been claimed. Double-check the address.";

/** Extra note under the wall. No owner names or emails. */
export const CLAIMED_ADDRESS_NOTE =
  "Each Property Record belongs to one household. Confirm this is your street. If it is already on file, ask the owner or the shop for the invite instead of opening a second record.";

export function normalizeStreetKey(line: string) {
  return line
    .toLowerCase()
    .replace(/[.,#]/g, " ")
    .replace(/\b(northwest|northeast|southwest|southeast)\b/g, (m) =>
      m === "northwest" ? "nw" : m === "northeast" ? "ne" : m === "southwest" ? "sw" : "se",
    )
    .replace(/\b(street|st)\b/g, "st")
    .replace(/\b(road|rd)\b/g, "rd")
    .replace(/\b(drive|dr)\b/g, "dr")
    .replace(/\b(court|ct)\b/g, "ct")
    .replace(/\b(avenue|ave)\b/g, "ave")
    .replace(/\b(lane|ln)\b/g, "ln")
    .replace(/\b(boulevard|blvd)\b/g, "blvd")
    .replace(/\s+/g, " ")
    .trim();
}

export function zipKey(zip: string) {
  const z = zip.trim().slice(0, 5);
  if (!z || z === "—" || z === "-") return "";
  return z.toLowerCase();
}

export function addressKey(line: string, zip: string) {
  return `${normalizeStreetKey(line)}|${zipKey(zip)}`;
}

export function sameAddress(
  a: { address_line: string; zip: string },
  b: { address_line: string; zip: string },
) {
  return addressKey(a.address_line, a.zip) === addressKey(b.address_line, b.zip);
}

const DIRECTIONALS: Record<string, string> = {
  n: "n",
  north: "n",
  s: "s",
  south: "s",
  e: "e",
  east: "e",
  w: "w",
  west: "w",
  ne: "ne",
  northeast: "ne",
  nw: "nw",
  northwest: "nw",
  se: "se",
  southeast: "se",
  sw: "sw",
  southwest: "sw",
};

const STREET_TYPES: Record<string, string> = {
  st: "st", str: "st", street: "st",
  rd: "rd", road: "rd",
  dr: "dr", drv: "dr", drive: "dr",
  ave: "ave", av: "ave", avenue: "ave",
  blvd: "blvd", boulevard: "blvd",
  ln: "ln", lane: "ln",
  ct: "ct", court: "ct",
  pkwy: "pkwy", pky: "pkwy", parkway: "pkwy",
  hwy: "hwy", highway: "hwy",
  cir: "cir", circle: "cir",
  pl: "pl", place: "pl",
  ter: "ter", terr: "ter", terrace: "ter",
  way: "way",
  trl: "trl", trail: "trl",
  sq: "sq", square: "sq",
  aly: "aly", alley: "aly",
  pt: "pt", point: "pt",
  xing: "xing", crossing: "xing",
  cv: "cv", cove: "cv",
  run: "run",
  pike: "pike",
  walk: "walk",
};

const UNIT_WORDS = "apartment|apt|unit|suite|ste|bldg|building|fl|floor|rm|room|lot|spc|space";

export type ParsedStreet = {
  number: string;
  name: string;
  /** Canonical street type, or "" when the line has none. */
  type: string;
  /** Canonical directional (n, se, ...), or "" when the line has none. */
  dir: string;
  unit: string;
};

/**
 * Splits a street line into house number, core street name, street type, directional and unit.
 * Case, punctuation, spacing, "Road/Rd", "Southeast/S.E./SE" and "Apt 4/#4/Unit 4" all collapse.
 * Returns null when there is no leading house number to anchor on.
 */
export function parseStreet(line: string): ParsedStreet | null {
  let text = line.toLowerCase().replace(/[\u2010-\u2015]/g, "-");
  let unit = "";
  const unitRe = new RegExp(
    String.raw`(?:^|[\s,])(?:(?:${UNIT_WORDS})\.?\s*#?\s*|#\s*)([a-z0-9][a-z0-9-]*)\s*$`,
  );
  const unitMatch = text.match(unitRe);
  if (unitMatch && unitMatch.index !== undefined) {
    unit = unitMatch[1].replace(/-/g, "");
    text = text.slice(0, unitMatch.index);
  }
  const tokens = text
    .replace(/[.]/g, "")
    .replace(/[,#]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const number = tokens[0] ?? "";
  if (!/^\d+[a-z]?$/.test(number)) return null;
  let rest = tokens.slice(1);
  // "S E" / "N W" written as two letters.
  const joinPair = (a: string | undefined, b: string | undefined) =>
    a && b && /^[ns]$/.test(a) && /^[ew]$/.test(b) ? a + b : null;
  if (rest.length > 2) {
    const head = joinPair(rest[0], rest[1]);
    if (head) rest = [head, ...rest.slice(2)];
    const tail = joinPair(rest[rest.length - 2], rest[rest.length - 1]);
    if (tail) rest = [...rest.slice(0, -2), tail];
  }
  let dir = "";
  if (rest.length > 1 && DIRECTIONALS[rest[0]]) {
    dir = DIRECTIONALS[rest[0]];
    rest = rest.slice(1);
  }
  if (rest.length > 1 && DIRECTIONALS[rest[rest.length - 1]]) {
    const tail = DIRECTIONALS[rest[rest.length - 1]];
    if (dir && dir !== tail) {
      // "N Main St S": keep both as one value so it can never match a different single directional.
      dir = dir + tail;
    } else {
      dir = tail;
    }
    rest = rest.slice(0, -1);
  }
  let type = "";
  if (rest.length > 1 && STREET_TYPES[rest[rest.length - 1]]) {
    type = STREET_TYPES[rest[rest.length - 1]];
    rest = rest.slice(0, -1);
  }
  // A directional can also sit between the name and the type: "Powers Ferry SE Rd".
  if (!dir && type && rest.length > 1 && DIRECTIONALS[rest[rest.length - 1]]) {
    dir = DIRECTIONALS[rest[rest.length - 1]];
    rest = rest.slice(0, -1);
  }
  const name = rest.map((t) => STREET_TYPES[t] ?? t).join(" ");
  if (!name) return null;
  return { number, name, type, dir, unit };
}

/**
 * Same house, forgiving about formatting. Hard rules: the house number and core street name
 * must be equal. Street type, directional and unit are compared only when BOTH sides have one;
 * a side that lacks a directional or type is not penalized, but two different directionals
 * (NE vs SE) are two different houses.
 */
export function streetsMatch(a: string, b: string): boolean {
  const pa = parseStreet(a);
  const pb = parseStreet(b);
  if (!pa || !pb) return normalizeStreetKey(a) === normalizeStreetKey(b);
  if (pa.number !== pb.number || pa.name !== pb.name) return false;
  if (pa.type && pb.type && pa.type !== pb.type) return false;
  if (pa.dir && pb.dir && pa.dir !== pb.dir) return false;
  if (pa.unit && pb.unit && pa.unit !== pb.unit) return false;
  return true;
}

/** Same property: forgiving street match, and the 5-digit ZIP must agree when both sides have one. */
export function claimedAddressMatch(
  a: { address_line: string; zip: string },
  b: { address_line: string; zip: string },
) {
  if (!streetsMatch(a.address_line, b.address_line)) return false;
  const za = zipKey(a.zip);
  const zb = zipKey(b.zip);
  if (!za || !zb) return true;
  return za === zb;
}

function cityKey(city: string | null | undefined) {
  const c = (city ?? "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  return c === "" ? "" : c;
}

/** One key per distinct physical property, so duplicate records of one house count once. */
function propertyKey(row: { address_line: string; zip: string }) {
  const p = parseStreet(row.address_line);
  const base = p ? [p.number, p.name, p.dir, p.unit].join("|") : normalizeStreetKey(row.address_line);
  return base + "|" + zipKey(row.zip);
}

export type AddressResolution<T> =
  | { kind: "match"; row: T }
  | { kind: "ambiguous"; rows: T[] }
  | { kind: "none" };

/**
 * Finds the one stored row that is this address. With a ZIP on both sides the answer is
 * definite. When the submitted ZIP (or the stored one) is missing, it only matches if exactly
 * one distinct property fits (the city has to agree when both sides give one). Two or more
 * distinct fits is "ambiguous", and callers must treat that as no safe match.
 */
export function resolveAddressMatch<T extends { address_line: string; zip: string; city?: string | null }>(
  rows: T[],
  target: { address_line: string; zip: string; city?: string | null },
): AddressResolution<T> {
  const tz = zipKey(target.zip);
  const tc = cityKey(target.city);
  const fits = rows.filter((row) => {
    if (!claimedAddressMatch(row, target)) return false;
    // A ZIP on both sides settles it. Otherwise the city has to agree when both give one.
    const zipConfirmed = Boolean(tz && zipKey(row.zip));
    const rc = cityKey(row.city);
    return zipConfirmed || !tc || !rc || tc === rc;
  });
  if (fits.length === 0) return { kind: "none" };
  const strong = tz ? fits.filter((row) => zipKey(row.zip) === tz) : [];
  if (strong.length > 0) return { kind: "match", row: strong[0] };
  const distinct = new Set(fits.map(propertyKey));
  if (distinct.size === 1) return { kind: "match", row: fits[0] };
  return { kind: "ambiguous", rows: fits };
}

export async function findClaimedByOther(
  sql: Sql,
  input: {
    addressLine: string;
    zip?: string;
    userId?: string | null;
    exceptPropertyId?: string | null;
  },
): Promise<{ id: string } | null> {
  const street = input.addressLine.trim();
  if (street.length < 3) return null;
  const zip5 = zipKey(input.zip ?? "");
  const except = input.exceptPropertyId ?? "";
  const userId = input.userId ?? "";
  type ClaimRow = { id: string; address_line: string; zip: string };
  // Narrow in SQL (house number, then ZIP or a street-name word), then match in app code, so
  // "Rd/Road" and "SE" differences are forgiven without a schema change or a new index.
  const parsed = parseStreet(street);
  const numberLike = parsed ? parsed.number + "%" : "";
  const wordLike = parsed
    ? "%" + (parsed.name.split(" ").sort((x, y) => y.length - x.length)[0] ?? "") + "%"
    : "";
  let rows: ClaimRow[] = [];
  if (zip5 && parsed) {
    rows = await sql<ClaimRow>`
      select id, address_line, zip from properties
      where homeowner_user_id is not null
        and (left(trim(zip), 5) = ${zip5} or trim(zip) in (${""}, ${"—"}, ${"-"}))
        and lower(address_line) like ${numberLike}
        and (homeowner_user_id <> ${userId} or ${userId} = ${""})
        and (id <> ${except} or ${except} = ${""})
      limit 200
    `;
  } else if (zip5) {
    rows = await sql<ClaimRow>`
      select id, address_line, zip from properties
      where homeowner_user_id is not null
        and left(trim(zip), 5) = ${zip5}
        and (homeowner_user_id <> ${userId} or ${userId} = ${""})
        and (id <> ${except} or ${except} = ${""})
      limit 200
    `;
  } else {
    const like = parsed ? numberLike : street.toLowerCase().slice(0, 24) + "%";
    rows = await sql<ClaimRow>`
      select id, address_line, zip from properties
      where homeowner_user_id is not null
        and lower(address_line) like ${like}
        and (${wordLike} = ${""} or lower(address_line) like ${wordLike})
        and (homeowner_user_id <> ${userId} or ${userId} = ${""})
        and (id <> ${except} or ${except} = ${""})
      limit 200
    `;
  }
  const needle = { address_line: street, zip: input.zip ?? "" };
  const hit = rows.find((row) => claimedAddressMatch(row, needle));
  return hit ? { id: hit.id } : null;
}

export type HouseholdFile = {
  id: string;
  invite_token: string;
  address_line: string;
  city?: string | null;
  zip: string;
  homeowner_user_id: string | null;
};

export type ProjectLeadPlan =
  | {
      kind: "attach";
      file: HouseholdFile;
      /** Hand back the record's private invite link and let the request update its facts. */
      verifiedOwner: boolean;
    }
  | { kind: "new-file" }
  /** Claimed by someone else, or too ambiguous to attach safely: the shop gets the lead, nothing else is touched. */
  | { kind: "lead-only"; reason: "claimed" | "ambiguous" };

/**
 * Where a public estimate request goes. Never a dead end:
 * - a Property Record at this address that matches the submitter (email or signed-in account)
 *   gets the request attached;
 * - a claimed address with no match still reaches the shop, as a lead only: no second record
 *   is opened and nothing on the existing record is read or changed;
 * - otherwise a fresh record is opened, as before.
 * Private data (the record's invite link, fact overwrites) is only used when the record is
 * unclaimed or the signed-in user is its owner.
 */
export function planProjectLead(input: {
  files: HouseholdFile[];
  address: { address_line: string; zip: string; city?: string | null };
  userId?: string | null;
  claimedByOther: boolean;
}): ProjectLeadPlan {
  const found = resolveAddressMatch(input.files, input.address);
  // No ZIP and more than one possible house: attaching could expose or alter the wrong record,
  // and opening a new record could duplicate one. Keep it to a shop lead.
  if (found.kind === "ambiguous") return { kind: "lead-only", reason: "ambiguous" };
  if (found.kind === "match") {
    const file = found.row;
    const verifiedOwner =
      !file.homeowner_user_id || (Boolean(input.userId) && file.homeowner_user_id === input.userId);
    return { kind: "attach", file, verifiedOwner };
  }
  return input.claimedByOther ? { kind: "lead-only", reason: "claimed" } : { kind: "new-file" };
}

/** Public estimate form: the address has a record, but the request still goes through. */
export const RETURNING_ADDRESS_MESSAGE = "This address already has a Property Record.";

export const RETURNING_ADDRESS_NOTE =
  "You can still send this request. Sign in afterward to see it in your record.";

export function assertAddressAvailable(hit: { id: string } | null) {
  if (hit) throw new Error(CLAIMED_ADDRESS_MESSAGE);
}
