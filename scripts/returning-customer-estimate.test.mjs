import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await import("./ts-resolve.mjs");
const { planProjectLead } = await import(join(root, "src/lib/housefile/address-claim.ts"));

const addr = { address_line: "4016 Almond Court", zip: "30067" };
const mine = (over = {}) => ({
  id: "file-1",
  invite_token: "tok-1",
  address_line: "4016 Almond Ct",
  zip: "30067",
  homeowner_user_id: "user-1",
  ...over,
});

test("signed-in owner of a claimed record: request attaches and the owner may see it", () => {
  const plan = planProjectLead({ files: [mine()], address: addr, userId: "user-1", claimedByOther: false });
  assert.equal(plan.kind, "attach");
  assert.equal(plan.file.id, "file-1");
  assert.equal(plan.verifiedOwner, true);
});

test("signed-out returning customer with a claimed record: attaches, but no private link or fact writes", () => {
  const plan = planProjectLead({ files: [mine()], address: addr, userId: null, claimedByOther: false });
  assert.equal(plan.kind, "attach");
  assert.equal(plan.verifiedOwner, false);
});

test("a different signed-in user does not count as the owner", () => {
  const plan = planProjectLead({ files: [mine()], address: addr, userId: "user-2", claimedByOther: false });
  assert.equal(plan.kind, "attach");
  assert.equal(plan.verifiedOwner, false);
});

test("unclaimed record that matches by email keeps the old behavior", () => {
  const plan = planProjectLead({
    files: [mine({ homeowner_user_id: null })],
    address: addr,
    userId: null,
    claimedByOther: false,
  });
  assert.equal(plan.kind, "attach");
  assert.equal(plan.verifiedOwner, true);
});

test("claimed address, nothing of the submitter's there: lead only, never an error or a second record", () => {
  const plan = planProjectLead({ files: [], address: addr, userId: "user-9", claimedByOther: true });
  assert.deepEqual(plan, { kind: "lead-only", reason: "claimed" });
});

test("a record at a different address does not attach", () => {
  const plan = planProjectLead({
    files: [mine({ address_line: "4018 Almond Court" })],
    address: addr,
    userId: "user-1",
    claimedByOther: false,
  });
  assert.equal(plan.kind, "new-file");
});

test("fresh address opens a new record", () => {
  assert.deepEqual(
    planProjectLead({ files: [], address: addr, userId: null, claimedByOther: false }),
    { kind: "new-file" },
  );
});

test("the public estimate path no longer throws the claimed-address error", () => {
  const booking = readFileSync(join(root, "src/lib/housefile/booking.ts"), "utf8");
  const lead = booking.slice(booking.indexOf("export async function openProjectLead"), booking.indexOf("export async function stampComplimentaryWindow"));
  assert.ok(!lead.includes("CLAIMED_ADDRESS_MESSAGE"));
  assert.ok(lead.includes("planProjectLead"));
});

test("estimate and repeat-service forms do not disable Send on a claimed address", () => {
  for (const file of ["src/routes/s.$slug.project.tsx", "src/routes/s.$slug.book.tsx"]) {
    const src = readFileSync(join(root, file), "utf8");
    assert.ok(!/disabled=\{[^}]*\bclaimed\b/.test(src), file);
    assert.ok(src.includes("<AddressClaimNote claimed={claimed} returning />"), file);
  }
});

test("startPublicProject reads the session so a returning owner reaches their own record", () => {
  const server = readFileSync(join(root, "src/lib/housefile/server.ts"), "utf8");
  const at = server.indexOf("export const startPublicProject");
  const block = server.slice(at, at + 900);
  assert.ok(block.includes("optionalAuthMiddleware"));
  assert.ok(block.includes("userId: context.userId"));
});
