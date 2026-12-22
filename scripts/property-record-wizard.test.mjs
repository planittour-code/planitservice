// Property Record setup wizard: pasted-address parser, wizard steps and controls,
// and that the old "Add a property" submission fields and query params survive.
import "./ts-resolve.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { formatParsedAddress, parsePastedAddress } from "../src/lib/housefile/pasted-address.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(join(root, p), "utf8");

test("parses a comma-separated single-line address", () => {
  assert.deepEqual(parsePastedAddress("500 Atlanta Country Club Dr, Marietta, GA 30067"), {
    addressLine: "500 Atlanta Country Club Dr",
    city: "Marietta",
    state: "GA",
    zip: "30067",
  });
});

test("parses an address with no commas", () => {
  assert.deepEqual(parsePastedAddress("129 Powers Ferry Rd Marietta GA 30067"), {
    addressLine: "129 Powers Ferry Rd",
    city: "Marietta",
    state: "GA",
    zip: "30067",
  });
});

test("keeps ZIP+4 and maps full state names to 2-letter codes", () => {
  assert.deepEqual(parsePastedAddress("129 Powers Ferry Rd, Marietta, Georgia 30067-1234"), {
    addressLine: "129 Powers Ferry Rd",
    city: "Marietta",
    state: "GA",
    zip: "30067-1234",
  });
  assert.equal(parsePastedAddress("200 Park Ave, New York, New York 10166").state, "NY");
});

test("handles Google Maps multi-line paste with a country line", () => {
  assert.deepEqual(parsePastedAddress("500 Atlanta Country Club Dr\nMarietta, GA 30067\nUSA"), {
    addressLine: "500 Atlanta Country Club Dr",
    city: "Marietta",
    state: "GA",
    zip: "30067",
  });
});

test("keeps a street directional with the street", () => {
  assert.deepEqual(parsePastedAddress("123 Peachtree St NE Atlanta GA 30303"), {
    addressLine: "123 Peachtree St NE",
    city: "Atlanta",
    state: "GA",
    zip: "30303",
  });
});

test("partial and messy strings never throw and fill what they can", () => {
  assert.deepEqual(parsePastedAddress("Marietta, GA 30067"), {
    addressLine: "",
    city: "Marietta",
    state: "GA",
    zip: "30067",
  });
  assert.deepEqual(parsePastedAddress("1 Main"), {
    addressLine: "1 Main",
    city: "",
    state: "",
    zip: "",
  });
  assert.deepEqual(parsePastedAddress(""), { addressLine: "", city: "", state: "", zip: "" });
  assert.deepEqual(parsePastedAddress(undefined), {
    addressLine: "",
    city: "",
    state: "",
    zip: "",
  });
  assert.deepEqual(parsePastedAddress("  129   Powers Ferry Rd ,,  Marietta , ga   30067 "), {
    addressLine: "129 Powers Ferry Rd",
    city: "Marietta",
    state: "GA",
    zip: "30067",
  });
  assert.equal(
    formatParsedAddress(parsePastedAddress("129 Powers Ferry Rd Marietta GA 30067")),
    "129 Powers Ferry Rd, Marietta, GA 30067",
  );
});

test("shared wizard building blocks exist for Wizard #2", async () => {
  const src = await read("src/components/guided-wizard.tsx");
  for (const name of [
    "WizardProgress",
    "WizardStepCard",
    "HelpMeFillThisIn",
    "SkipForNow",
    "WizardNav",
  ]) {
    assert.match(src, new RegExp(`export function ${name}\\b`), name);
  }
  assert.match(src, /role="progressbar"/);
  assert.match(src, /Help me fill this in/);
  assert.match(src, /Skip for now/);
});

test("Add a property is a 4-step wizard with Skip for now and Help me fill this in on every step", async () => {
  const src = await read("src/routes/home/add.tsx");
  for (const label of ["Property", "Address", "Contact", "Review"]) {
    assert.match(src, new RegExp(`label: "${label}"`));
  }
  assert.match(src, /<WizardProgress steps=\{STEPS\} current=\{step\}/);
  assert.equal((src.match(/<WizardStepCard\b/g) ?? []).length, 4);
  assert.equal((src.match(/<HelpMeFillThisIn>/g) ?? []).length, 4, "helper on every step");
  // Steps 1-3 offer Skip for now through WizardNav's onSkip.
  assert.match(src, /onSkip=\{skipType\}/);
  assert.match(src, /onSkip=\{skipAddress\}/);
  assert.match(src, /onSkip=\{skipContact\}/);
  assert.match(src, /Fill fields from this/);
  assert.match(src, /Use my signed-in account info/);
  assert.match(src, /Go back to add address/);
  assert.match(src, /You can finish skipped details anytime from your Property Record\./);
  assert.match(src, /Create Property Record/);
});

test("wizard keeps ?type=commercial, ?org, ?tier, ?address and the createHomeProperty fields", async () => {
  const src = await read("src/routes/home/add.tsx");
  assert.match(
    src,
    /type: z\.preprocess\(\s*\(v\) => \(v === "commercial" \? "commercial" : undefined\)/,
  );
  assert.match(src, /org: z\.string\(\)\.optional\(\)/);
  assert.match(
    src,
    /useState<PropertyType>\(\s*search\.type === "commercial" \? "commercial" : "residential",?\s*\)/,
  );
  assert.match(src, /useState\(search\.org \?\? ""\)/);
  assert.match(src, /useState<"standard" \| "pro">\(search\.tier \?\? "standard"\)/);
  assert.match(src, /useState\(search\.address \?\? ""\)/);
  const call = src.slice(
    src.indexOf("await createHomeProperty({"),
    src.indexOf("const checkout = await startCheckout"),
  );
  for (const field of [
    "addressLine: address",
    "city,",
    "state,",
    "zip,",
    "cadence,",
    "tier,",
    "useAccountEmail,",
    "email: useAccountEmail ? accountEmail : email",
    "propertyType,",
    'organizationName: propertyType === "commercial" ? organizationName : undefined',
  ]) {
    assert.ok(call.includes(field), `createHomeProperty keeps ${field}`);
  }
  assert.match(src, /cancelPath: "\/home\/add"/);
  assert.match(src, /window\.location\.href = url/);
  assert.match(src, /<Navigate to="\/home" \/>/);
  assert.match(src, /<PropertyTypeToggle/);
  assert.match(src, /<OrganizationNameField/);
  assert.match(src, /<AddressClaimNote claimed=\{claimed\} \/>/);
  assert.match(src, /Use the email I signed up with/);
});

test("skipping step 1 does not undo a Commercial Property sign-up", async () => {
  const src = await read("src/routes/home/add.tsx");
  const skip = src.slice(src.indexOf("function skipType()"), src.indexOf("function skipAddress()"));
  assert.match(skip, /if \(search\.type !== "commercial"\) setPropertyType\("residential"\)/);
});

test("server still accepts the optional contact name the wizard sends", async () => {
  const server = await read("src/lib/housefile/server.ts");
  const fn = server.slice(server.indexOf("export const createHomeProperty"));
  assert.match(fn.slice(0, 1500), /name\?: string;/);
  const add = await read("src/routes/home/add.tsx");
  assert.match(add, /name: contactName\.trim\(\) \|\| undefined/);
});
