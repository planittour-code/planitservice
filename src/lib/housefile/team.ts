/**
 * Team membership for a shop: invite Sales seats and Co-Owners, upgrade a
 * Sales member to Co-Owner, resend pending invites, and remove members safely.
 *
 * - "sales" members use a paid sales seat (companies.extra_seats).
 * - "owner" members (Co-Owners) get full owner access and never use a sales seat.
 * - The shop creator (companies.user_id) is the primary owner and is never
 *   downgraded or removed.
 *
 * Keep this module free of "@/..." imports so tests can load it with plain Node.
 */
import type { Sql } from "../db";
import type { ShopRole } from "./types";

export type TeamRole = ShopRole;

export function normalizeTeamRole(value: unknown): TeamRole {
  return value === "owner" ? "owner" : "sales";
}

type MemberRow = { id: string; email: string; user_id: string | null; role: string };
type ShopRef = {
  id: string;
  user_id: string;
  email: string | null;
  extra_seats: number | string | null;
};

export type AddTeamResult =
  | {
      ok: true;
      status: "invited" | "upgraded" | "already";
      memberRole: TeamRole;
      userId: string | null;
      /** True when an invite email should go out (new invite or pending upgrade). */
      sendInvite: boolean;
    }
  | { ok: false; status: "needSeat"; memberRole: "sales"; userId: null; sendInvite: false };

function lower(value: string | null | undefined) {
  return (value ?? "").trim().toLowerCase();
}

async function primaryOwnerEmails(sql: Sql, company: ShopRef): Promise<Set<string>> {
  const out = new Set<string>();
  const shopMail = lower(company.email);
  if (shopMail) out.add(shopMail);
  const rows = await sql<{ email: string | null }>`
    select email from "user" where id = ${company.user_id} limit 1
  `;
  const userMail = lower(rows[0]?.email);
  if (userMail) out.add(userMail);
  return out;
}

function isPrimaryOwner(company: ShopRef, member: MemberRow, ownerEmails: Set<string>) {
  return (
    member.user_id === company.user_id ||
    (member.role === "owner" && ownerEmails.has(lower(member.email)))
  );
}

async function userIdForEmail(sql: Sql, email: string): Promise<string | null> {
  const rows = await sql<{ id: string }>`
    select id from "user" where lower(email) = ${email} limit 1
  `;
  return rows[0]?.id ?? null;
}

export async function addTeamMemberRecord(
  sql: Sql,
  company: ShopRef,
  input: { email: string; role?: unknown },
): Promise<AddTeamResult> {
  const email = lower(input.email);
  const wanted = normalizeTeamRole(input.role);
  const ownerEmails = await primaryOwnerEmails(sql, company);
  const existing = (
    await sql<MemberRow>`
      select id, email, user_id, role from company_members
      where company_id = ${company.id} and lower(email) = ${email}
      limit 1
    `
  )[0];

  if (existing) {
    const current: TeamRole = existing.role === "owner" ? "owner" : "sales";
    const primary =
      isPrimaryOwner(company, existing, ownerEmails) ||
      existing.user_id === company.user_id ||
      ownerEmails.has(email);
    // Never downgrade anyone, never touch the primary shop creator, and treat
    // a repeat invite at the same role as a no-op.
    if (wanted === "sales" || current === "owner" || primary) {
      return {
        ok: true,
        status: "already",
        memberRole: current,
        userId: existing.user_id,
        sendInvite: false,
      };
    }
    // Upgrade Sales -> Owner (Co-Owner). Frees the sales seat it used.
    const userId = existing.user_id ?? (await userIdForEmail(sql, email));
    await sql`
      update company_members
      set role = ${"owner"}, user_id = coalesce(user_id, ${userId})
      where id = ${existing.id} and company_id = ${company.id}
    `;
    return {
      ok: true,
      status: "upgraded",
      memberRole: "owner",
      userId,
      sendInvite: userId == null,
    };
  }

  if (ownerEmails.has(email)) {
    return {
      ok: true,
      status: "already",
      memberRole: "owner",
      userId: company.user_id,
      sendInvite: false,
    };
  }

  if (wanted === "sales") {
    const sales = await sql<{ c: number }>`
      select count(*)::int as c from company_members
      where company_id = ${company.id} and role = ${"sales"}
    `;
    if (Number(sales[0]?.c ?? 0) >= Number(company.extra_seats ?? 0)) {
      return {
        ok: false,
        status: "needSeat",
        memberRole: "sales",
        userId: null,
        sendInvite: false,
      };
    }
  }

  const userId = await userIdForEmail(sql, email);
  await sql`
    insert into company_members (id, company_id, user_id, email, role)
    values (${crypto.randomUUID()}, ${company.id}, ${userId}, ${email}, ${wanted})
    on conflict (company_id, email) do update
      set role = case when company_members.role = 'owner' then 'owner' else excluded.role end,
          user_id = coalesce(company_members.user_id, excluded.user_id)
  `;
  return { ok: true, status: "invited", memberRole: wanted, userId, sendInvite: true };
}

