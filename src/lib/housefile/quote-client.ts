// Start a Quote client details: never the shop's own people, and fill-in-the-blanks
// from the shop's saved records (properties, past proposals, bookings).
import { normalizeStreetKey, streetsMatch, zipKey } from "./address-claim";

/** Placeholder client values the wizard writes for drafts saved without a client. */
export const DRAFT_CLIENT_EMAIL = "draft@planitservice.local";
const PLACEHOLDER_NAMES = new Set(["", "homeowner", "owner", "unnamed client"]);

export type ShopPeople = {
  /** Lower-cased emails of the signed-in user, the shop, and its team. */
  emails: string[];
  /** Lower-cased names of the signed-in user and the shop's team. */
  names: string[];
};

export type QuoteClientRecord = {
  /** Shop property id when the record is one of the shop's houses; null for bookings. */
  propertyId: string | null;
  source: "property" | "booking";
  addressLine: string;
  city: string;
  state: string;
  zip: string;
  name: string;
  email: string;
  phone: string;
};

export type QuoteClientFields = {
  addressLine: string;
  city: string;
  state: string;
  zip: string;
  name: string;
  email: string;
  phone: string;
};

const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

export function isPlaceholderClientEmail(email: string | null | undefined) {
  const e = lower(email);
  return !e || e === DRAFT_CLIENT_EMAIL;
}

export function isShopEmail(email: string | null | undefined, shop: ShopPeople) {
  const e = lower(email);
  return Boolean(e) && shop.emails.includes(e);
}

/** The stored client is one of the shop's own people (by email, or by name with no client email). */
export function isShopPerson(
  client: { name?: string | null; email?: string | null },
  shop: ShopPeople,
) {
  if (isShopEmail(client.email, shop)) return true;
  const name = lower(client.name);
  return isPlaceholderClientEmail(client.email) && Boolean(name) && shop.names.includes(name);
}

/**
 * Client name/email to show for a saved record. Blank when the stored client is the
 * shop itself, or a draft placeholder, so the contractor types the real client.
 */
export function clientFromRecord(
  record: { name?: string | null; email?: string | null },
  shop: ShopPeople,
): { name: string; email: string } {
  if (isShopPerson(record, shop)) return { name: "", email: "" };
  const name = (record.name ?? "").trim();
  const email = (record.email ?? "").trim();
  return {
    name: PLACEHOLDER_NAMES.has(name.toLowerCase()) ? "" : name,
    email: isPlaceholderClientEmail(email) ? "" : email,
  };
}

/** Minimal SQL surface (tagged template), satisfied by the app db and PGLite. */
export type QuoteSql = {
  <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]>;
};

/** Emails and names that belong to the shop, never to a client. */
export async function shopPeopleFor(
  sql: QuoteSql,
  company: { id: string; email?: string | null; user_id?: string | null },
  session: { userId?: string | null; email?: string | null },
): Promise<ShopPeople> {
  const emails = new Set<string>();
  const names = new Set<string>();
  const addEmail = (v: string | null | undefined) => {
    const e = lower(v);
    if (e.includes("@")) emails.add(e);
  };
  const addName = (v: string | null | undefined) => {
    const n = lower(v);
    if (n) names.add(n);
  };
  addEmail(session.email);
  addEmail(company.email);
  const members = await sql<{ email: string | null; user_id: string | null }>`
    select email, user_id from company_members where company_id = ${company.id}
  `;
  for (const m of members) addEmail(m.email);
  const ids = [
    ...new Set(
      [session.userId, company.user_id, ...members.map((m) => m.user_id)].filter(
        (v): v is string => Boolean(v),
      ),
    ),
  ];
  for (const id of ids) {
    const users = await sql<{ name: string | null; email: string | null }>`
      select name, email from "user" where id = ${id} limit 1
    `;
    for (const u of users) {
      addEmail(u.email);
      addName(u.name);
    }
  }
  return { emails: [...emails], names: [...names] };
}

type PropertyRow = {
  id: string;
  address_line: string;
  city: string | null;
  state: string | null;
  zip: string | null;
  homeowner_name: string | null;
  homeowner_email: string | null;
  homeowner_phone: string | null;
  created_at: string;
};

