/** Contractor shop. Billed per work category the shop offers. Extra seats are billed. */
export const SHOP_MONTHLY = 10;
export const SHOP_ANNUAL = 100;
export const SEAT_MONTHLY = 5;
export const SEAT_ANNUAL = 50;

export function shopCategoryTotal(count: number, cadence: "monthly" | "annual" = "monthly") {
  const n = Math.max(0, Math.floor(count));
  return cadence === "annual" ? n * SHOP_ANNUAL : n * SHOP_MONTHLY;
}

/**
 * Homeowner PlanitService — billed per property. Standard is $2.99/month or $25/year.
 * Pro is unchanged ($9.99/month, $99/year); the upgrade delta is derived from the two.
 */
export const PROPERTY_MONTHLY = 2.99;
export const PROPERTY_ANNUAL = 25;
export const PRO_MONTHLY = 9.99;
export const PRO_ANNUAL = 99;
/** Extra charged to move a Standard property to Pro (same cadence). */
export const PRO_UPGRADE_MONTHLY = Math.round((PRO_MONTHLY - PROPERTY_MONTHLY) * 100) / 100;
export const PRO_UPGRADE_ANNUAL = Math.round((PRO_ANNUAL - PROPERTY_ANNUAL) * 100) / 100;

/** Property manager portfolio. Base includes 10 houses. Extra houses are billed. */
export const MANAGE_TRIAL_DAYS = 14;
export const MANAGE_INCLUDED = 10;
export const MANAGE_MONTHLY = 39.99;
export const MANAGE_ANNUAL = 399;
export const MANAGE_EXTRA_MONTHLY = 3.99;
export const MANAGE_EXTRA_ANNUAL = 39.99;
/** Owner is one office seat. Extra seats are billed like extra houses. */
export const MANAGE_SEAT_MONTHLY = 5;
export const MANAGE_SEAT_ANNUAL = 50;

export function dollars(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}
