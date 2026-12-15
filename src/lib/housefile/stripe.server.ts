import type { CheckoutKind } from "@/lib/housefile/stripe";
import { getStripe, stripeIsTest } from "@/lib/housefile/stripe-client.server";
import {
  clearPortfolioSubscription,
  markPortfolioPaid,
  syncPortfolioSubscription,
} from "@/lib/housefile/portfolio-entitlement.server";
import {
  claimPaidShopSession,
  confirmPaidShopSession,
  markShopPaid,
  readPaidShopSession,
} from "@/lib/housefile/stripe-shop.server";
import { MANAGE_TRIAL_DAYS } from "@/lib/housefile/pricing";

export { getStripe, stripeIsTest } from "@/lib/housefile/stripe-client.server";
export {
  clearPortfolioSubscription,
  markPortfolioPaid,
  syncPortfolioSubscription,
} from "@/lib/housefile/portfolio-entitlement.server";
export {
  claimPaidShopSession,
  confirmPaidShopSession,
  markShopPaid,
  readPaidShopSession,
} from "@/lib/housefile/stripe-shop.server";

/**
 * Retired Homeowner Standard prices ($7.99/month, $79.99/year). Never used for new checkouts.
 * Subscribers who bought on these keep them until Stripe says otherwise. Plan detection is by
 * checkout metadata.kind (standard_monthly / standard_annual), not by price id, so they stay valid.
 */
export const LEGACY_HOMEOWNER_STANDARD_PRICE_IDS: readonly string[] = [
  "price_1U84eaA3tQnfBXBTvY1wUgHn",
  "price_1U84fYA3tQnfBXBTe0TgpXgd",
];

export function isLegacyHomeownerStandardPriceId(id: string | null | undefined) {
  return !!id && LEGACY_HOMEOWNER_STANDARD_PRICE_IDS.includes(id);
}

/**
 * Retired Homeowner Pro prices ($9.99/month, $99/year). Never used for new checkouts; existing
 * Pro subscribers keep them. Plan detection is by checkout metadata.kind (pro_monthly /
 * pro_annual), not by price id, so they stay valid.
 */
export const LEGACY_HOMEOWNER_PRO_PRICE_IDS: readonly string[] = [
  "price_1U84jMA3tQnfBXBTngBaqlfo",
  "price_1U84k4A3tQnfBXBT8kRJMgGH",
];

export function isLegacyHomeownerProPriceId(id: string | null | undefined) {
  return !!id && LEGACY_HOMEOWNER_PRO_PRICE_IDS.includes(id);
}

/**
 * Live catalog. Used only with sk_live. Test mode must set STRIPE_PRICE_* env.
 * Homeowner Standard ($2.99/month, $25/year) and Pro ($4.99/month, $45/year) have no built-in
 * ids on purpose: the retired ids above must never be charged by mistake, so checkout fails
 * loudly until STRIPE_PRICE_HOMEOWNER_MONTHLY_299, STRIPE_PRICE_HOMEOWNER_ANNUAL_25,
 * STRIPE_PRICE_HOMEOWNER_PRO_MONTHLY_499 and STRIPE_PRICE_HOMEOWNER_PRO_ANNUAL_45 are set in Netlify.
 */
const LIVE_PRICES: Record<CheckoutKind, string> = {
  standard_monthly: "",
  standard_annual: "",
  pro_monthly: "",
  pro_annual: "",
  shop_monthly: "price_1U84ntA3tQnfBXBTLOOhheMh",
  shop_annual: "price_1U84obA3tQnfBXBTHrOLzQ6m",
  // Extra shop seat — STRIPE_PRICE_SEAT_MONTHLY / prod_V95Ugv4ys4ZZBu, $5/month.
  seat_monthly: "price_1U8nJaPNiO3QnmB44sb5Hjm8",
  manage_monthly: "price_1UDW4FPNiO3QnmB4qD1pdm0x",
  manage_annual: "price_1UDW5NPNiO3QnmB4d6Ze4U59",
  manage_extra_monthly: "price_1UDW7cPNiO3QnmB4sTmTb7lp",
  manage_extra_annual: "price_1UDW8FPNiO3QnmB4NRMYNdI4",
  manage_seat_monthly: "price_1U8nJaPNiO3QnmB44sb5Hjm8",
  manage_seat_annual: "price_1UDqhQPNiO3QnmB4x9l2XbPr",
};