type BookingRow = {
  id: string;
  address_line: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
};

function clean(v: string | null | undefined) {
  const s = (v ?? "").trim();
  return s === "—" ? "" : s;
}

/**
 * Saved client records for ONE shop. Every query filters on company_id, so
 * nothing from another shop (or the household company) is ever returned.
 */
export async function loadShopClientRecords(
  sql: QuoteSql,
  companyId: string,
  shop: ShopPeople,
): Promise<QuoteClientRecord[]> {
  const properties = await sql<PropertyRow>`
    select id, address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_phone, created_at
    from properties
    where company_id = ${companyId}
    order by created_at desc
  `;
  const bookings = await sql<BookingRow>`
    select id, address_line, name, email, phone
    from shop_bookings
    where company_id = ${companyId}
    order by created_at desc
  `;
  const out: QuoteClientRecord[] = [];
  const seen = new Set<string>();
  for (const p of properties) {
    const client = clientFromRecord({ name: p.homeowner_name, email: p.homeowner_email }, shop);
    const rec: QuoteClientRecord = {
      propertyId: p.id,
      source: "property",
      addressLine: clean(p.address_line),
      city: clean(p.city),
      state: clean(p.state),
      zip: clean(p.zip),
      name: client.name,
      email: client.email,
      phone: clean(p.homeowner_phone),
    };
    seen.add(recordKey(rec));
    out.push(rec);
  }
  for (const b of bookings) {
    const client = clientFromRecord({ name: b.name, email: b.email }, shop);
    const rec: QuoteClientRecord = {
      propertyId: null,
      source: "booking",
      addressLine: clean(b.address_line),
      city: "",
      state: "",
      zip: "",
      name: client.name,
      email: client.email,
      phone: clean(b.phone),
    };
    const key = recordKey(rec);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(rec);
  }
  return out;
}

function recordKey(r: QuoteClientRecord) {
  return [normalizeStreetKey(r.addressLine), lower(r.email) || lower(r.name)].join("|");
}

export type QuoteClientQuery = {
  address?: string;
  name?: string;
  email?: string;
  phone?: string;
};

