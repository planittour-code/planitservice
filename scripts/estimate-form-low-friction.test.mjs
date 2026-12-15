import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await import("./ts-resolve.mjs");
const ac = await import(join(root, "src/lib/housefile/address-claim.ts"));
const form = await import(join(root, "src/lib/housefile/estimate-form.ts"));
const quote = await import(join(root, "src/lib/housefile/quote.ts"));
const { streetsMatch, claimedAddressMatch, resolveAddressMatch, planProjectLead, parseStreet } = ac;

const same = (a, b) => assert.equal(streetsMatch(a, b), true, `${a} == ${b}`);
const diff = (a, b) => assert.equal(streetsMatch(a, b), false, `${a} != ${b}`);

test("the concrete case: no directional matches the stored one with SE", () => {
  assert.equal(
    claimedAddressMatch(
      { address_line: "127 Powers Ferry Road", zip: "30067" },
      { address_line: "127 Powers Ferry Road SE", zip: "30067" },
    ),
    true,
  );
});

test("directionals in every spelling, as prefix or suffix", () => {
  same("127 Powers Ferry Rd SE", "127 Powers Ferry Road Southeast");
  same("127 Powers Ferry Rd S.E.", "127 powers ferry road se");
  same("127 Powers Ferry Rd S E", "127 Powers Ferry Rd SE");
  same("127 SE Powers Ferry Rd", "127 Powers Ferry Rd SE");
  same("500 N Main St", "500 North Main Street");
  same("500 Main St N.", "500 North Main Street");
  same("9 NE Cherokee Dr", "9 Cherokee Drive Northeast");
  same("900 W Peachtree St NW", "900 West Peachtree Street NW");
});

test("street types, case, punctuation and whitespace", () => {
  same("12 Oak Ave", "12  OAK   avenue");
  same("12 Oak Blvd.", "12 oak boulevard");
  same("1 Pine Ln", "1 Pine Lane");
  same("1 Pine Ct", "1 Pine Court");
  same("1 Lake Pkwy", "1 Lake Parkway");
  same("77 State Hwy", "77 State Highway");
  same("5 Bay Cir", "5 Bay Circle");
  same("5 Bay Pl", "5 Bay Place");
  same("5 Bay Ter", "5 Bay Terrace");
  same("3 Elm Way", "3 elm way");
  same("14 Mill Rd, ", "14 Mill Road");
});

test("a side with no street type or no directional is not penalized", () => {
  same("127 Powers Ferry", "127 Powers Ferry Road SE");
  same("127 Powers Ferry Rd", "127 Powers Ferry Road SE");
});

test("unit formats collapse", () => {
  same("40 Elm St Apt 4", "40 Elm Street #4");
  same("40 Elm St Unit 4", "40 Elm St, Apt. 4");
  same("40 Elm St #4B", "40 elm street unit 4b");
  same("40 Elm St", "40 Elm St Apt 4");
});

test("safety: different directionals are different houses", () => {
  diff("127 Powers Ferry Rd NE", "127 Powers Ferry Rd SE");
  diff("127 N Powers Ferry Rd", "127 S Powers Ferry Rd");
  diff("127 Powers Ferry Rd NW", "127 Powers Ferry Rd SW");
});

test("safety: house number, street name, type and unit must match", () => {
  diff("127 Powers Ferry Rd", "129 Powers Ferry Rd");
  diff("127 Powers Ferry Rd", "1270 Powers Ferry Rd");
  diff("127 Powers Ferry Rd", "127 Powers Mill Rd");
  diff("10 Oak St", "10 Oak Ct");
  diff("40 Elm St Apt 4", "40 Elm St Apt 5");
  diff("40 Elm St #4", "40 Elm St Unit 4B");
});

test("ZIP: 5 digits must agree when both are present; ZIP+4 and missing are fine", () => {
  const row = { address_line: "127 Powers Ferry Rd SE", zip: "30067" };
  assert.equal(claimedAddressMatch(row, { address_line: "127 Powers Ferry Road", zip: "30067-1234" }), true);
  assert.equal(claimedAddressMatch(row, { address_line: "127 Powers Ferry Road", zip: "—" }), true);
  assert.equal(claimedAddressMatch(row, { address_line: "127 Powers Ferry Road", zip: "" }), true);
  assert.equal(claimedAddressMatch(row, { address_line: "127 Powers Ferry Road", zip: "30068" }), false);
});

