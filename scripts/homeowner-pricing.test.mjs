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

test("Homeowner Standard is $2.99/month or $25/year; Pro and Portfolio are unchanged", () => {
  assert.match(pricing, /export const PROPERTY_MONTHLY = 2\.99;/);
  assert.match(pricing, /export const PROPERTY_ANNUAL = 25;/);
  assert.match(pricing, /export const PRO_MONTHLY = 9\.99;/);
  assert.match(pricing, /export const PRO_ANNUAL = 99;/);
  assert.match(pricing, /export const MANAGE_MONTHLY = 39\.99;/);
});

test("no stale Homeowner Standard price is shown in app copy", () => {
  for (const file of [
    "src/components/proposal-doc.tsx",
    "src/routes/home/index.tsx",
    "src/routes/homeowner.tsx",
    "src/lib/seo.ts",
    "public/llms.txt",
    "public/llms-full.txt",
  ]) {
    assert.doesNotMatch(read(file), /7\.99|79\.99/, file);
  }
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
  assert.doesNotMatch(stripeServer, /STRIPE_PRICE_STANDARD_(MONTHLY|ANNUAL)/);
});

test("retired $7.99 / $79.99 price ids stay recognised; plan detection is by metadata.kind", () => {
  assert.match(stripeServer, /LEGACY_HOMEOWNER_STANDARD_PRICE_IDS/);
  assert.match(stripeServer, /price_1U84eaA3tQnfBXBTvY1wUgHn/);
  assert.match(stripeServer, /price_1U84fYA3tQnfBXBTe0TgpXgd/);
  assert.match(webhook, /kind === "standard_monthly" \|\| kind === "standard_annual"/);
  assert.match(webhook, /const cadence = kind\.endsWith\("_annual"\)/);
});
