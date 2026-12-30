/**
 * JobNimbus work-order sync for Gutters Plus / Painting Plus ONLY (Part 2).
 *
 * Pure helpers (gating, work-order type mapping, payload building) plus the
 * server-side sync flow. The JobNimbus API key is only ever read on the server
 * (syncWorkOrderToJobNimbus reads process.env.JOBNIMBUS_API_KEY) and is never
 * returned to the client.
 *
 * Keep this module free of "@/..." imports so tests can load it with plain Node.
 */
import type { Sql } from "../db";
import { oneHourAfter, workOrderNumberLabel, type WorkOrderItem } from "./work-orders";

/**
 * The single PlanitService company record that covers both Gutters Plus
 * (slug gutters-plus) and Painting Plus (alias painting-plus).
 */
export const JOBNIMBUS_COMPANY_ID = "3782fad3-6814-41b2-a43f-3f92290e1264";

export const JOBNIMBUS_API_BASE = "https://app.jobnimbus.com/api1";

export const JOBNIMBUS_NOT_CONFIGURED =
  "JobNimbus API key is not configured on this server (add JOBNIMBUS_API_KEY in Netlify environment variables).";

export const JOBNIMBUS_NOT_ENABLED = "JobNimbus sync is only available for Gutters Plus / Painting Plus.";

export const JOBNIMBUS_NOT_READY =
  "JobNimbus sync is not available yet (database update 0065 pending). Try again after the next production deploy.";

/** Strict gate: only the Gutters Plus / Painting Plus company. */
export function isJobNimbusEnabledCompany(companyId: string | null | undefined): boolean {
  return typeof companyId === "string" && companyId === JOBNIMBUS_COMPANY_ID;
}

// ---------------------------------------------------------------------------
// Work-order types (JobNimbus "workorder" workflows, read from the account).

export const JOBNIMBUS_WORK_ORDER_TYPES = [
  "gutter_cleaning",
  "gutter_install",
  "gutter_carpentry",
  "inspection",
] as const;
export type JobNimbusWorkOrderType = (typeof JOBNIMBUS_WORK_ORDER_TYPES)[number];

export type JobNimbusWorkOrderTypeInfo = {
  key: JobNimbusWorkOrderType;
  label: string;
  record_type: number;
  /** The "Draft" status of that workflow. */
  status: number;
};

export const JOBNIMBUS_TYPE_INFO: Record<JobNimbusWorkOrderType, JobNimbusWorkOrderTypeInfo> = {
  gutter_cleaning: { key: "gutter_cleaning", label: "Gutter Cleaning", record_type: 10, status: 40 },
  gutter_install: { key: "gutter_install", label: "Gutter Install", record_type: 11, status: 44 },
  gutter_carpentry: { key: "gutter_carpentry", label: "Gutter and Carpentry", record_type: 20, status: 59 },
  inspection: { key: "inspection", label: "Inspection", record_type: 19, status: 58 },
};

export function isJobNimbusWorkOrderType(value: unknown): value is JobNimbusWorkOrderType {
  return typeof value === "string" && (JOBNIMBUS_WORK_ORDER_TYPES as readonly string[]).includes(value);
}

/**
 * Pick the JobNimbus work-order type from the proposal title and line names.
 * Install wins over carpentry/painting, which wins over inspection; otherwise
 * Gutter Cleaning.
 */
export function defaultJobNimbusWorkOrderType(
  proposalTitle: string | null | undefined,
  itemNames: readonly (string | null | undefined)[] = [],
): JobNimbusWorkOrderType {
  const title = (proposalTitle ?? "").toLowerCase();
  const all = [title, ...itemNames.map((n) => (n ?? "").toLowerCase())].join(" \n ");
  if (/\binstall|\binstallation|\breplacement|\bnew gutters?\b|\bseamless\b/.test(all)) return "gutter_install";
  if (/carpentr|fascia|soffit|\bpaint|wood rot|\brotted\b/.test(all)) return "gutter_carpentry";
  if (/\binspect/.test(all)) return "inspection";
  return "gutter_cleaning";
}

// ---------------------------------------------------------------------------
// Payload building

export type JobNimbusProperty = {
  address_line: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  homeowner_name: string | null;
  homeowner_email: string | null;
  homeowner_phone: string | null;
};

