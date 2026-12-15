import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : [];
  });
}
const files = walk(join(root, "src")).map((p) => ({ p: p.slice(root.length + 1), s: readFileSync(p, "utf8") }));

/** Every <PublicHeader ...>...</PublicHeader> element with children, with its opening tag. */
function headersWithChildren(src) {
  const out = [];
  const re = /<PublicHeader\b([^>]*)>([\s\S]*?)<\/PublicHeader>/g;
  for (const m of src.matchAll(re)) out.push({ attrs: m[1], body: m[2] });
  return out;
}

test("a page that puts its own account chip inside PublicHeader must not use the 'choose' lane", () => {
  const offenders = [];
  for (const { p, s } of files) {
    if (p === "src/components/site-chrome.tsx") continue;
    for (const h of headersWithChildren(s)) {
      const ownChip = /<UserButton\b|<AuthSlot\b/.test(h.body);
      const lane = /\bpath=\{?["'](\w+)["']/.exec(h.attrs)?.[1] ?? (/\bhome=/.test(h.attrs) ? "contractor" : "choose");
      if (ownChip && lane === "choose") offenders.push(p);
    }
  }
  assert.deepEqual(offenders, [], "these render the header's own chip AND their own");
});

test("the token pages (invite, claim, transfer confirm) use the plain header lane", () => {
  for (const f of ["src/routes/invite.$token.tsx", "src/routes/claim.$token.tsx", "src/routes/transfer.confirm.$token.tsx"]) {
    const src = readFileSync(join(root, f), "utf8");
    const bare = src.match(/<PublicHeader compact>/g) ?? [];
    assert.equal(bare.length, 0, f);
    assert.ok(src.includes('<PublicHeader compact path="public">'), f);
  }
});

test("the 'choose' lane skips its own account chip when the page supplies children", () => {
  const sc = readFileSync(join(root, "src/components/site-chrome.tsx"), "utf8");
  const choose = sc.slice(sc.indexOf('lane === "choose"'), sc.indexOf('lane === "homeowner"'));
  assert.ok(choose.includes("{children ? null :"));
});

test("Sign out stays reachable at every width: the button is not hidden on mobile", () => {
  const gates = readFileSync(join(root, "src/lib/auth/gates.tsx"), "utf8");
  const btn = gates.slice(gates.indexOf("{authEnabled && ("), gates.indexOf("</button>"));
  assert.ok(!/hidden|sm:hidden|md:hidden/.test(btn));
});