const PRICE_ENV: Record<CheckoutKind, string> = {
  standard_monthly: "STRIPE_PRICE_HOMEOWNER_MONTHLY_299",
  standard_annual: "STRIPE_PRICE_HOMEOWNER_ANNUAL_25",
  pro_monthly: "STRIPE_PRICE_HOMEOWNER_PRO_MONTHLY_499",
  pro_annual: "STRIPE_PRICE_HOMEOWNER_PRO_ANNUAL_45",
  shop_monthly: "STRIPE_PRICE_SHOP_MONTHLY",
  shop_annual: "STRIPE_PRICE_SHOP_ANNUAL",
  seat_monthly: "STRIPE_PRICE_SEAT_MONTHLY",
  manage_monthly: "STRIPE_PRICE_MANAGE_MONTHLY",
  manage_annual: "STRIPE_PRICE_MANAGE_ANNUAL",
  manage_extra_monthly: "STRIPE_PRICE_MANAGE_EXTRA_MONTHLY",
  manage_extra_annual: "STRIPE_PRICE_MANAGE_EXTRA_ANNUAL",
  manage_seat_monthly: "STRIPE_PRICE_MANAGE_SEAT_MONTHLY",
  manage_seat_annual: "STRIPE_PRICE_MANAGE_SEAT_ANNUAL",
};

/** Map plan kind -> Stripe Price id (Dashboard → Product → Price). */
export function priceIdFor(kind: CheckoutKind): string {
  const fromEnv = process.env[PRICE_ENV[kind]]?.trim() || "";
  if (fromEnv) return fromEnv;
  if (stripeIsTest()) {
    throw new Error(
      `No Stripe test price for ${kind}. Run node scripts/stripe-test-catalog.mjs with sk_test, then set ${PRICE_ENV[kind]}.`,
    );
  }
  const id = LIVE_PRICES[kind]?.trim();
  if (!id) {
    throw new Error(
      `No Stripe price configured for ${kind}. Set ${PRICE_ENV[kind]} in Netlify (see stripe.server.ts).`,
    );
  }
  return id;
}

function appOrigin(): string {
  return (
    process.env.BETTER_AUTH_URL?.replace(/\/$/, "") ||
    process.env.URL?.replace(/\/$/, "") ||
    process.env.DEPLOY_PRIME_URL?.replace(/\/$/, "") ||
    "http://localhost:8080"
  );
}

function isManageBaseKind(kind: CheckoutKind): boolean {
  return kind === "manage_monthly" || kind === "manage_annual";
}

