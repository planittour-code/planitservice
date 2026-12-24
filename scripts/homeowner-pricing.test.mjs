import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const pricing = read("src/lib/housefile/pricing.ts");
const stripeServer = read("src/lib/housefile/stripe.server.ts");
const webhook = read("src/routes/api/stripe/webhook.ts");
const stripeTs = read("src/lib/housefile/stripe.ts");

test("Homeowner Standard is $2.99/month or $25/year; Pro is $4.99/month or $45/year; Portfolio is unchanged", () => {
  assert.match(pricing, /export const PROPERTY_MONTHLY = 2\.99;/);
  assert.match(pricing, /export const PROPERTY_ANNUAL = 25;/);
  assert.match(pricing, /export const PRO_MONTHLY = 4\.99;/);
  assert.match(pricing, /export const PRO_ANNUAL = 45;/);
  assert.match(pricing, /export const MANAGE_MONTHLY = 39\.99;/);
});

test("Pro upgrade fee is derived: $2.00/month and $20/year", () => {
  const num = (name) => Number(pricing.match(new RegExp("export const " + name + " = ([0-9.]+);"))[1]);
  const r2 = (n) => Math.round(n * 100) / 100;
  assert.equal(r2(num("PRO_MONTHLY") - num("PROPERTY_MONTHLY")), 2);
  assert.equal(r2(num("PRO_ANNUAL") - num("PROPERTY_ANNUAL")), 20);
  assert.match(pricing, /PRO_UPGRADE_MONTHLY = Math\.round\(\(PRO_MONTHLY - PROPERTY_MONTHLY\)/);
});

test("no stale Homeowner Standard price is shown in app copy", () => {
  for (const file of [
    "src/components/proposal-doc.tsx",
    "src/routes/home/index.tsx",
    "src/routes/homeowner.tsx",
    "src/lib/seo.ts",
    "public/llms.txt",
    "public/llms-full.txt",
    "src/components/upgrade-to-pro.tsx",
    "src/routes/home/add.tsx",
    "src/components/audience-tracks.tsx",
  ]) {
    assert.doesNotMatch(read(file), /(?<![0-9])(7\.99|79\.99|9\.99)/, file);
  }
  assert.match(read("public/llms-full.txt"), /Homeowner Pro: \$4\.99\/month per property or \$45\/year/);
  assert.match(read("public/llms-full.txt"), /Homeowner Standard: \$2\.99\/month per property or \$25\/year/);
});

test("both cadences stay selectable and map to their own checkout kinds", () => {
  assert.match(stripeTs, /"standard_monthly"/);
  assert.match(stripeTs, /"standard_annual"/);
  assert.match(read("src/routes/home/add.tsx"), /setCadence\("monthly"\)[\s\S]*setCadence\("annual"\)/);
});

test("checkout reads the new price ids from env and never falls back to the retired ones", () => {
  assert.match(stripeServer, /standard_monthly: "STRIPE_PRICE_HOMEOWNER_MONTHLY_299"/);
  assert.match(stripeServer, /standard_annual: "STRIPE_PRICE_HOMEOWNER_ANNUAL_25"/);
  assert.match(stripeServer, /LIVE_PRICES[^{]*\{\s*standard_monthly: "",\s*standard_annual: "",/);
  assert.match(stripeServer, /pro_monthly: "STRIPE_PRICE_HOMEOWNER_PRO_MONTHLY_499"/);
  assert.match(stripeServer, /pro_annual: "STRIPE_PRICE_HOMEOWNER_PRO_ANNUAL_45"/);
  assert.match(stripeServer, /pro_monthly: "",\s*pro_annual: "",/);
  assert.doesNotMatch(stripeServer, /STRIPE_PRICE_STANDARD_(MONTHLY|ANNUAL)|STRIPE_PRICE_PRO_(MONTHLY|ANNUAL)/);
});

test("retired $7.99 / $79.99 price ids stay recognised; plan detection is by metadata.kind", () => {
  assert.match(stripeServer, /LEGACY_HOMEOWNER_STANDARD_PRICE_IDS/);
  assert.match(stripeServer, /price_1U84eaA3tQnfBXBTvY1wUgHn/);
  assert.match(stripeServer, /price_1U84fYA3tQnfBXBTe0TgpXgd/);
  assert.match(stripeServer, /LEGACY_HOMEOWNER_PRO_PRICE_IDS/);
  assert.match(stripeServer, /price_1U84jMA3tQnfBXBTngBaqlfo/);
  assert.match(stripeServer, /price_1U84k4A3tQnfBXBT8kRJMgGH/);
  assert.match(webhook, /kind === "pro_monthly" \|\| kind === "pro_annual"/);
  assert.match(webhook, /kind === "standard_monthly" \|\| kind === "standard_annual"/);
  assert.match(webhook, /const cadence = kind\.endsWith\("_annual"\)/);
});

// pricing.ts is plain constants and small functions, so strip the type annotations and run it.
function loadPricing() {
  const js = pricing
    .replace(/export /g, "")
    .replace(/cadence: "monthly" \| "annual"( = "monthly")?/g, "cadence")
    .replace(/\(n: number\)/g, "(n)")
    .replace(/\(count: number, cadence[^)]*\)/g, "(count, cadence = 'monthly')");
  return new Function(js + "; return { proUpgradeFee, dollars, dollarsExact };")();
}

test("Pro upgrade fee follows the billing cadence", () => {
  const { proUpgradeFee } = loadPricing();
  assert.deepEqual(proUpgradeFee("monthly"), { amount: "2.00", period: "month", from: "2.99", to: "4.99" });
  assert.deepEqual(proUpgradeFee("annual"), { amount: "20", period: "year", from: "25", to: "45" });
});

test("homeowner landing removes street address / keep this file, separates steps, makes Request Estimates free for homeowners, and sets Commercial to Pro", () => {
  const homeowner = read("src/routes/homeowner.tsx");
  const upgrade = read("src/components/upgrade-to-pro.tsx");
  const add = read("src/routes/home/add.tsx");
  const server = read("src/lib/housefile/server.ts");
  // /homeowner: no Keep this file or street address on the landing signup page
  assert.doesNotMatch(homeowner, /Keep this file/);
  assert.doesNotMatch(homeowner, /start-street/);
  // /homeowner: explicit validation prevents silent submit freeze
  assert.match(homeowner, /noValidate/);
  assert.match(homeowner, /role="alert"/);
  // /homeowner: Commercial properties use Pro
  assert.match(homeowner, /effectiveTier: "standard" \| "pro" = commercial \? "pro" : tier/);
  assert.match(homeowner, /free for homeowners/i);
  // server createRfp: only commercial properties require Pro/Portfolio
  assert.match(server, /const isCommercial = property\?\.property_type === "commercial";/);
  assert.match(server, /if \(isCommercial && !isPro && !asOffice\)/);
  // upgrade card for an existing property: cadence comes from the plan
  assert.match(upgrade, /const fee = proUpgradeFee\(cadence\);/);
  assert.doesNotMatch(upgrade, /a month|PRO_UPGRADE_MONTHLY|PRO_UPGRADE_ANNUAL/);
  // add flow: price and labels follow cadence and commercial forces Pro
  assert.match(add, /cadence === "annual" \? "this year" : "per month"/);
  assert.match(add, /effectiveTier: "standard" \| "pro" = isCommercial \? "pro" : tier/);
});