export type JobNimbusWorkOrderSource = {
  id: string;
  number: number;
  assignee_email: string | null;
  start_date: string | Date | null;
  end_date: string | Date | null;
  /** Local wall-clock "HH:MM". */
  start_time?: string | null;
  end_time?: string | null;
  notes: string | null;
  show_prices: boolean;
};

function clean(value: string | null | undefined): string {
  return (value ?? "").trim();
}

export function splitName(full: string | null | undefined): { first_name: string; last_name: string } {
  const parts = clean(full).replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (parts.length === 0) return { first_name: "", last_name: "" };
  if (parts.length === 1) return { first_name: parts[0]!, last_name: "" };
  return { first_name: parts.slice(0, -1).join(" "), last_name: parts[parts.length - 1]! };
}

/**
 * Normalize a Postgres `date` value to "YYYY-MM-DD". Accepts ISO strings and
 * JS `Date` objects (node-postgres returns dates as local-midnight Dates unless
 * its type parser is overridden). Anything else returns null so a malformed
 * value can never reach JobNimbus as "undefined/undefined/..." or NaN.
 */
export function isoDateDay(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === "string") {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
    return match ? match[1]! : null;
  }
  return null;
}

/** "YYYY-MM-DD" -> "MM/DD/YYYY" (JobNimbus all-day date format). */
export function toJobNimbusDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${m}/${d}/${y}`;
}

/**
 * "YYYY-MM-DD" -> Unix seconds at midnight America/New_York on that day, the
 * way JobNimbus stores all-day work order dates.
 */
export function easternMidnightUnix(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number) as [number, number, number];
  const utcMidnight = Date.UTC(y, m - 1, d, 0, 0, 0);
  // Offset of New York from UTC at that instant (handles EST / EDT).
  const probe = new Date(utcMidnight + 12 * 3600 * 1000);
  const ny = new Date(probe.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const utc = new Date(probe.toLocaleString("en-US", { timeZone: "UTC" }));
  const offsetMs = ny.getTime() - utc.getTime();
  return Math.round((utcMidnight - offsetMs) / 1000);
}


function clockTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(String(value).trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return String(h).padStart(2, "0") + ":" + m[2];
}

function nextDay(iso: string): string {
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" + "HH:MM" -> Unix seconds for that wall-clock time in America/New_York. */
export function easternDateTimeUnix(iso: string, hhmm: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number) as [number, number, number];
  const [hh, mm] = hhmm.split(":").map(Number) as [number, number];
  const wanted = Date.UTC(y, m - 1, d, hh, mm, 0);
  const offsetAt = (utcMs: number) => {
    const probe = new Date(utcMs);
    const ny = new Date(probe.toLocaleString("en-US", { timeZone: "America/New_York" }));
    const utc = new Date(probe.toLocaleString("en-US", { timeZone: "UTC" }));
    return ny.getTime() - utc.getTime();
  };
  let utc = wanted - offsetAt(wanted);
  utc = wanted - offsetAt(utc);
  return Math.round(utc / 1000);
}

export function buildJobNimbusContactPayload(p: JobNimbusProperty): Record<string, unknown> {
  const name = clean(p.homeowner_name);
  const { first_name, last_name } = splitName(name);
  const display = name || clean(p.address_line) || clean(p.homeowner_email) || "PlanitService customer";
  const phone = clean(p.homeowner_phone);
  const payload: Record<string, unknown> = {
    first_name,
    last_name,
    display_name: display,
    address_line1: clean(p.address_line),
    city: clean(p.city),
    state_text: clean(p.state),
    zip: clean(p.zip),
    record_type_name: "Customer",
    source_name: "Gutters Plus Website",
    location: { id: 1 },
  };
  const email = clean(p.homeowner_email);
  if (email) payload.email = email;
  if (phone) payload.mobile_phone = phone;
  return payload;
}

export type JobNimbusItem = {
  /** Catalog product id; required by JobNimbus v2 work orders. */
  jnid?: string;
  name: string;
  description: string;
  quantity: number;
  price: number;
  cost?: number;
  amount: number;
  uom: string;
  item_type: string;
  color?: string;
  sku?: string;
  photos: unknown[];
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Map work_order_items. Prices go over only when the WO shows prices. */
export function mapJobNimbusItems(
  items: readonly Pick<WorkOrderItem, "name" | "description" | "qty" | "unit_price" | "color" | "sku" | "location_note">[],
  showPrices: boolean,
): JobNimbusItem[] {
  return items.map((i) => {
    const qty = Number(i.qty) || 0;
    const unit = Number(i.unit_price) || 0;
    const descParts = [clean(i.description), clean(i.location_note) ? `Location: ${clean(i.location_note)}` : ""].filter(
      Boolean,
    );
    const out: JobNimbusItem = {
      name: clean(i.name) || "Item",
      description: descParts.join("\n"),
      quantity: qty,
      price: showPrices ? round2(unit) : 0,
      amount: showPrices ? round2(qty * unit) : 0,
      uom: "Items",
      item_type: "material",
      photos: [],
    };
    if (clean(i.color)) out.color = clean(i.color);
    if (clean(i.sku)) out.sku = clean(i.sku);
    return out;
  });
}

export function buildJobNimbusInternalNote(input: {
  workOrder: Pick<JobNimbusWorkOrderSource, "number" | "assignee_email" | "notes">;
  proposalTitle: string | null;
  property: Pick<JobNimbusProperty, "address_line" | "city" | "state" | "zip">;
}): string {
  const lines = [`PlanitService ${workOrderNumberLabel(input.workOrder.number)}`];
  if (clean(input.proposalTitle)) lines.push(`Proposal: ${clean(input.proposalTitle)}`);
  const addr = [
    clean(input.property.address_line),
    clean(input.property.city),
    [clean(input.property.state), clean(input.property.zip)].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  if (addr) lines.push(`Property: ${addr}`);
  if (clean(input.workOrder.assignee_email)) lines.push(`Assigned worker: ${clean(input.workOrder.assignee_email)}`);
  if (clean(input.workOrder.notes)) lines.push(`Notes: ${clean(input.workOrder.notes)}`);
  return lines.join("\n").slice(0, 4000);
}

export function buildJobNimbusWorkOrderPayload(input: {
  workOrder: JobNimbusWorkOrderSource;
  items: readonly Pick<WorkOrderItem, "name" | "description" | "qty" | "unit_price" | "color" | "sku" | "location_note">[];
  proposalTitle: string | null;
  property: JobNimbusProperty;
  contactJnid: string;
  type: JobNimbusWorkOrderType;
  /** Active JobNimbus catalog products. When given, line items are tied to catalog products. */
  products?: readonly JobNimbusProduct[];
  /** JobNimbus user id for the assigned worker. Omitted when unmatched. */
  ownerId?: string | null;
}): Record<string, unknown> {
  const info = JOBNIMBUS_TYPE_INFO[input.type];
  const wo = input.workOrder;
  const payload: Record<string, unknown> = {
    type: "workorder",
    related: [{ id: input.contactJnid }],
    location: { id: 1 },
    external_id: wo.id,
    record_type: info.record_type,
    status: info.status,
    internal_note: buildJobNimbusInternalNote({
      workOrder: wo,
      proposalTitle: input.proposalTitle,
      property: input.property,
    }),
    items: (() => {
      const mapped = mapJobNimbusItems(input.items, wo.show_prices !== false);
      const products = input.products;
      return products && products.length > 0 ? mapped.map((it) => applyCatalogProduct(it, products)) : mapped;
    })(),
  };
  const start = isoDateDay(wo.start_date);
  const end = isoDateDay(wo.end_date);
  const startTime = clockTime(wo.start_time);
  const endTime = clockTime(wo.end_time);
  // JobNimbus POST /api1/v2/workorders rejects "all_day_start_date" strings
  // (400 "Invalid all_day_start_date"). Schedule with numeric Unix timestamps
  // date_start / date_end; never send all_day_start_date / all_day_end_date.
  // A same-day job with no time used to be midnight to midnight, all_day false,
  // which is a zero-length event and did not show on the calendar.
  if (start || end) {
    const day = start ?? end!;
    if (startTime) {
      payload.all_day = false;
      payload.date_start = easternDateTimeUnix(day, startTime);
      if (endTime) {
        payload.date_end = easternDateTimeUnix(end ?? day, endTime);
      } else {
        const plus = oneHourAfter(day, startTime);
        payload.date_end = easternDateTimeUnix(plus.date, plus.time);
      }
    } else {
      // No start time: an all-day event on the start date (through the end date).
      // End is the following midnight so the span covers the day.
      payload.all_day = true;
      payload.date_start = easternMidnightUnix(day);
      const last = end && end >= day ? end : day;
      payload.date_end = easternMidnightUnix(nextDay(last));
    }
  }
  if (input.ownerId) payload.owners = [{ id: input.ownerId }];
  return payload;
}

// ---------------------------------------------------------------------------
// JobNimbus product catalog
//
// JobNimbus v2 work orders reject line items that are not tied to a product in
// the account's catalog ("Custom line item is not supported"). Each line must
// carry the jnid (and catalog name) of an active product.

export type JobNimbusProduct = {
  jnid: string;
  name: string;
  item_type?: string | null;
  uom?: string | null;
  is_active?: boolean | null;
};

const PRODUCT_PAGE_SIZE = 100;
const PRODUCT_MAX_PAGES = 10;
const PRODUCT_CACHE_TTL_MS = 5 * 60 * 1000;
const productCache = new Map<string, { at: number; products: JobNimbusProduct[] }>();

/** Non-secret fingerprint of the API key, used only as a cache key. */
function keyFingerprint(apiKey: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < apiKey.length; i += 1) {
    h ^= apiKey.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16) + ":" + apiKey.length;
}

/**
 * List active products from the JobNimbus catalog (paginated, up to 1000).
 * Cached in memory for 5 minutes, but only for the default fetch so tests with
 * a mock fetch never share cached catalogs.
 */
export async function listJobNimbusProducts(apiKey: string, fetchImpl?: FetchLike): Promise<JobNimbusProduct[]> {
  const useCache = fetchImpl === undefined;
  const impl: FetchLike = fetchImpl ?? ((url, init) => fetch(url, init));
  const cacheKey = keyFingerprint(apiKey);
  if (useCache) {
    const hit = productCache.get(cacheKey);
    if (hit && Date.now() - hit.at < PRODUCT_CACHE_TTL_MS) return hit.products;
  }
  const products: JobNimbusProduct[] = [];
  for (let page = 0; page < PRODUCT_MAX_PAGES; page += 1) {
    const data = await jnRequest(
      impl,
      apiKey,
      "GET",
      "/v2/products?size=" + PRODUCT_PAGE_SIZE + "&from=" + page * PRODUCT_PAGE_SIZE,
    );
    const results = resultsOf(data);
    for (const r of results) {
      const jnid = str(r.jnid);
      if (!jnid || r.is_active === false) continue;
      products.push({
        jnid,
        name: str(r.name) ?? "",
        item_type: str(r.item_type),
        uom: str(r.uom),
        is_active: typeof r.is_active === "boolean" ? r.is_active : null,
      });
    }
    if (results.length < PRODUCT_PAGE_SIZE) break;
  }
  if (useCache) productCache.set(cacheKey, { at: Date.now(), products });
  return products;
}

const MATCH_STOP_WORDS = new Set(["and", "the", "for", "of", "with", "to", "a", "in", "on"]);
const MATCH_ACTION_WORDS = new Set(["clean", "repair", "install", "paint", "replace", "replac", "remove", "remov"]);

function stemWord(word: string): string {
  if (word.length <= 4) return word;
  for (const suffix of ["ing", "ed", "es", "s"]) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) return word.slice(0, -suffix.length);
  }
  return word;
}

/** Lowercase, strip punctuation, drop stop words, and stem. */
export function jobNimbusMatchTokens(name: string | null | undefined): string[] {
  return (name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !MATCH_STOP_WORDS.has(w))
    .map(stemWord);
}

const FALLBACK_PRODUCT_NAMES = ["additional work", "general", "service", "misc", "other"];

/**
 * Find the catalog product that best fits a PlanitService line item name.
 *  1. exact (case-insensitive, trimmed) name match;
 *  2. best stemmed token overlap (count, then coverage of the product name,
 *     with a small bonus when an action word such as clean/repair matches);
 *  3. a general product ("additional work", "general", ...), else the first.
 */
export function matchJobNimbusProduct(itemName: string, products: readonly JobNimbusProduct[]): JobNimbusProduct | null {
  const active = products.filter((p) => p && str(p.jnid) && p.is_active !== false);
  if (active.length === 0) return null;
  const wanted = clean(itemName).toLowerCase();
  const exact = active.find((p) => clean(p.name).toLowerCase() === wanted);
  if (exact) return exact;

  const itemTokens = new Set(jobNimbusMatchTokens(itemName));
  let best: JobNimbusProduct | null = null;
  let bestScore = -Infinity;
  for (const p of active) {
    const productTokens = new Set(jobNimbusMatchTokens(p.name));
    if (productTokens.size === 0) continue;
    const shared = [...productTokens].filter((t) => itemTokens.has(t));
    if (shared.length === 0) continue;
    const coverage = shared.length / productTokens.size;
    const actionBonus = shared.some((t) => MATCH_ACTION_WORDS.has(t)) ? 0.25 : 0;
    const score = shared.length * 10 + coverage + actionBonus;
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  if (best) return best;

  for (const name of FALLBACK_PRODUCT_NAMES) {
    const hit = active.find((p) => clean(p.name).toLowerCase() === name);
    if (hit) return hit;
  }
  return active[0] ?? null;
}

/** Tie a mapped line item to a catalog product so JobNimbus accepts it. */
function applyCatalogProduct(item: JobNimbusItem, products: readonly JobNimbusProduct[]): JobNimbusItem {
  const matched = matchJobNimbusProduct(item.name, products);
  if (!matched) return item;
  const title = clean(item.name);
  const out: JobNimbusItem = {
    ...item,
    jnid: matched.jnid,
    name: clean(matched.name) || title,
    item_type: clean(matched.item_type) || "material",
    uom: clean(matched.uom) || "Items",
    cost: 0,
  };
  if (clean(matched.name).toLowerCase() !== title.toLowerCase() && !item.description.startsWith(title)) {
    out.description = title + (item.description ? "\n" + item.description : "");
  }
  return out;
}

// ---------------------------------------------------------------------------
// Stored sync state

export type JobNimbusSyncState = {
  work_order_id: string;
  number: string | null;
  contact_id: string | null;
  synced_at: string | null;
};

export type JobNimbusPanelInfo = {
  /** True only for Gutters Plus / Painting Plus. */
  jobNimbusEnabled: boolean;
  /** False when migration 0065 has not run yet. */
  jobNimbusReady: boolean;
  jobNimbus: JobNimbusSyncState | null;
  jobNimbusDefaultType: JobNimbusWorkOrderType;
};

function isMissingColumnError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  if (code === "42703") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /column "?jobnimbus_[a-z_]+"? (of relation "work_orders" )?does not exist/i.test(msg);
}

function toIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** Read the stored JobNimbus ids for a WO. Null ids when 0065 hasn't run. */
export async function readJobNimbusState(
  sql: Sql,
  companyId: string,
  workOrderId: string,
): Promise<{ ready: boolean; state: JobNimbusSyncState | null }> {
  try {
    const rows = await sql<{
      jobnimbus_work_order_id: string | null;
      jobnimbus_contact_id: string | null;
      jobnimbus_number: string | null;
      jobnimbus_synced_at: unknown;
    }>`
      select jobnimbus_work_order_id, jobnimbus_contact_id, jobnimbus_number, jobnimbus_synced_at
      from work_orders where id = ${workOrderId} and company_id = ${companyId} limit 1
    `;
    const r = rows[0];
    if (!r || !r.jobnimbus_work_order_id) return { ready: true, state: null };
    return {
      ready: true,
      state: {
        work_order_id: r.jobnimbus_work_order_id,
        number: r.jobnimbus_number ?? null,
        contact_id: r.jobnimbus_contact_id ?? null,
        synced_at: toIso(r.jobnimbus_synced_at),
      },
    };
  } catch (err) {
    if (isMissingColumnError(err)) return { ready: false, state: null };
    throw err;
  }
}

/** JobNimbus fields for the work order panel. Nothing JobNimbus for other companies. */
export async function jobNimbusPanelInfo(
  sql: Sql,
  companyId: string,
  workOrder: { id: string; proposal_id: string },
  items: readonly { name: string }[],
): Promise<JobNimbusPanelInfo> {
  if (!isJobNimbusEnabledCompany(companyId)) {
    return { jobNimbusEnabled: false, jobNimbusReady: false, jobNimbus: null, jobNimbusDefaultType: "gutter_cleaning" };
  }
  const title = (
    await sql<{ title: string | null }>`
      select title from proposals where id = ${workOrder.proposal_id} and company_id = ${companyId} limit 1
    `
  )[0]?.title ?? null;
  const stored = await readJobNimbusState(sql, companyId, workOrder.id);
  return {
    jobNimbusEnabled: true,
    jobNimbusReady: stored.ready,
    jobNimbus: stored.state,
    jobNimbusDefaultType: defaultJobNimbusWorkOrderType(title, items.map((i) => i.name)),
  };
}

// ---------------------------------------------------------------------------
// JobNimbus API calls (server only)

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

class JobNimbusApiError extends Error {}

async function jnRequest(
  fetchImpl: FetchLike,
  apiKey: string,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(`${JOBNIMBUS_API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new JobNimbusApiError("Could not reach JobNimbus. Try again in a moment.");
  }
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    // Never echo the key; JobNimbus error bodies don't contain it, but keep it short.
    const detail = text.replace(/\s+/g, " ").trim().slice(0, 200);
    if (res.status === 401) {
      throw new JobNimbusApiError("JobNimbus rejected the API key. Check JOBNIMBUS_API_KEY in Netlify.");
    }
    if (res.status === 403) {
      throw new JobNimbusApiError(`JobNimbus denied access (403)${detail ? `: ${detail}` : "."}`);
    }
    throw new JobNimbusApiError(`JobNimbus returned an error (${res.status})${detail ? `: ${detail}` : "."}`);
  }
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function resultsOf(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (data && typeof data === "object") {
    const r = (data as { results?: unknown }).results;
    if (Array.isArray(r)) return r as Record<string, unknown>[];
  }
  return [];
}