test("missing ZIP: exactly one fit matches, more than one is ambiguous", () => {
  const rows = [
    { id: "a", address_line: "127 Powers Ferry Road SE", city: "Marietta", zip: "30067" },
    { id: "b", address_line: "127 Powers Ferry Rd", city: "Atlanta", zip: "30339" },
    { id: "c", address_line: "9 Other St", city: "Marietta", zip: "30067" },
  ];
  const noZip = { address_line: "127 Powers Ferry Road", zip: "—" };
  assert.equal(resolveAddressMatch(rows, noZip).kind, "ambiguous");
  const one = resolveAddressMatch(rows, { ...noZip, city: "Marietta" });
  assert.equal(one.kind, "match");
  assert.equal(one.row.id, "a");
  assert.equal(resolveAddressMatch(rows, { ...noZip, city: "Smyrna" }).kind, "none");
  assert.equal(resolveAddressMatch(rows, { address_line: "127 Powers Ferry Road", zip: "30339" }).row.id, "b");
  assert.equal(resolveAddressMatch(rows, { address_line: "500 Nowhere Rd", zip: "" }).kind, "none");
});

test("duplicate records of one house count as one property when the ZIP is missing", () => {
  const rows = [
    { id: "a", address_line: "127 Powers Ferry Road SE", zip: "30067" },
    { id: "b", address_line: "127 Powers Ferry Rd SE", zip: "30067" },
  ];
  assert.equal(resolveAddressMatch(rows, { address_line: "127 Powers Ferry Road", zip: "" }).kind, "match");
});

test("plan: a match attaches to the existing record and never opens a second one", () => {
  const files = [
    { id: "f1", invite_token: "t", address_line: "127 Powers Ferry Road SE", zip: "30067", homeowner_user_id: "u1" },
  ];
  const plan = planProjectLead({
    files,
    address: { address_line: "127 powers ferry rd", zip: "30067" },
    userId: "u1",
    claimedByOther: false,
  });
  assert.equal(plan.kind, "attach");
  assert.equal(plan.file.id, "f1");
  assert.equal(plan.verifiedOwner, true);
});

test("plan: ambiguous without a ZIP is a shop lead only, not an attach and not a new record", () => {
  const files = [
    { id: "f1", invite_token: "t", address_line: "127 Powers Ferry Rd", zip: "30067", homeowner_user_id: null },
    { id: "f2", invite_token: "t2", address_line: "127 Powers Ferry Rd", zip: "30339", homeowner_user_id: null },
  ];
  const plan = planProjectLead({
    files,
    address: { address_line: "127 Powers Ferry Road", zip: "—" },
    claimedByOther: false,
  });
  assert.deepEqual(plan, { kind: "lead-only", reason: "ambiguous" });
});

test("plan: #15 rule holds, someone else's claimed address is a lead only", () => {
  const plan = planProjectLead({
    files: [],
    address: { address_line: "127 Powers Ferry Road", zip: "30067" },
    userId: "u9",
    claimedByOther: true,
  });
  assert.deepEqual(plan, { kind: "lead-only", reason: "claimed" });
});

test("parseStreet needs a house number", () => {
  assert.equal(parseStreet("Powers Ferry Road"), null);
  assert.deepEqual(parseStreet("127 Powers Ferry Road SE"), {
    number: "127",
    name: "powers ferry",
    type: "rd",
    dir: "se",
    unit: "",
  });
});

test("form: only name, a callback (phone OR email) and the street are required", () => {
  const ok = form.validateLeadContact({ name: "Pat Lee", phone: "(678) 555-0100", addressLine: "127 Powers Ferry Rd" });
  assert.equal(ok.ok, true);
  assert.equal(ok.contact.email, "");
  const emailOnly = form.validateLeadContact({ name: "Pat Lee", email: "Pat@Example.com", addressLine: "127 Powers Ferry Rd" });
  assert.equal(emailOnly.ok, true);
  assert.equal(emailOnly.contact.email, "pat@example.com");
  assert.equal(form.validateLeadContact({ name: "Pat Lee", addressLine: "127 Powers Ferry Rd" }).ok, false);
  assert.equal(form.validateLeadContact({ name: "", phone: "6785550100", addressLine: "127 Powers Ferry Rd" }).ok, false);
  assert.equal(form.validateLeadContact({ name: "Pat", phone: "6785550100", addressLine: "12" }).ok, false);
  assert.equal(form.validateLeadContact({ name: "Pat", phone: "555", addressLine: "127 Powers Ferry Rd" }).ok, false);
  const badEmailGoodPhone = form.validateLeadContact({ name: "Pat", email: "nope", phone: "6785550100", addressLine: "127 Powers Ferry Rd" });
  assert.equal(badEmailGoodPhone.ok, true);
  assert.equal(badEmailGoodPhone.contact.email, "");
});