/** Member an owner may resend an invite to: any Sales seat, or an unclaimed Co-Owner invite. */
export async function teamMemberForResend(
  sql: Sql,
  company: ShopRef,
  memberId: string,
): Promise<MemberRow & { memberRole: TeamRole }> {
  const rows = await sql<MemberRow>`
    select id, email, user_id, role from company_members
    where id = ${memberId} and company_id = ${company.id} and role in ('owner', 'sales')
    limit 1
  `;
  const member = rows[0];
  if (!member) throw new Error("That team member is not on this shop.");
  const memberRole: TeamRole = member.role === "owner" ? "owner" : "sales";
  if (memberRole === "owner") {
    const ownerEmails = await primaryOwnerEmails(sql, company);
    if (isPrimaryOwner(company, member, ownerEmails)) {
      throw new Error("That is the shop owner.");
    }
    if (member.user_id) throw new Error("That Co-Owner has already joined.");
  }
  return { ...member, memberRole };
}

/**
 * Remove a Sales seat or a Co-Owner. Never removes the acting owner, the
 * primary shop creator, or the last owner of the shop.
 */
export async function removeTeamMemberRecord(
  sql: Sql,
  company: ShopRef,
  actor: { userId: string; email?: string | null },
  memberId: string,
): Promise<{ ok: true; memberRole: TeamRole }> {
  const rows = await sql<MemberRow>`
    select id, email, user_id, role from company_members
    where id = ${memberId} and company_id = ${company.id}
    limit 1
  `;
  const member = rows[0];
  if (!member) throw new Error("That team member is not on this shop.");
  const memberRole: TeamRole = member.role === "owner" ? "owner" : "sales";
  const actorEmail = lower(actor.email);
  if (member.user_id === actor.userId || (actorEmail && lower(member.email) === actorEmail)) {
    throw new Error("You cannot remove yourself from the shop.");
  }
  if (memberRole === "owner") {
    const ownerEmails = await primaryOwnerEmails(sql, company);
    if (isPrimaryOwner(company, member, ownerEmails)) {
      throw new Error("The shop creator cannot be removed.");
    }
    const others = await sql<{ c: number }>`
      select count(*)::int as c from company_members
      where company_id = ${company.id} and role = ${"owner"} and id <> ${member.id}
    `;
    const creatorListed = await sql<{ c: number }>`
      select count(*)::int as c from company_members
      where company_id = ${company.id} and user_id = ${company.user_id}
    `;
    const remaining = Number(others[0]?.c ?? 0) + (Number(creatorListed[0]?.c ?? 0) > 0 ? 0 : 1);
    if (remaining < 1) throw new Error("The shop must keep at least one owner.");
  }
  await sql`
    delete from company_members
    where id = ${member.id} and company_id = ${company.id}
  `;
  return { ok: true, memberRole };
}
