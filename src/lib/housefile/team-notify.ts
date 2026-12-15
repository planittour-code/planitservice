/** Who hears about a new estimate request: the whole shop team, one message each. No server imports, so it tests in plain Node. */

export type TeamEmailSource = {
  /** The shop's own address (companies.email). */
  companyEmail?: string | null;
  /** The owner's login email ("user".email for companies.user_id). */
  ownerUserEmail?: string | null;
  /** company_members rows: the owner row and every sales seat. */
  members?: { email?: string | null; role?: string | null }[];
};

function clean(value: string | null | undefined) {
  const email = (value ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

/** Owner first, then every seat. Lowercased, deduped, and anyone without a usable email is skipped. */
export function resolveTeamRecipients(source: TeamEmailSource): string[] {
  const members = source.members ?? [];
  const ordered = [
    source.companyEmail,
    source.ownerUserEmail,
    ...members.filter((m) => m.role === "owner").map((m) => m.email),
    ...members.filter((m) => m.role !== "owner").map((m) => m.email),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ordered) {
    const email = clean(raw);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

/**
 * One send per recipient. A failed send is logged and never stops the others or throws,
 * so the homeowner's submit always goes through.
 */
export async function sendToTeam(
  recipients: string[],
  send: (to: string) => Promise<unknown>,
  log: (message: string, err: unknown) => void = (message, err) => console.error(message, err),
): Promise<{ sent: number; failed: number }> {
  const results = await Promise.all(
    recipients.map(async (to) => {
      try {
        await send(to);
        return true;
      } catch (err) {
        log("[mail] estimate request team notice failed", err);
        return false;
      }
    }),
  );
  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent };
}