test("form: default category follows the shop's trade, else the first one", () => {
  const offered = ["gutters", "windows", "roof", "paint"].map((id) => ({ id }));
  assert.equal(form.defaultWorkId({ name: "Painting Plus", slug: "painting-plus" }, offered), "paint");
  assert.equal(form.defaultWorkId({ name: "Gutters Plus", slug: "gutters-plus" }, offered), "gutters");
  assert.equal(form.defaultWorkId({ name: "Acme Home", slug: "acme" }, offered), "gutters");
  assert.equal(form.defaultWorkId({ name: "Acme" }, []), "");
});

test("form: shop phone becomes a tel: link, and hides when missing", () => {
  assert.equal(form.telHref("6786980393"), "tel:6786980393");
  assert.equal(form.telHref("(678) 698-0393"), "tel:6786980393");
  assert.equal(form.telHref("+1 678 698 0393"), "tel:+16786980393");
  assert.equal(form.telHref(null), null);
  assert.equal(form.telHref(""), null);
  assert.equal(form.displayPhone("6786980393"), "678-698-0393");
});

test("no overwrite: blank and 'not sure' answers write no facts", () => {
  const work = quote.workFromId("roof");
  const factField = work.fields.find((f) => f.fieldKey && f.kind !== "toggle" && !f.when);
  assert.ok(factField, "a roof field that maps to a property fact");
  const none = quote.factsFromTakeoff(work, { [factField.key]: "" });
  assert.deepEqual(none, []);
  for (const sure of ["I'm not sure", "not sure", "Unsure", "I don't know", "idk", "unknown"]) {
    assert.deepEqual(quote.factsFromTakeoff(work, { [factField.key]: sure }), [], sure);
    const clean = quote.sanitizeLeadTakeoff(work, { [factField.key]: sure });
    assert.equal(clean[factField.key], undefined, sure);
  }
  const given = quote.factsFromTakeoff(work, { [factField.key]: "30" });
  assert.deepEqual(given, [{ fieldKey: factField.fieldKey, value: "30" }]);
});

test("no required measurements remain on the public path", () => {
  const booking = readFileSync(join(root, "src/lib/housefile/booking.ts"), "utf8");
  const lead = booking.slice(booking.indexOf("export async function openProjectLead"), booking.indexOf("export async function stampComplimentaryWindow"));
  assert.ok(!lead.includes("takeoffReady"));
  assert.ok(lead.includes("validateLeadContact"));
  // blank email: no homeowner email and no email-based household lookup
  assert.ok(lead.includes("if (email) {"));
  assert.ok(lead.includes('${email} <> ${""}'));
  const page = readFileSync(join(root, "src/routes/s.$slug.project.tsx"), "utf8");
  assert.ok(!page.includes("takeoffReady"));
  assert.ok(!page.includes('paint_scope: "interior"'), "no pre-filled answers that would be sent as facts");
  assert.ok(page.includes("I'm not sure, continue"));
  assert.ok(page.includes("<ShopCallLink"));
});

test("both forms and the success screens show the shop phone", () => {
  for (const file of ["src/routes/s.$slug.project.tsx", "src/routes/s.$slug.book.tsx"]) {
    const src = readFileSync(join(root, file), "utf8");
    assert.ok((src.match(/<ShopCallLink/g) ?? []).length >= 2, file);
  }
});

test("emails say 'Not provided' and lead with the callback phone", () => {
  const mail = readFileSync(join(root, "src/lib/auth/mail.server.ts"), "utf8");
  const fn = mail.slice(mail.indexOf("export async function sendEstimateRequestTeamEmail"), mail.indexOf("export async function sendTransferConfirmEmail"));
  assert.ok(fn.includes("Not provided"));
  assert.ok(fn.includes("Callback phone"));
  assert.ok(fn.indexOf("const lead") < fn.indexOf("const text"));
});