export async function createCheckoutSessionUrl(input: {
  kind: CheckoutKind;
  customerEmail?: string | null;
  userId?: string;
  shopName?: string;
  officeName?: string;
  propertyId?: string;
  quantity?: number;
  trades?: string;
  successPath: string;
  cancelPath: string;
}): Promise<string> {
  const stripe = getStripe();
  const price = priceIdFor(input.kind);
  const origin = appOrigin();
  const metadata = {
    userId: input.userId ?? "",
    kind: input.kind,
    propertyId: input.propertyId ?? "",
    shopName: input.shopName ?? "",
    officeName: input.officeName ?? "",
    trades: input.trades ?? "",
  };
  let customerId: string | undefined;
  if (input.kind === "seat_monthly" && input.userId) {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const shop = await sql<{ stripe_customer_id: string | null }>`
      select stripe_customer_id from companies
      where user_id = ${input.userId} and id <> ${"co_household"}
      limit 1
    `;
    customerId = shop[0]?.stripe_customer_id?.trim() || undefined;
  }
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price, quantity: input.quantity && input.quantity > 1 ? input.quantity : 1 }],
    success_url: `${origin}${input.successPath}${input.successPath.includes("?") ? "&" : "?"}session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${input.cancelPath}`,
    allow_promotion_codes: true,
    // 100% staff coupons can complete without a card; paid checkouts still require one.
    payment_method_collection: "if_required",
    ...(customerId
      ? { customer: customerId }
      : { customer_email: input.customerEmail || undefined }),
    client_reference_id: input.userId || undefined,
    metadata,
    subscription_data: {
      metadata,
      ...(isManageBaseKind(input.kind) ? { trial_period_days: MANAGE_TRIAL_DAYS } : {}),
    },
  });
  if (!session.url) throw new Error("Stripe did not return a checkout URL.");
  // Funnel signup = base Portfolio only — not extras/seats.
  if (isManageBaseKind(input.kind)) {
    const { trackEvent } = await import("@/lib/housefile/analytics.server");
    await trackEvent({
      name: "portfolio_signup_started",
      eventKey: `portfolio_signup_started:${session.id}`,
      userId: input.userId || null,
      sessionId: session.id,
    });
  }
  return session.url;
}

export async function createPortalSessionUrl(input: {
  customerId?: string | null;
  customerEmail?: string | null;
  returnPath: string;
}): Promise<string> {
  const stripe = getStripe();
  const origin = appOrigin();
  let customerId = input.customerId?.trim() || undefined;

  if (!customerId && input.customerEmail) {
    const found = await stripe.customers.list({ email: input.customerEmail, limit: 1 });
    customerId = found.data[0]?.id;
  }
  if (!customerId) {
    throw new Error(
      "No Stripe customer found for this account yet. Complete a checkout first, or use the email from your Stripe receipt.",
    );
  }

  const portal = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: `${origin}${input.returnPath}`,
  });
  return portal.url;
}

function shopEmailFromSession(session: {
  customer_email?: string | null;
  customer_details?: { email?: string | null } | null;
}) {
  return (session.customer_details?.email ?? session.customer_email ?? "").trim().toLowerCase();
}

function isHomeownerKind(kind: string) {
  return (
    kind === "standard_monthly" ||
    kind === "standard_annual" ||
    kind === "pro_monthly" ||
    kind === "pro_annual"
  );
}

export async function confirmPaidHomeownerSession(input: { sessionId: string; userId: string }) {
  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(input.sessionId);
  const kind = session.metadata?.kind ?? "";
  const paid =
    session.payment_status === "paid" ||
    session.payment_status === "no_payment_required" ||
    session.status === "complete";
  if (!paid || !isHomeownerKind(kind)) return { ok: false as const };
  const ownerId = session.metadata?.userId?.trim() || "";
  if (ownerId && ownerId !== input.userId) {
    throw new Error("That checkout belongs to another account.");
  }
  const propertyId = session.metadata?.propertyId?.trim() || "";
  if (!propertyId) return { ok: false as const };
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const owned = await sql<{ id: string }>`
    select id from properties
    where id = ${propertyId} and homeowner_user_id = ${input.userId}
    limit 1
  `;
  if (!owned[0]) throw new Error("That checkout is for another property.");
  const pro = kind === "pro_monthly" || kind === "pro_annual";
  const cadence = kind.endsWith("_annual") ? "annual" : "monthly";
  await sql`
    update property_plans
    set status = ${"active"},
        tier = ${pro ? "pro" : "standard"},
        cadence = ${cadence}
    where property_id = ${propertyId}
  `;
  if (pro) {
    await sql`
      insert into homeowner_profiles (user_id, plan, status)
      values (${input.userId}, ${"plus"}, ${"active"})
      on conflict (user_id) do update set plan = ${"plus"}, status = ${"active"}
    `;
  }
  return { ok: true as const, propertyId, pro };
}

