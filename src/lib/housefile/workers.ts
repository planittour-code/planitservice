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
  /** "1099" contractor or "w2" employee (migration 0068). Null = not set. */
  employment_type?: WorkerEmploymentType | null;
};

export const WORKER_EMPLOYMENT_TYPES = ["1099", "w2"] as const;
export type WorkerEmploymentType = (typeof WORKER_EMPLOYMENT_TYPES)[number];

/** "", null, undefined -> null (not set). Accepts "1099", "W2", "w-2", "W2 employee". */
export function normalizeEmploymentType(value: string | null | undefined): WorkerEmploymentType | null {
  const s = (value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!s) return null;
  if (s === "1099" || s === "1099contractor" || s === "contractor") return "1099";
  if (s === "w2" || s === "w2employee" || s === "employee") return "w2";
  throw new Error("Pick 1099 contractor or W2 employee.");
}

export function employmentTypeLabel(type: string | null | undefined): string {
  if (type === "1099") return "1099 contractor";
  if (type === "w2") return "W2 employee";
  return "";
}

/** Postgres 42703 = undefined_column (migration 0068 not applied yet). */
function isMissingColumnError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  if (code === "42703") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /column "?employment_type"? .*does not exist/i.test(msg);
}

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
    return { workers: workers.map((w) => ({ ...w, employment_type: w.employment_type ?? null })), ready: true };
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
  input: { name: string; email: string; employmentType?: string | null },
): Promise<ShopWorker> {
  const name = normalizeWorkerName(input.name);
  const email = normalizeAssigneeEmail(input.email);
  if (!email) throw new Error("Enter the worker's email.");
  const typeGiven = input.employmentType !== undefined;
  const employmentType = typeGiven ? normalizeEmploymentType(input.employmentType) : null;
  try {
    if (typeGiven) {
      try {
        const rows = await sql<ShopWorker>`
          insert into shop_workers (id, company_id, name, email, employment_type)
          values (${crypto.randomUUID()}, ${companyId}, ${name}, ${email}, ${employmentType})
          on conflict (company_id, email) do update
            set name = excluded.name,
                employment_type = coalesce(excluded.employment_type, shop_workers.employment_type)
          returning *
        `;
        return rows[0]!;
      } catch (err) {
        // Before migration 0068 the column is missing: save name + email as before.
        if (!isMissingColumnError(err)) throw err;
      }
    }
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

/**
 * Mark a saved worker as a 1099 contractor or W2 employee (or clear it with null).
 * Scoped by company_id: another shop's worker is "not found".
 */
export async function setShopWorkerEmploymentType(
  sql: Sql,
  companyId: string,
  workerId: string,
  employmentType: string | null,
): Promise<ShopWorker> {
  const type = normalizeEmploymentType(employmentType);
  try {
    const rows = await sql<ShopWorker>`
      update shop_workers set employment_type = ${type}
      where id = ${workerId} and company_id = ${companyId}
      returning *
    `;
    if (!rows[0]) throw new Error("Worker not found");
    return rows[0];
  } catch (err) {
    if (isMissingTableError(err) || isMissingColumnError(err)) {
      throw new Error("Worker type is not available yet.");
    }
    throw err;
  }
}
