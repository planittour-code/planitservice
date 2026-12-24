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