export async function readPaidManageSession(sessionId: string) {
  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  const kind = session.metadata?.kind ?? "";
  const paid =
    session.payment_status === "paid" ||
    session.payment_status === "no_payment_required" ||
    session.status === "complete";
  const base = kind === "manage_monthly" || kind === "manage_annual";
  const extra = kind === "manage_extra_monthly" || kind === "manage_extra_annual";
  const seat = kind === "manage_seat_monthly" || kind === "manage_seat_annual";
  if (!paid || (!base && !extra && !seat)) {
    return { ok: false as const };
  }
  const email = shopEmailFromSession(session);
  if (!email) return { ok: false as const };
  let quantity = 1;
  if (extra || seat) {
    const full = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["line_items"] });
    quantity = full.line_items?.data[0]?.quantity ?? 1;
  }
  const customerId = typeof session.customer === "string" ? session.customer : null;
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : null;
  return {
    ok: true as const,
    email,
    userId: session.metadata?.userId?.trim() || "",
    officeName: session.metadata?.officeName?.trim() || "",
    extra,
    seat,
    quantity,
    customerId,
    subscriptionId,
  };
}

export async function claimPaidManageSession(input: {
  sessionId: string;
  password: string;
  name?: string;
}) {
  const paid = await readPaidManageSession(input.sessionId);
  if (!paid.ok) throw new Error("Checkout did not finish. Open a portfolio to try again.");
  if (paid.extra) throw new Error("Sign in, then add extra houses from the portfolio.");
  if (paid.seat) throw new Error("Sign in, then add office seats from Office settings.");
  if (input.password.trim().length < 8) throw new Error("Password must be at least 8 characters.");

  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const existing = await sql<{ id: string }>`
    select id from "user" where lower(email) = ${paid.email} limit 1
  `;
  if (existing[0]) {
    throw new Error("That email already has an account. Sign in, then open a portfolio from the explainer.");
  }

  const { auth } = await import("@/lib/auth/server");
  const name =
    input.name?.trim() || paid.officeName || paid.email.split("@")[0] || "Property manager";
  const signed = await auth.api.signUpEmail({
    body: { email: paid.email, password: input.password, name },
  });
  const userId = signed.user.id;
  await markPortfolioPaid(userId, paid.email, paid.officeName || name, {
    customerId: paid.customerId,
    subscriptionId: paid.subscriptionId,
  });
  return { ok: true as const, email: paid.email };
}

export async function grantManageExtraSlots(input: {
  userId: string;
  sessionId: string;
  quantity: number;
}) {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql<{ id: string; paid_at: Date | string | null }>`
    select id, paid_at from portfolios where user_id = ${input.userId} limit 1
  `;
  const portfolioId = rows[0]?.id;
  if (!portfolioId) throw new Error("Open a portfolio before adding extra houses.");
  if (!rows[0]?.paid_at) {
    throw new Error("Portfolio must be active or on trial before adding extra houses.");
  }
  const recorded = await sql<{ session_id: string }>`
    insert into portfolio_billing_events (session_id, portfolio_id, kind, quantity)
    values (${input.sessionId}, ${portfolioId}, ${"manage_extra"}, ${input.quantity})
    on conflict (session_id) do nothing
    returning session_id
  `;
  if (recorded[0]) {
    await sql`
      update portfolios
      set extra_slots = extra_slots + ${input.quantity},
          paid_at = coalesce(paid_at, now())
      where id = ${portfolioId}
    `;
  }
}

