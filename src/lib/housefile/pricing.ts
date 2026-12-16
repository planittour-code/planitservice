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
 * Pro is $4.99/month or $45/year; the upgrade delta ($2.00/month, $20/year) is derived from the two.
 */
export const PROPERTY_MONTHLY = 2.99;
export const PROPERTY_ANNUAL = 25;
export const PRO_MONTHLY = 4.99;
export const PRO_ANNUAL = 45;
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

/**
 * What a Standard -> Pro upgrade costs on the given billing cadence. Annual shows yearly
 * figures ($20 extra, $25 -> $45), monthly shows monthly ones ($2.00 extra, $2.99 -> $4.99).
 */
export function proUpgradeFee(cadence: "monthly" | "annual") {
  return cadence === "annual"
    ? {
        amount: dollars(PRO_UPGRADE_ANNUAL),
        period: "year",
        from: dollars(PROPERTY_ANNUAL),
        to: dollars(PRO_ANNUAL),
      }
    : {
        amount: dollarsExact(PRO_UPGRADE_MONTHLY),
        period: "month",
        from: dollars(PROPERTY_MONTHLY),
        to: dollars(PRO_MONTHLY),
      };
}

/** Always two decimals, for fees such as the Pro upgrade ($2.00). */
export function dollarsExact(n: number) {
  return n.toFixed(2);
}

export function dollars(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}
