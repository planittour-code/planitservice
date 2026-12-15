/** Rules for the public estimate forms: ask, and if they do not know, let them continue. Pure, so it tests in plain Node. */

export type LeadContactInput = {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  addressLine?: string | null;
};

export type LeadContact = { name: string; email: string; phone: string; address: string };

const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function phoneDigits(raw: string | null | undefined) {
  return (raw ?? "").replace(/\D/g, "");
}

/** A callback number a shop can dial: at least 7 digits. */
export function isCallbackPhone(raw: string | null | undefined) {
  const digits = phoneDigits(raw);
  return digits.length >= 7 && digits.length <= 15;
}

/**
 * The only required answers: a name, a way to call back (phone OR email), and the street address.
 * Everything else about the job is optional. A malformed email is dropped when a good phone is there.
 */
export function validateLeadContact(
  input: LeadContactInput,
): { ok: true; contact: LeadContact } | { ok: false; error: string } {
  const name = (input.name ?? "").trim();
  const address = (input.addressLine ?? "").trim();
  const emailRaw = (input.email ?? "").trim().toLowerCase();
  const phone = (input.phone ?? "").trim();
  if (name.length < 2) return { ok: false, error: "Need a name." };
  if (address.length < 4) return { ok: false, error: "Need the street address." };
  const goodEmail = MAIL.test(emailRaw) ? emailRaw : "";
  const goodPhone = isCallbackPhone(phone) ? phone : "";
  if (!goodEmail && !goodPhone) {
    return {
      ok: false,
      error: emailRaw
        ? "That email does not look right. Add a phone number or fix the email so the shop can call you back."
        : "Add a phone number or an email so the shop can call you back.",
    };
  }
  return { ok: true, contact: { name, email: goodEmail, phone: goodPhone, address } };
}

/** tel: href for a shop phone, or null when the shop has none we can dial. */
export function telHref(raw: string | null | undefined) {
  if (!isCallbackPhone(raw)) return null;
  const digits = phoneDigits(raw);
  const plus = (raw ?? "").trim().startsWith("+") || digits.length > 10;
  return `tel:${plus ? "+" : ""}${digits}`;
}

/** 678-698-0393 style for US numbers; anything else is shown as typed. */
export function displayPhone(raw: string | null | undefined) {
  const text = (raw ?? "").trim();
  const digits = phoneDigits(text);
  const us = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (us.length === 10 && !text.startsWith("+")) return `${us.slice(0, 3)}-${us.slice(3, 6)}-${us.slice(6)}`;
  return text;
}

const TRADE_STEMS: Record<string, string[]> = {
  paint: ["paint"],
  gutters: ["gutter"],
  roof: ["roof"],
  siding: ["siding"],
  windows: ["window"],
  deck: ["deck"],
  drainage: ["drain"],
};

/**
 * One-tap default for the work category. A shop named for its trade ("Painting Plus",
 * "Gutters Plus") starts on that trade; otherwise the shop's first listed category.
 * Returns "" when the shop lists nothing.
 */
export function defaultWorkId(
  shop: { name?: string | null; slug?: string | null },
  offered: { id: string; name?: string }[],
) {
  if (offered.length === 0) return "";
  const hay = `${shop.name ?? ""} ${shop.slug ?? ""}`.toLowerCase();
  for (const item of offered) {
    const stems = TRADE_STEMS[item.id] ?? [item.id.replace(/s$/, "")];
    if (stems.some((stem) => hay.includes(stem))) return item.id;
  }
  return offered[0].id;
}

/** Longest free-text note we keep from the public forms. */
export const MAX_NOTE = 1000;

/**
 * The customer's own words, as plain text: control characters out, line breaks kept, trimmed and
 * capped. It is escaped wherever it lands in HTML.
 */
export function cleanNote(raw: string | null | undefined) {
  return (raw ?? "")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_NOTE);
}
