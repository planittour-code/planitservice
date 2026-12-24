import type { Sql } from "@/lib/db";
import {
  isUndefinedColumnError,
  parseWorkCategoryInput,
  WORK_CATEGORY_UNAVAILABLE_MESSAGE,
  type WorkCategoryId,
} from "./catalog";

/**
 * R1.3: store (or clear) a shop's work-category reassignment for one Materials product.
 *
 * - Writes only price_book.work_category (plus updated_at). Trade, slot, prices, names
 *   and active are never touched, so "cat:" is never written into trade.
 * - Scoped by company_id, and by owner_id for sales catalogs (ownerId null = the
 *   shop's owner catalog, owner_id is null).
 * - workCategory null / "" clears the reassignment so the name rules apply again.
 * - If migration 0067 hasn't been applied (undefined column), throws a clear message
 *   and changes nothing.
 */
export async function updatePriceBookWorkCategory(
  sql: Sql,
  input: { id: string; companyId: string; ownerId: string | null; workCategory: unknown },
): Promise<{ work_category: WorkCategoryId | null }> {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  if (!id) throw new Error("Product is required");
  const parsed = parseWorkCategoryInput(input.workCategory);
  if (!parsed.ok) throw new Error("Unknown work category");
  try {
    const updated = input.ownerId
      ? await sql<{ id: string }>`
          update price_book
          set work_category = ${parsed.value}, updated_at = now()
          where id = ${id} and company_id = ${input.companyId} and owner_id = ${input.ownerId}
          returning id
        `
      : await sql<{ id: string }>`
          update price_book
          set work_category = ${parsed.value}, updated_at = now()
          where id = ${id} and company_id = ${input.companyId} and owner_id is null
          returning id
        `;
    if (!updated[0]) throw new Error("Product not found");
  } catch (err) {
    if (isUndefinedColumnError(err)) throw new Error(WORK_CATEGORY_UNAVAILABLE_MESSAGE);
    throw err;
  }
  return { work_category: parsed.value };
}

type OwnerCatalogRow = {
  trade: string;
  slot: string;
  manufacturer: string | null;
  product_name: string;
  sku: string | null;
  color: string | null;
  unit: string;
  cost: unknown;
  sell: unknown;
  warranty_years: unknown;
  warranty_terms: string | null;
  description?: string | null;
  photo?: string | null;
  work_category?: string | null;
};

const toNumberOrNull = (value: unknown): number | null =>
  value == null ? null : typeof value === "number" ? value : Number(value);

/**
 * R1.3: a sales user's first copy of the owner's catalog carries the owner's saved
 * work_category values. Copies only the owner's active rows, into rows owned by the
 * sales user. If migration 0067 hasn't been applied (no work_category column), falls
 * back to the previous copy without that column.
 */
export async function copyOwnerProductsToSalesCatalog(
  sql: Sql,
  companyId: string,
  salesUserId: string,
): Promise<number> {
  const ownerBook = await sql<OwnerCatalogRow>`
    select * from price_book
    where company_id = ${companyId} and owner_id is null and active = true
  `;
  let withCategory = true;
  let copied = 0;
  for (const row of ownerBook) {
    const base = [
      crypto.randomUUID(), companyId, row.trade, row.slot, row.manufacturer,
      row.product_name, row.sku, row.color, row.unit,
      toNumberOrNull(row.cost), toNumberOrNull(row.sell),
      toNumberOrNull(row.warranty_years), row.warranty_terms,
      row.description ?? null, row.photo ?? null, salesUserId,
    ];
    if (withCategory) {
      try {
        await sql.query(
          `insert into price_book (
            id, company_id, trade, slot, manufacturer, product_name, sku, color, unit,
            cost, sell, warranty_years, warranty_terms, description, photo, owner_id, work_category
          ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [...base, row.work_category ?? null],
        );
        copied += 1;
        continue;
      } catch (err) {
        if (!isUndefinedColumnError(err)) throw err;
        withCategory = false;
      }
    }
    await sql.query(
      `insert into price_book (
        id, company_id, trade, slot, manufacturer, product_name, sku, color, unit,
        cost, sell, warranty_years, warranty_terms, description, photo, owner_id
      ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      base,
    );
    copied += 1;
  }
  return copied;
}
