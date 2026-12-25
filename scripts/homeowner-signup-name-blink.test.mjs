import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(join(root, p), "utf8");

test("homeowner signup blinks and focuses the Name field when the name is skipped", async () => {
  const src = await read("src/routes/homeowner.tsx");
  const emailCheck = src.indexOf("focusField(\"start-email\")");
  const passwordCheck = src.indexOf("focusField(\"start-password\")");
  const nameCheck = src.indexOf("if (!name.trim())");
  const termsCheck = src.indexOf("home-agree-terms\") as HTMLInputElement");
  assert.ok(emailCheck > 0 && passwordCheck > emailCheck, "email and password checks stay first");
  assert.ok(nameCheck > passwordCheck, "skipped name is checked after email and password");
  assert.ok(termsCheck > nameCheck, "skipped name is checked before the terms box");
  assert.match(src, /if \(!name\.trim\(\)\) \{\s*setError\("Please enter your name\."\);\s*blinkNameField\(\);/);
  assert.match(src, /el\.focus\(\{ preventScroll: true \}\)/);
  assert.match(src, /signup-name-blink/);
  assert.match(src, /name: name\.trim\(\),/);
  assert.doesNotMatch(src, /trimmedEmail\.split\("@"\)\[0\]/);
  // Landing signup stays free of the removed fields.
  assert.doesNotMatch(src, /Keep this file/);
  assert.doesNotMatch(src, /id="start-street"/);

  const css = await read("src/styles.css");
  assert.match(css, /@keyframes signup-name-blink/);
  assert.match(css, /\.signup-name-blink \{\s*animation: signup-name-blink/);
});
