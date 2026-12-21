/**
 * Saved workers per shop (Work Order assignee dropdown).
 *
 * Backed by shop_workers (migration 0064). Every read and write is scoped by
 * company_id. Reads and writes degrade gracefully when 0064 has not been
 * applied yet: listing returns "not ready" with an empty list, and adding
 * throws a clear message, so the rest of the work order flow keeps working.
 *
 * Keep this module free of "@/..." imports so tests can load it with plain Node.
 */
import type { Sql } from "../db";
import { normalizeAssigneeEmail } from "./work-orders";

export type ShopWorker = {
  id: string;
  company_id: string;
  name: string;
  email: string;
  created_at: string;
};

export type ShopWorkersResult = {
  workers: ShopWorker[];
  /** False when the shop_workers table is not there yet (migration 0064 pending). */
  ready: boolean;
};

/** Postgres 42P01 = undefined_table. */
export function isMissingTableError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  if (code === "42P01") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /relation "?shop_workers"? does not exist/i.test(msg);
}

export function normalizeWorkerName(value: string | null | undefined): string {
  const s = (value ?? "").trim().replace(/\s+/g, " ");
  if (!s) throw new Error("Enter the worker's name.");
  if (s.length > 120) throw new Error("Worker name is too long.");
  return s;
}

export async function listShopWorkers(sql: Sql, companyId: string): Promise<ShopWorkersResult> {
  try {
    const workers = await sql<ShopWorker>`
      select * from shop_workers where company_id = ${companyId} order by lower(name), email
    `;
    return { workers, ready: true };
  } catch (err) {
    if (isMissingTableError(err)) return { workers: [], ready: false };
    throw err;
  }
}

/**
 * Save a worker for the shop. Adding the same email again updates the name
 * instead of failing, so the dropdown never lists one email twice.
 */
export async function addShopWorker(
  sql: Sql,
  companyId: string,
  input: { name: string; email: string },
): Promise<ShopWorker> {
  const name = normalizeWorkerName(input.name);
  const email = normalizeAssigneeEmail(input.email);
  if (!email) throw new Error("Enter the worker's email.");
  try {
    const rows = await sql<ShopWorker>`
      insert into shop_workers (id, company_id, name, email)
      values (${crypto.randomUUID()}, ${companyId}, ${name}, ${email})
      on conflict (company_id, email) do update set name = excluded.name
      returning *
    `;
    return rows[0]!;
  } catch (err) {
    if (isMissingTableError(err)) {
      throw new Error("Saved workers are not available yet. You can still type the worker's email.");
    }
    throw err;
  }
}