function addressScore(typed: string, saved: string) {
  const t = normalizeStreetKey(typed);
  const s = normalizeStreetKey(saved);
  if (!t || !s) return 0;
  if (t === s || streetsMatch(typed, saved)) return 100;
  if (s.startsWith(t) || t.startsWith(s)) return 80;
  if (s.includes(t)) return 60;
  // Partial typing such as "3820 Court" (Courtyard) before the street type is normalized.
  const rawT = typed.trim().toLowerCase().replace(/[.,#]/g, " ").replace(/\s+/g, " ");
  const rawS = saved.trim().toLowerCase().replace(/[.,#]/g, " ").replace(/\s+/g, " ");
  if (rawT && rawS.includes(rawT)) return 60;
  const tokens = t.split(" ").filter((x) => x.length > 1);
  if (tokens.length && tokens.every((x) => s.includes(x))) return 50;
  return 0;
}

/** Rank saved records against whatever the contractor has typed so far. */
export function searchShopClientRecords(
  records: QuoteClientRecord[],
  query: QuoteClientQuery,
  limit = 8,
): QuoteClientRecord[] {
  const address = (query.address ?? "").trim();
  const name = lower(query.name);
  const email = lower(query.email);
  const phone = digits(query.phone);
  const scored: { rec: QuoteClientRecord; score: number }[] = [];
  for (const rec of records) {
    let score = 0;
    let asked = 0;
    if (address.length >= 2) {
      asked += 1;
      score += addressScore(address, rec.addressLine);
      if (!addressScore(address, rec.addressLine) && lower(rec.name).includes(lower(address))) score += 40;
    }
    if (name.length >= 2) {
      asked += 1;
      const n = lower(rec.name);
      if (n === name) score += 100;
      else if (n.startsWith(name)) score += 80;
      else if (n.includes(name)) score += 60;
    }
    if (email.length >= 2) {
      asked += 1;
      const e = lower(rec.email);
      if (e && e === email) score += 120;
      else if (e && e.startsWith(email)) score += 80;
      else if (e && e.includes(email)) score += 60;
    }
    if (phone.length >= 3) {
      asked += 1;
      const p = digits(rec.phone);
      if (p && p === phone) score += 120;
      else if (p && p.includes(phone)) score += 70;
    }
    if (!asked || score <= 0) continue;
    // Prefer records that carry a real client.
    if (rec.name || rec.email) score += 1;
    scored.push({ rec, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.rec);
}

/** The one saved record an address (or email) exactly matches, if unambiguous. */
export function exactShopClientMatch(
  records: QuoteClientRecord[],
  fields: { addressLine: string; zip: string; email: string },
): QuoteClientRecord | null {
  const email = lower(fields.email);
  if (email.includes("@")) {
    const hits = records.filter((r) => lower(r.email) === email);
    const houses = new Set(hits.map((r) => normalizeStreetKey(r.addressLine)));
    if (hits.length && houses.size === 1) return hits.find((r) => r.propertyId) ?? hits[0]!;
  }
  const street = fields.addressLine.trim();
  if (!street) return null;
  const hits = records.filter(
    (r) => r.addressLine && (normalizeStreetKey(r.addressLine) === normalizeStreetKey(street) || streetsMatch(r.addressLine, street)),
  );
  if (!hits.length) return null;
  const zip = zipKey(fields.zip ?? "");
  const zipped = zip ? hits.filter((r) => !zipKey(r.zip) || zipKey(r.zip) === zip) : hits;
  const pool = zipped.length ? zipped : hits;
  const houses = new Set(pool.map((r) => `${normalizeStreetKey(r.addressLine)}|${zipKey(r.zip)}`));
  if (houses.size !== 1) return null;
  return pool.find((r) => r.propertyId && (r.name || r.email)) ?? pool.find((r) => r.propertyId) ?? pool[0]!;
}

/**
 * Fill only the blank fields from a saved record. Anything already typed stays.
 * `defaultState` is the form's untouched default (e.g. "GA"), treated as blank.
 */
export function fillBlankClientFields(
  current: QuoteClientFields,
  record: QuoteClientRecord,
  defaultState = "",
): QuoteClientFields {
  const pick = (cur: string, saved: string) => (cur.trim() ? cur : saved || cur);
  const stateBlank = !current.state.trim() || current.state.trim() === defaultState;
  return {
    addressLine: pick(current.addressLine, record.addressLine),
    city: pick(current.city, record.city),
    state: stateBlank && record.state ? record.state : current.state,
    zip: pick(current.zip, record.zip),
    name: pick(current.name, record.name),
    email: pick(current.email, record.email),
    phone: pick(current.phone, record.phone),
  };
}

/**
 * Client to store on a quote for an existing house. The saved client wins when it
 * is a real client; when the house only has the shop's own name/email (or a draft
 * placeholder), use what the contractor typed on this quote.
 */
export function clientForExistingHouse(
  stored: { name?: string | null; email?: string | null },
  typed: { name?: string | null; email?: string | null },
  shop: ShopPeople,
): { name: string; email: string; replaceStored: boolean } {
  const saved = clientFromRecord(stored, shop);
  const typedName = (typed.name ?? "").trim();
  const typedEmail = (typed.email ?? "").trim();
  const typedIsShop = isShopPerson({ name: typedName, email: typedEmail }, shop);
  if (saved.name && saved.email) return { ...saved, replaceStored: false };
  if (typedIsShop) return { name: saved.name, email: saved.email, replaceStored: false };
  const name = typedName || saved.name;
  const email = isPlaceholderClientEmail(typedEmail) ? saved.email : typedEmail.toLowerCase();
  const replaceStored = Boolean(name || email) && (name !== saved.name || email !== lower(saved.email) || isShopPerson(stored, shop) || isPlaceholderClientEmail(stored.email));
  return { name, email, replaceStored: replaceStored && Boolean(email || name) };
}
