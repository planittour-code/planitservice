/**
 * Parse a pasted single-line (or multi-line, Google Maps style) address into
 * { addressLine, city, state, zip }. Pure and dependency-free so wizards and
 * tests can share it. Never throws; unknown pieces come back as "".
 */

export type ParsedAddress = {
  addressLine: string;
  city: string;
  state: string;
  zip: string;
};

const STATE_NAMES: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
  "district of columbia": "DC",
  "washington dc": "DC",
  "washington d.c.": "DC",
};

const STATE_ABBRS = new Set([...Object.values(STATE_NAMES), "PR", "VI", "GU", "AS", "MP"]);

const STREET_SUFFIXES = new Set([
  "st",
  "street",
  "rd",
  "road",
  "dr",
  "drive",
  "ave",
  "avenue",
  "blvd",
  "boulevard",
  "ln",
  "lane",
  "ct",
  "court",
  "cir",
  "circle",
  "way",
  "pkwy",
  "parkway",
  "pl",
  "place",
  "ter",
  "terrace",
  "trl",
  "trail",
  "hwy",
  "highway",
  "sq",
  "square",
  "loop",
  "pike",
  "aly",
  "alley",
  "xing",
  "crossing",
  "pt",
  "point",
  "row",
  "run",
  "walk",
  "crescent",
  "cres",
  "cv",
  "cove",
  "pass",
  "path",
  "plz",
  "plaza",
  "bnd",
  "bend",
]);

const DIRECTIONALS = new Set(["n", "s", "e", "w", "ne", "nw", "se", "sw"]);

function stateCode(value: string): string {
  const t = value.trim().replace(/\.$/, "");
  if (/^[A-Za-z]{2}$/.test(t) && STATE_ABBRS.has(t.toUpperCase())) return t.toUpperCase();
  return STATE_NAMES[t.toLowerCase().replace(/\s+/g, " ")] ?? "";
}

function cleanPiece(value: string) {
  return value
    .replace(/\s+/g, " ")
    .replace(/^[,\s]+|[,\s]+$/g, "")
    .trim();
}

/** Pull a trailing state (abbr or full name) off a piece like "GA" or "Marietta GA". */
function takeTrailingState(piece: string): { rest: string; state: string } {
  const words = cleanPiece(piece).split(" ").filter(Boolean);
  // Full names can be two words ("New York", "North Carolina").
  for (const n of [3, 2, 1]) {
    if (words.length < n) continue;
    const code = stateCode(words.slice(words.length - n).join(" "));
    if (code) return { rest: words.slice(0, words.length - n).join(" "), state: code };
  }
  return { rest: words.join(" "), state: "" };
}

/**
 * Split "129 Powers Ferry Rd Marietta" into street + city when there is no comma.
 * Uses the last street suffix (Rd, Dr, St…) as the boundary.
 */
function splitStreetAndCity(text: string): { addressLine: string; city: string } {
  const words = cleanPiece(text).split(" ").filter(Boolean);
  let cut = -1;
  for (let i = 1; i < words.length - 1; i++) {
    const w = words[i]!.toLowerCase().replace(/\.$/, "");
    if (STREET_SUFFIXES.has(w)) cut = i;
  }
  if (cut >= 0) {
    // Keep a trailing directional with the street: "Peachtree St NE Atlanta".
    const next = words[cut + 1]?.toLowerCase().replace(/\.$/, "") ?? "";
    if (DIRECTIONALS.has(next) && cut + 2 < words.length) cut += 1;
    return { addressLine: words.slice(0, cut + 1).join(" "), city: words.slice(cut + 1).join(" ") };
  }
  return { addressLine: words.join(" "), city: "" };
}

export function parsePastedAddress(raw: string): ParsedAddress {
  const out: ParsedAddress = { addressLine: "", city: "", state: "", zip: "" };
  let text = String(raw ?? "")
    .replace(/[\r\n]+/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return out;

  // Drop a trailing country.
  text = text.replace(/,?\s*(usa|u\.s\.a\.|united states( of america)?|us)\.?$/i, "").trim();

  // ZIP (keep ZIP+4) at the end.
  const zipMatch = text.match(/[\s,]+(\d{5})(?:[-\s](\d{4}))?\s*$/);
  if (zipMatch && zipMatch.index !== undefined) {
    out.zip = zipMatch[2] ? `${zipMatch[1]}-${zipMatch[2]}` : zipMatch[1]!;
    text = text.slice(0, zipMatch.index).trim();
  } else if (/^\d{5}(-\d{4})?$/.test(text)) {
    out.zip = text;
    return out;
  }

  let parts = text.split(",").map(cleanPiece).filter(Boolean);

  // State: last comma piece, or trailing word(s) of the last piece.
  if (parts.length) {
    const last = parts[parts.length - 1]!;
    const whole = stateCode(last);
    if (whole) {
      out.state = whole;
      parts = parts.slice(0, -1);
    } else {
      const { rest, state } = takeTrailingState(last);
      if (state) {
        out.state = state;
        if (rest) parts[parts.length - 1] = rest;
        else parts = parts.slice(0, -1);
      }
    }
  }

  if (parts.length >= 2) {
    out.city = parts[parts.length - 1]!;
    out.addressLine = parts.slice(0, -1).join(", ");
  } else if (parts.length === 1) {
    const only = parts[0]!;
    const hadComma = text.includes(",");
    if (hadComma && out.state) {
      // "Marietta, GA 30067": one piece left, and it reads as a city only if it
      // has no house number.
      if (/^\d/.test(only)) out.addressLine = only;
      else out.city = only;
    } else {
      const split = splitStreetAndCity(only);
      out.addressLine = split.addressLine;
      out.city = split.city;
    }
  }
  return out;
}

export function formatParsedAddress(p: ParsedAddress) {
  const tail = [p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [p.addressLine, tail].filter(Boolean).join(", ");
}