function str(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function filterParam(field: string, value: string): string {
  return encodeURIComponent(JSON.stringify({ must: [{ term: { [field]: value } }, { term: { is_active: true } }] }));
}

async function findContact(
  fetchImpl: FetchLike,
  apiKey: string,
  p: JobNimbusProperty,
): Promise<string | null> {
  const email = clean(p.homeowner_email);
  if (email) {
    for (const candidate of [...new Set([email, email.toLowerCase()])]) {
      const data = await jnRequest(fetchImpl, apiKey, "GET", `/contacts?size=5&filter=${filterParam("email", candidate)}`);
      const hit = resultsOf(data).find((c) => str(c.jnid) && (str(c.email) ?? "").toLowerCase() === email.toLowerCase());
      if (hit) return str(hit.jnid);
    }
  }
  const address = clean(p.address_line);
  if (address) {
    const data = await jnRequest(
      fetchImpl,
      apiKey,
      "GET",
      `/contacts?size=5&filter=${filterParam("address_line1", address)}`,
    );
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
    const hit = resultsOf(data).find(
      (c) => str(c.jnid) && norm(str(c.address_line1) ?? "") === norm(address) && c.is_active !== false,
    );
    if (hit) return str(hit.jnid);
  }
  return null;
}

async function createContact(fetchImpl: FetchLike, apiKey: string, p: JobNimbusProperty): Promise<string> {
  const data = await jnRequest(fetchImpl, apiKey, "POST", "/contacts", buildJobNimbusContactPayload(p));
  const obj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const nested = (obj.contact ?? obj.data ?? obj.result) as Record<string, unknown> | undefined;
  const jnid = str(obj.jnid) ?? (nested && typeof nested === "object" ? str(nested.jnid) : null);
  if (!jnid) throw new JobNimbusApiError("JobNimbus did not return the new contact. Check JobNimbus before retrying.");
  return jnid;
}

async function findWorkOrderByExternalId(
  fetchImpl: FetchLike,
  apiKey: string,
  externalId: string,
): Promise<{ jnid: string; number: string | null } | null> {
  const filter = encodeURIComponent(JSON.stringify({ must: [{ term: { external_id: externalId } }] }));
  const data = await jnRequest(fetchImpl, apiKey, "GET", `/v2/workorders?size=1&filter=${filter}`);
  const hit = resultsOf(data).find((w) => str(w.jnid) && str(w.external_id) === externalId);
  if (!hit) return null;
  return { jnid: str(hit.jnid)!, number: str(hit.number) };
}

export type JobNimbusSyncResult = {
  ok: true;
  /** True when the WO was already in JobNimbus; nothing new was created. */
  alreadySynced: boolean;
  jobNimbus: JobNimbusSyncState;
  /** Set when a worker email was present but was not saved as a JobNimbus assignee. */
  assigneeNote?: string | null;
};

export type JobNimbusSyncOptions = {
  apiKey?: string | null;
  fetchImpl?: FetchLike;
  type?: JobNimbusWorkOrderType | null;
};

/**
 * Send one PlanitService work order to JobNimbus. Idempotent:
 *  - returns the stored sync if jobnimbus_work_order_id is already set;
 *  - otherwise looks for a JobNimbus work order with external_id = WO id and
 *    links it instead of creating another.
 * The WO row is locked (FOR UPDATE) for the duration so two clicks can't race.
 */

type JobNimbusUser = { id?: string; email?: string | null; is_active?: boolean | null };

/** Match a PlanitService worker email to an active JobNimbus user. Null when there is no match. */
export async function findJobNimbusUserIdByEmail(
  fetchImpl: FetchLike,
  apiKey: string,
  email: string | null | undefined,
): Promise<string | null> {
  const wanted = (email ?? "").trim().toLowerCase();
  if (!wanted) return null;
  const data = await jnRequest(fetchImpl, apiKey, "GET", "/account/users");
  const users = data && typeof data === "object" && Array.isArray((data as { users?: unknown }).users)
    ? ((data as { users: JobNimbusUser[] }).users)
    : [];
  const matches = users.filter((u) => (u.email ?? "").trim().toLowerCase() === wanted && u.id);
  const active = matches.find((u) => u.is_active !== false) ?? matches[0];
  return active?.id ? String(active.id) : null;
}

export async function syncWorkOrderToJobNimbus(
  sql: Sql,
  companyId: string,
  workOrderId: string,
  actor: string,
  opts: JobNimbusSyncOptions = {},
): Promise<JobNimbusSyncResult> {
  if (!isJobNimbusEnabledCompany(companyId)) throw new Error(JOBNIMBUS_NOT_ENABLED);
  const rawKey = opts.apiKey !== undefined ? opts.apiKey : process.env.JOBNIMBUS_API_KEY;
  // Tolerate a key pasted into Netlify as "Bearer <token>".
  const apiKey = rawKey?.replace(/^Bearer\s+/i, "").trim();
  if (!apiKey) throw new Error(JOBNIMBUS_NOT_CONFIGURED);
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((url, init) => fetch(url, init));
  if (opts.type != null && !isJobNimbusWorkOrderType(opts.type)) throw new Error("Pick a valid JobNimbus work order type.");

  const pre = await readJobNimbusState(sql, companyId, workOrderId);
  if (!pre.ready) throw new Error(JOBNIMBUS_NOT_READY);

  const rows = await sql<JobNimbusWorkOrderSource & { company_id: string; proposal_id: string; property_id: string }>`
    select id, company_id, proposal_id, property_id, number, assignee_email, start_date, end_date, start_time, end_time, notes, show_prices
    from work_orders where id = ${workOrderId} and company_id = ${companyId} limit 1
  `;
  const wo = rows[0];
  if (!wo) throw new Error("Work order not found");

  const stored = await readJobNimbusState(sql, companyId, wo.id);
  if (stored.state) return { ok: true, alreadySynced: true, jobNimbus: stored.state };

  const proposalTitle =
    (await sql<{ title: string | null }>`select title from proposals where id = ${wo.proposal_id} limit 1`)[0]?.title ??
    null;
  const property = (
    await sql<JobNimbusProperty>`
      select address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_phone
      from properties where id = ${wo.property_id} limit 1
    `
  )[0] ?? {
    address_line: null,
    city: null,
    state: null,
    zip: null,
    homeowner_name: null,
    homeowner_email: null,
    homeowner_phone: null,
  };
  const items = await sql<WorkOrderItem>`
    select * from work_order_items where work_order_id = ${wo.id} order by sort_order, name
  `;
  const type = opts.type ?? defaultJobNimbusWorkOrderType(proposalTitle, items.map((i) => i.name));
  const normalized: JobNimbusWorkOrderSource = {
    id: wo.id,
    number: Number(wo.number),
    assignee_email: wo.assignee_email,
    start_date: isoDateDay(wo.start_date),
    end_date: isoDateDay(wo.end_date),
    start_time: wo.start_time ?? null,
    end_time: wo.end_time ?? null,
    notes: wo.notes,
    show_prices: wo.show_prices !== false,
  };

  // Lock the row so concurrent clicks serialize; the second sees the saved id.
  await sql`select id from work_orders where id = ${wo.id} and company_id = ${companyId} for update`;
  const again = await readJobNimbusState(sql, companyId, wo.id);
  if (again.state) return { ok: true, alreadySynced: true, jobNimbus: again.state };

  const existing = await findWorkOrderByExternalId(fetchImpl, apiKey, wo.id);
  let jnid: string;
  let number: string | null;
  let contactId: string | null = null;
  let alreadySynced = false;
  let assigneeNote: string | null = null;
  const workerEmail = (wo.assignee_email ?? "").trim();
  if (existing) {
    jnid = existing.jnid;
    number = existing.number;
    alreadySynced = true;
  } else {
    contactId = await findContact(fetchImpl, apiKey, property);
    if (!contactId) contactId = await createContact(fetchImpl, apiKey, property);
    // JobNimbus rejects line items that are not tied to a catalog product.
    const products = await listJobNimbusProducts(apiKey, opts.fetchImpl);
    let ownerId: string | null = null;
    if (workerEmail) {
      try {
        ownerId = await findJobNimbusUserIdByEmail(fetchImpl, apiKey, workerEmail);
        if (!ownerId) assigneeNote = `Assignee ${workerEmail} was not matched to a JobNimbus user. The work order was sent without an assignee.`;
      } catch {
        assigneeNote = `Could not look up the JobNimbus user for ${workerEmail}. The work order was sent without an assignee.`;
      }
    }
    const payload = buildJobNimbusWorkOrderPayload({
      workOrder: normalized,
      items,
      proposalTitle,
      property,
      contactJnid: contactId,
      type,
      products,
      ownerId,
    });
    let data: unknown;
    try {
      data = await jnRequest(fetchImpl, apiKey, "POST", "/v2/workorders", payload);
    } catch (err) {
      // A new field must not fail the whole send. Retry without owners, then
      // without the all-day flag if JobNimbus rejects the schedule.
      const message = err instanceof Error ? err.message : String(err);
      if (!/\(400\)|\(422\)/.test(message)) throw err;
      const retry = { ...payload };
      let droppedOwner = false;
      if (retry.owners) {
        delete retry.owners;
        droppedOwner = true;
      }
      try {
        data = await jnRequest(fetchImpl, apiKey, "POST", "/v2/workorders", retry);
        if (droppedOwner && workerEmail) {
          assigneeNote = `JobNimbus did not accept the assignee ${workerEmail}. The work order was sent without an assignee.`;
        }
      } catch (err2) {
        const message2 = err2 instanceof Error ? err2.message : String(err2);
        if (!/\(400\)|\(422\)/.test(message2) || retry.all_day !== true) throw err2;
        retry.all_day = false;
        data = await jnRequest(fetchImpl, apiKey, "POST", "/v2/workorders", retry);
        if (droppedOwner && workerEmail && !assigneeNote) {
          assigneeNote = `JobNimbus did not accept the assignee ${workerEmail}. The work order was sent without an assignee.`;
        }
      }
    }
    const obj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const nested = (obj.workorder ?? obj.data ?? obj.result) as Record<string, unknown> | undefined;
    const created = str(obj.jnid) ?? (nested && typeof nested === "object" ? str(nested.jnid) : null);
    if (!created) {
      throw new JobNimbusApiError("JobNimbus did not return the new work order. Check JobNimbus before retrying.");
    }
    jnid = created;
    number = str(obj.number) ?? (nested && typeof nested === "object" ? str(nested.number) : null);
  }

  await sql`
    update work_orders
    set jobnimbus_work_order_id = ${jnid},
        jobnimbus_contact_id = ${contactId},
        jobnimbus_number = ${number},
        jobnimbus_synced_at = now(),
        updated_at = updated_at
    where id = ${wo.id} and company_id = ${companyId}
  `;
  const label = number ? `WO #${number}` : `id ${jnid}`;
  await sql`
    insert into work_order_events (id, work_order_id, company_id, actor, kind, from_status, to_status, detail)
    values (${crypto.randomUUID()}, ${wo.id}, ${companyId}, ${actor}, ${"jobnimbus"}, null, null,
      ${alreadySynced ? `Linked to existing JobNimbus work order (${label})` : `Sent to JobNimbus (${label})`})
  `;
  const saved = await readJobNimbusState(sql, companyId, wo.id);
  return {
    ok: true,
    alreadySynced,
    jobNimbus: saved.state ?? { work_order_id: jnid, number, contact_id: contactId, synced_at: null },
    assigneeNote,
  };
}
