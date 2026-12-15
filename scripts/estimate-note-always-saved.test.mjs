import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await import("./ts-resolve.mjs");
const form = await import(join(root, "src/lib/housefile/estimate-form.ts"));
const quote = await import(join(root, "src/lib/housefile/quote.ts"));
const read = (p) => readFileSync(join(root, p), "utf8");

test("cleanNote: trims, keeps line breaks, strips control characters, caps the length", () => {
  assert.equal(form.cleanNote("  hello  "), "hello");
  assert.equal(form.cleanNote("a\r\nb"), "a\nb");
  assert.equal(form.cleanNote("a\n\n\n\n\nb"), "a\n\nb");
  assert.equal(form.cleanNote("a\u0000b\u0007c"), "abc");
  assert.equal(form.cleanNote(null), "");
  assert.equal(form.cleanNote("x".repeat(5000)).length, form.MAX_NOTE);
  assert.equal(form.cleanNote("<b>hi</b>"), "<b>hi</b>", "plain text stays as typed; it is escaped where it is shown");
});

test("a note with no measurements still produces the details text on every path", () => {
  const work = quote.workFromId("paint");
  const note = form.cleanNote("Gate code 4412. Please call after 5.");
  const takeoff = quote.sanitizeLeadTakeoff(work, { lead_notes: note });
  assert.equal(takeoff.lead_notes, note);
  assert.equal(quote.takeoffAnswerText(work, takeoff), `Notes: ${note}`);
});

test("the note survives when the customer skipped the measurements", () => {
  const work = quote.workFromId("paint");
  // The page sends takeoff {} when "I'm not sure, continue" was used, and the note beside it.
  const merged = { ...{}, lead_notes: form.cleanNote("Back door only") };
  const takeoff = quote.sanitizeLeadTakeoff(work, merged);
  assert.match(quote.takeoffAnswerText(work, takeoff), /Back door only/);
});

test("a note never becomes a property fact", () => {
  const work = quote.workFromId("paint");
  const takeoff = quote.sanitizeLeadTakeoff(work, { lead_notes: "Back door only" });
  assert.ok(!quote.factsFromTakeoff(work, takeoff).some((f) => f.value === "Back door only"));
});

test("server: the note is merged into the takeoff and written on every path", () => {
  const booking = read("src/lib/housefile/booking.ts");
  const lead = booking.slice(booking.indexOf("export async function openProjectLead"), booking.indexOf("export async function stampComplimentaryWindow"));
  assert.ok(lead.includes("cleanNote(input.note || input.takeoff?.lead_notes)"));
  assert.ok(lead.includes("lead_notes: note"));
  const shopNote = lead.indexOf("set notes = trim(both from coalesce(notes, '')");
  const leadOnly = lead.indexOf('if (plan.kind === "lead-only")');
  assert.ok(shopNote > 0 && shopNote < leadOnly, "shop row note is written before the paths split");
  assert.equal((lead.match(/set notes = trim/g) ?? []).length, 1, "one shop-note write, shared by every path");
  assert.ok(lead.includes("const body = ["), "request body");
  assert.ok(/const body = \[[\s\S]*?answers,/.test(lead), "invite body carries the details and note");
  assert.equal((lead.match(/await notifyShopTeam\(/g) ?? []).length, 2);
  assert.ok(lead.includes("note,\n        from: shop.from"), "homeowner email gets the note");
});

test("emails: the note is escaped in HTML and shown as plain text", () => {
  const mail = read("src/lib/auth/mail.server.ts");
  const fn = mail.slice(mail.indexOf("export async function sendProjectOpenedEmail"), mail.indexOf("export async function sendEstimateRequestTeamEmail"));
  assert.ok(fn.includes("Your note to the shop:"));
  assert.ok(fn.includes("escapeHtml(note)"));
  const team = mail.slice(mail.indexOf("export async function sendEstimateRequestTeamEmail"), mail.indexOf("export async function sendTransferConfirmEmail"));
  assert.ok(team.includes("escapeHtml(details)"), "team email escapes the details and note");
});

test("client: /project keeps the note outside section 2 and always sends it", () => {
  const page = read("src/routes/s.$slug.project.tsx");
  assert.ok(page.includes("takeoff: skippedDetails ? {} : takeoff, note"));
  const section2Start = page.indexOf("2. About the job");
  const section2End = page.indexOf("</fieldset>", section2Start);
  const noteAt = page.indexOf('id="lead-note"');
  assert.ok(noteAt > section2End, "textarea is not inside the collapsible section");
  assert.ok(section2Start > 0 && !page.slice(section2Start, section2End).includes("lead_notes"));
});

test("client: /book sign-up has the note field and sends it", () => {
  const page = read("src/routes/s.$slug.book.tsx");
  assert.ok(page.includes('workId: "gutters", note'));
  assert.ok(page.includes('id="lead-note"'));
});

test("the startPublicProject validator accepts the note", () => {
  const server = read("src/lib/housefile/server.ts");
  const at = server.indexOf("export const startPublicProject");
  assert.ok(server.slice(at, at + 1200).includes("note?: string"));
});
