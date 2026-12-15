import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await import("./ts-resolve.mjs");
const { resolveTeamRecipients, sendToTeam } = await import(join(root, "src/lib/housefile/team-notify.ts"));

test("owner and every seat are recipients, owner first", () => {
  const out = resolveTeamRecipients({
    companyEmail: "shop@example.com",
    ownerUserEmail: "owner@example.com",
    members: [
      { email: "rep1@example.com", role: "sales" },
      { email: "owner@example.com", role: "owner" },
      { email: "rep2@example.com", role: "sales" },
    ],
  });
  assert.deepEqual(out, ["shop@example.com", "owner@example.com", "rep1@example.com", "rep2@example.com"]);
});

test("addresses are deduped case-insensitively and trimmed", () => {
  const out = resolveTeamRecipients({
    companyEmail: " Shop@Example.com ",
    ownerUserEmail: "shop@example.com",
    members: [
      { email: "SHOP@example.com", role: "owner" },
      { email: "rep@example.com ", role: "sales" },
      { email: "Rep@Example.com", role: "sales" },
    ],
  });
  assert.deepEqual(out, ["shop@example.com", "rep@example.com"]);
});

test("members with no usable email are skipped", () => {
  const out = resolveTeamRecipients({
    companyEmail: null,
    ownerUserEmail: undefined,
    members: [
      { email: "", role: "sales" },
      { email: null, role: "sales" },
      { email: "not-an-email", role: "sales" },
      { email: "ok@example.com", role: "sales" },
    ],
  });
  assert.deepEqual(out, ["ok@example.com"]);
});

test("an empty team yields no recipients and no crash", () => {
  assert.deepEqual(resolveTeamRecipients({}), []);
});

test("one failed send does not stop the others and never throws", async () => {
  const sent = [];
  const logs = [];
  const result = await sendToTeam(
    ["a@example.com", "bad@example.com", "c@example.com"],
    async (to) => {
      if (to === "bad@example.com") throw new Error("resend 400");
      sent.push(to);
    },
    (message, err) => logs.push([message, String(err)]),
  );
  assert.deepEqual(sent, ["a@example.com", "c@example.com"]);
  assert.deepEqual(result, { sent: 2, failed: 1 });
  assert.equal(logs.length, 1);
});

test("each member gets their own message: one recipient per send, no shared To/CC", async () => {
  const calls = [];
  await sendToTeam(["a@example.com", "b@example.com"], async (to) => calls.push(to));
  assert.deepEqual(calls, ["a@example.com", "b@example.com"]);
});

test("both estimate paths notify the team and a failure there cannot break the submit", () => {
  const booking = readFileSync(join(root, "src/lib/housefile/booking.ts"), "utf8");
  const lead = booking.slice(
    booking.indexOf("export async function openProjectLead"),
    booking.indexOf("export async function stampComplimentaryWindow"),
  );
  assert.equal((lead.match(/await notifyShopTeam\(/g) ?? []).length, 2, "attach/new-file path and lead-only path");
  const helper = booking.slice(booking.indexOf("async function notifyShopTeam"), booking.indexOf("export async function openProjectLead"));
  assert.ok(helper.includes("try {") && helper.includes("catch (err)"));
  const mail = readFileSync(join(root, "src/lib/auth/mail.server.ts"), "utf8");
  const fn = mail.slice(mail.indexOf("export async function sendEstimateRequestTeamEmail"));
  assert.ok(fn.slice(0, 1800).includes("to: data.to,"));
  assert.ok(!/\bcc\b|\bbcc\b/i.test(fn.slice(0, 1800)));
});
