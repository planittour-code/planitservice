// Wizard #2: Quote / Contract acceptance guide on the customer's shared quote
// (/p/$token), and its side-by-side consistency with Wizard #1 (/home/add).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(join(root, p), "utf8");

const W2 = "src/components/quote-acceptance-wizard.tsx";
const W1 = "src/routes/home/add.tsx";
const SHARED = "src/components/guided-wizard.tsx";
const DOC = "src/components/proposal-doc.tsx";

test("Wizard #2 reuses the shared Wizard #1 building blocks", async () => {
  const w2 = await read(W2);
  for (const name of ["HelpMeFillThisIn", "WizardNav", "WizardProgress", "WizardStepCard"]) {
    assert.match(w2, new RegExp(`\\b${name}\\b`), name);
  }
  assert.match(w2, /from "@\/components\/guided-wizard"/);
  const w1 = await read(W1);
  assert.match(w1, /from "@\/components\/guided-wizard"/);
});

test("Wizard #2 has three steps: Review quote, Your details, Agree & sign", async () => {
  const w2 = await read(W2);
  for (const label of ["Review quote", "Your details", "Agree & sign"]) {
    assert.match(w2, new RegExp(`label: "${label}"`));
  }
  assert.match(
    w2,
    /<WizardProgress steps=\{QUOTE_WIZARD_STEPS\} current=\{step\} onJump=\{goTo\} \/>/,
  );
  assert.equal((w2.match(/<WizardStepCard\b/g) ?? []).length, 3);
});

test("Help me fill this in is on every Wizard #2 step, and Skip for now on every step", async () => {
  const w2 = await read(W2);
  assert.equal((w2.match(/<HelpMeFillThisIn>/g) ?? []).length, 3, "helper on every step");
  assert.match(w2, /onSkip=\{skipReview\}/);
  assert.match(w2, /onSkip=\{skipDetails\}/);
  assert.match(w2, /onSkip=\{showFullQuote\}/);
  // Explains what agreeing means.
  assert.match(w2, /Agree &amp; Sign Contract<\/span> means you accept this/);
  // One-click autofill of the details on the quote.
  assert.match(w2, /Use the details on this \{docWord\}/);
});

test("customer is greeted by first name, same style as Wizard #1", async () => {
  const w2 = await read(W2);
  const w1 = await read(W1);
  assert.match(w1, /`Hello \$\{firstName\}, let's set up your Property Record`/);
  assert.match(w2, /`Hello \$\{firstName\}, here's how to agree to your contract`/);
  assert.match(w2, /firstNameOf\(recordName\) \|\| firstNameOf\(accountName\)/);
  assert.match(w2, /property\.homeowner_name/);
  assert.match(w2, /isDevFallback/);
  for (const src of [w1, w2]) {
    assert.match(src, /Skip anything you're not sure about, or tap/);
    assert.match(src, /font-display text-3xl font-medium tracking-tight/);
  }
});

test("full quote toggle lets power users leave and return to the guide", async () => {
  const w2 = await read(W2);
  assert.match(w2, /View full \{docWord\}/);
  assert.match(w2, /Back to step-by-step guide/);
  assert.match(w2, /data-quote-wizard="full"/);
  assert.match(w2, /data-quote-wizard="guide"/);
});

test("Agree & Sign uses the existing public accept flow and lands on the accepted page", async () => {
  const w2 = await read(W2);
  assert.match(w2, /await acceptProposalPublic\(\{ data: \{ token: proposal\.share_token \} \}\)/);
  assert.match(w2, /if \(proposal\.status !== "accepted" && proposal\.status !== "completed"\)/);
  assert.match(w2, /to: "\/p\/\$token\/accepted"/);
  assert.match(w2, /Agree & Sign Contract/);
  assert.match(w2, /data-quote-wizard-agree/);
  // Open change notes still block acceptance, as on the existing button.
  assert.match(w2, /review_status === "change_review"/);
  assert.match(w2, /disabled=\{busy \|\| notesOpen\}|nextDisabled=\{busy \|\| notesOpen\}/);
});

test("guide shows only on the customer view while awaiting acceptance; existing quote stays intact", async () => {
  const doc = await read(DOC);
  assert.match(
    doc,
    /mode === "homeowner" && proposal\.status !== "accepted" && proposal\.status !== "completed"/,
  );
  assert.equal((doc.match(/\{guide\}/g) ?? []).length, 2, "estimate and invoice layouts");
  assert.equal((doc.match(/id="quote-scope"/g) ?? []).length, 2);
  assert.equal((doc.match(/id="quote-agreement"/g) ?? []).length, 2);
  // Existing customer actions are preserved.
  assert.equal(
    (doc.match(/acceptProposalPublic\(\{ data: \{ token: proposal\.share_token \} \}\)/g) ?? [])
      .length,
    2,
  );
  assert.equal((doc.match(/"Accept proposal"/g) ?? []).length >= 2, true);
  assert.match(doc, /<LiveMapGallery/);
  assert.match(doc, /estimateBrandLogo/);
  assert.match(doc, /<NoteThread/);
  assert.match(doc, /Include this line/);
  assert.match(doc, /Pay \{company\.name\}/);
  assert.match(doc, /mode === "accepted"/);
  const pub = await read("src/routes/p.$token.tsx");
  assert.match(pub, /<ProposalDoc bundle=\{bundle\} mode="homeowner"/);
});

test("guide is hidden when printing", async () => {
  const w2 = await read(W2);
  assert.equal((w2.match(/print:hidden/g) ?? []).length, 2);
});

test("side-by-side: both wizards share progress, nav, skip, help, and review summary styling", async () => {
  const [w1, w2, shared] = await Promise.all([read(W1), read(W2), read(SHARED)]);
  // Shared controls own the button styling, so both wizards match by construction.
  assert.match(shared, /bg-primary px-4 text-sm font-medium text-primary-foreground/);
  assert.match(shared, /data-wizard-skip/);
  assert.match(shared, /rounded-xl bg-card p-4 shadow-\[var\(--shadow-border\)\] sm:p-5/);
  assert.match(shared, /aria-label="Wizard progress"/);
  for (const src of [w1, w2]) {
    assert.match(src, /<WizardNav\b/);
    assert.match(src, /window\.scrollTo\(\{ top: 0, behavior: "smooth" \}\)/);
    assert.match(src, /function SkippedTag\(\)/);
    assert.match(src, /rounded-full bg-muted px-2 py-0\.5 text-xs text-muted-foreground/);
    assert.match(
      src,
      /divide-y divide-border rounded-lg bg-background shadow-\[var\(--shadow-border\)\]/,
    );
    assert.match(src, /aria-label=\{`Edit \$\{label\}`\}/);
    assert.match(src, /min-h-9 rounded-md bg-card px-3 text-sm shadow-\[var\(--shadow-border\)\]/);
    // Neither wizard hand-rolls its own primary Next button.
    assert.doesNotMatch(src, /bg-primary px-4 text-sm font-medium/);
  }
  // Back appears from step 2 onward in both.
  assert.match(w1, /onBack=\{\(\) => goTo\(0\)\}/);
  assert.match(w2, /onBack=\{\(\) => goTo\(0\)\}/);
  assert.match(w2, /onBack=\{\(\) => goTo\(1\)\}/);
});