export async function grantManageExtraSeats(input: {
  userId: string;
  sessionId: string;
  quantity: number;
}) {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql<{ id: string; paid_at: Date | string | null }>`
    select id, paid_at from portfolios where user_id = ${input.userId} limit 1
  `;
  const portfolioId = rows[0]?.id;
  if (!portfolioId) throw new Error("Open a portfolio before adding office seats.");
  if (!rows[0]?.paid_at) {
    throw new Error("Portfolio must be active or on trial before adding office seats.");
  }
  const recorded = await sql<{ session_id: string }>`
    insert into portfolio_billing_events (session_id, portfolio_id, kind, quantity)
    values (${input.sessionId}, ${portfolioId}, ${"manage_seat"}, ${input.quantity})
    on conflict (session_id) do nothing
    returning session_id
  `;
  if (recorded[0]) {
    await sql`
      update portfolios
      set extra_seats = extra_seats + ${input.quantity},
          paid_at = coalesce(paid_at, now())
      where id = ${portfolioId}
    `;
  }
}

export async function grantShopExtraSeats(input: {
  userId: string;
  sessionId: string;
  quantity: number;
}) {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql<{ id: string; shop_paid_at: Date | string | null }>`
    select id, shop_paid_at from companies
    where user_id = ${input.userId} and id <> ${"co_household"}
    limit 1
  `;
  const companyId = rows[0]?.id;
  if (!companyId) throw new Error("Open a shop before adding sales seats.");
  if (!rows[0]?.shop_paid_at) {
    throw new Error("The shop must be paid before adding sales seats.");
  }
  const recorded = await sql<{ session_id: string }>`
    insert into shop_billing_events (session_id, company_id, kind, quantity)
    values (${input.sessionId}, ${companyId}, ${"seat_monthly"}, ${input.quantity})
    on conflict (session_id) do nothing
    returning session_id
  `;
  if (recorded[0]) {
    await sql`
      update companies
      set extra_seats = extra_seats + ${input.quantity}
      where id = ${companyId}
    `;
  }
}

export async function readPaidShopSeatSession(sessionId: string) {
  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["line_items"] });
  const kind = session.metadata?.kind ?? "";
  const paid =
    session.payment_status === "paid" ||
    session.payment_status === "no_payment_required" ||
    session.status === "complete";
  if (!paid || kind !== "seat_monthly") return { ok: false as const };
  return {
    ok: true as const,
    userId: session.metadata?.userId?.trim() || "",
    quantity: session.line_items?.data[0]?.quantity ?? 1,
  };
}

export async function confirmPaidShopSeatSession(input: { sessionId: string; userId: string }) {
  const paid = await readPaidShopSeatSession(input.sessionId);
  if (!paid.ok) return { ok: false as const };
  if (paid.userId && paid.userId !== input.userId) {
    throw new Error("That checkout belongs to another account.");
  }
  await grantShopExtraSeats({
    userId: input.userId,
    sessionId: input.sessionId,
    quantity: paid.quantity,
  });
  return { ok: true as const };
}

export async function confirmPaidManageSession(input: { sessionId: string; userId: string }) {
  const paid = await readPaidManageSession(input.sessionId);
  if (!paid.ok) return { ok: false as const };
  if (paid.userId && paid.userId !== input.userId) {
    throw new Error("That checkout belongs to another account.");
  }
  const { getSessionUser } = await import("@/lib/auth/verify.server");
  const session = await getSessionUser();
  if (paid.seat) {
    await grantManageExtraSeats({
      userId: input.userId,
      sessionId: input.sessionId,
      quantity: paid.quantity,
    });
    return { ok: true as const };
  }
  if (paid.extra) {
    await grantManageExtraSlots({
      userId: input.userId,
      sessionId: input.sessionId,
      quantity: paid.quantity,
    });
    return { ok: true as const, extra: true as const };
  }
  await markPortfolioPaid(input.userId, session?.email ?? paid.email, paid.officeName, {
    customerId: paid.customerId,
    subscriptionId: paid.subscriptionId,
  });
  return { ok: true as const, extra: false as const };
}
