import { useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  HelpMeFillThisIn,
  WizardNav,
  WizardProgress,
  WizardStepCard,
  type WizardStep,
} from "@/components/guided-wizard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { money } from "@/lib/housefile/format";
import { isDrainageInvoice } from "@/lib/housefile/invoice";
import { acceptProposalPublic } from "@/lib/housefile/server";
import type { ProposalBundle } from "@/lib/housefile/types";

/**
 * Wizard #2: Quote / Contract acceptance guide on the customer's shared quote
 * (/p/$token). Same building blocks and interaction model as Wizard #1
 * (Property Record setup, /home/add): a greeting, one clear step at a time, a
 * progress bar, Back / Next, "Skip for now", and "Help me fill this in" on
 * every step. Customers told us they were "Unsure how to agree to contract"
 * and "I dont understand how to use it"; this walks them from reviewing the
 * quote to tapping Agree & Sign Contract, which calls the same
 * acceptProposalPublic as the existing "Accept proposal" button.
 */

const QUOTE_WIZARD_STEPS: WizardStep[] = [
  { id: "review", label: "Review quote" },
  { id: "details", label: "Your details" },
  { id: "agree", label: "Agree & sign" },
];

type Skipped = { review: boolean; details: boolean };

function firstNameOf(name: string | null | undefined) {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  // Skip placeholders and emails so we never greet "Hello customer,".
  if (!first || first.includes("@") || /^(customer|homeowner|client|unknown|n\/a)$/i.test(first)) {
    return "";
  }
  return first;
}

function scrollToId(id: string) {
  if (typeof document === "undefined") return;
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function QuoteAcceptanceWizard({
  bundle,
  onChanged,
}: {
  bundle: ProposalBundle;
  onChanged: () => void;
}) {
  const navigate = useNavigate();
  const { user } = useCurrentUserState();
  const { proposal, items, property, company } = bundle;
  const invoice = isDrainageInvoice(proposal.title);
  const docWord = invoice ? "invoice" : "quote";

  const recordName = property.homeowner_name?.trim() ?? "";
  const recordEmail = property.homeowner_email?.trim() ?? "";
  const recordPhone = property.homeowner_phone?.trim() ?? "";
  const accountName = user && !user.isDevFallback ? (user.displayName?.trim() ?? "") : "";
  const accountEmail = user && !user.isDevFallback ? (user.primaryEmail?.trim() ?? "") : "";
  const firstName = firstNameOf(recordName) || firstNameOf(accountName);

  const included = items.filter((i) => i.included);
  const includedTotal = included.reduce((sum, i) => sum + i.qty * i.unit_price, 0);
  const notesOpen = items.some((item) => item.review_status === "change_review");
  const fullAddress = [
    property.address_line,
    [property.city, [property.state, property.zip].filter(Boolean).join(" ")]
      .filter(Boolean)
      .join(", "),
  ]
    .filter(Boolean)
    .join(", ");

  const [guideOpen, setGuideOpen] = useState(true);
  const [step, setStep] = useState(0);
  const [skipped, setSkipped] = useState<Skipped>({ review: false, details: false });
  const [reviewed, setReviewed] = useState(false);
  const [name, setName] = useState(recordName);
  const [email, setEmail] = useState(recordEmail);
  const [phone, setPhone] = useState(recordPhone);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);

  function goTo(next: number) {
    setStep(Math.min(Math.max(next, 0), QUOTE_WIZARD_STEPS.length - 1));
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function markSkipped(key: keyof Skipped, value: boolean) {
    setSkipped((s) => ({ ...s, [key]: value }));
  }

  function showFullQuote() {
    setGuideOpen(false);
    scrollToId("quote-scope");
  }

  function resumeGuide() {
    setGuideOpen(true);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function skipReview() {
    markSkipped("review", !reviewed);
    goTo(1);
  }

  function skipDetails() {
    markSkipped("details", true);
    goTo(2);
  }

  function useRecordDetails() {
    if (recordName) setName(recordName);
    else if (accountName) setName(accountName);
    if (recordEmail) setEmail(recordEmail);
    else if (accountEmail) setEmail(accountEmail);
    if (recordPhone) setPhone(recordPhone);
    markSkipped("details", false);
  }

  async function accept() {
    if (notesOpen) {
      toast.error("Resolve the open notes before this estimate can be accepted.");
      return;
    }
    if (!agree) {
      toast.error("Check the box to agree to this contract, then tap Agree & Sign Contract.");
      return;
    }
    setBusy(true);
    try {
      if (proposal.status !== "accepted" && proposal.status !== "completed") {
        await acceptProposalPublic({ data: { token: proposal.share_token } });
      }
      void navigate({ to: "/p/$token/accepted", params: { token: proposal.share_token } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Resolve the open notes first");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  const anySkipped = skipped.review || skipped.details;

  if (!guideOpen) {
    return (
      <section
        className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card px-4 py-3 shadow-[var(--shadow-border)] print:hidden"
        data-quote-wizard="full"
      >
        <p className="text-sm text-muted-foreground">
          You're viewing the full {docWord}. To agree, tap{" "}
          <span className="font-medium text-foreground">Accept proposal</span> in the Agreement box
          near the bottom, or reopen the guide.
        </p>
        <button
          type="button"
          onClick={resumeGuide}
          data-quote-wizard-toggle
          className="inline-flex min-h-9 items-center rounded-md px-2 text-sm text-secondary underline-offset-2 hover:underline"
        >
          Back to step-by-step guide
        </button>
      </section>
    );
  }

  return (
    <section
      className="mb-8 space-y-4 print:hidden"
      data-quote-wizard="guide"
      aria-label="Step-by-step guide to agreeing to this contract"
    >
      <div>
        <h1 className="font-display text-3xl font-medium tracking-tight">
          {firstName
            ? `Hello ${firstName}, here's how to agree to your contract`
            : "Here's how to agree to your contract"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          Three short steps. Skip anything you're not sure about, or tap{" "}
          <span className="font-medium text-foreground">Help me fill this in</span> on any step.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
        <button
          type="button"
          onClick={showFullQuote}
          data-quote-wizard-toggle
          className="inline-flex min-h-9 items-center rounded-md px-2 text-sm text-secondary underline-offset-2 hover:underline"
        >
          View full {docWord}
        </button>
      </div>

      <WizardProgress steps={QUOTE_WIZARD_STEPS} current={step} onJump={goTo} />

      {step === 0 ? (
        <WizardStepCard
          eyebrow="Step 1 · Review quote & scope"
          title={`Review your ${docWord} from ${company.name}`}
          intro={`${proposal.title}${fullAddress ? ` for ${fullAddress}` : ""}. Check the work and the price before you agree.`}
          footer={
            <WizardNav
              onNext={() => {
                markSkipped("review", false);
                goTo(1);
              }}
              onSkip={skipReview}
            />
          }
        >
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg bg-muted/60 px-3 py-3">
            <div>
              <p className="text-xs tracking-wide text-muted-foreground uppercase">
                {included.length} {included.length === 1 ? "line" : "lines"} included
              </p>
              <p className="text-sm text-muted-foreground">Total for the work below</p>
            </div>
            <p className="font-display text-2xl font-medium tabular-nums">{money(includedTotal)}</p>
          </div>
          {included.length ? (
            <ul className="divide-y divide-border rounded-lg bg-background shadow-[var(--shadow-border)]">
              {included.slice(0, 6).map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span className="min-w-0 break-words">{item.name}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {money(item.qty * item.unit_price)}
                  </span>
                </li>
              ))}
              {included.length > 6 ? (
                <li className="px-3 py-2 text-sm text-muted-foreground">
                  + {included.length - 6} more on the full {docWord}
                </li>
              ) : null}
            </ul>
          ) : null}
          {notesOpen ? (
            <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm font-medium text-warning">
              Notes are still open. The estimate stays in review until they are accepted.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setReviewed(true);
                markSkipped("review", false);
                scrollToId("quote-scope");
              }}
              className="min-h-11 rounded-md bg-card px-3 text-sm shadow-[var(--shadow-border)]"
            >
              See the full {docWord}, photos, and map
            </button>
          </div>
          <HelpMeFillThisIn>
            <p>
              This is the {docWord} {company.name} sent you. Each line is one piece of work with its
              price, and the total is what you would agree to. Photos and the map of the address are
              at the top of the full {docWord}, just below this guide.
            </p>
            <p className="text-muted-foreground">
              Want something changed? On a line below, tap{" "}
              <span className="font-medium">Add Note</span>, or use{" "}
              <span className="font-medium">Ask for a change</span> in Notes. You don't have to
              agree today: tap <span className="font-medium">Skip for now</span> to keep looking.
            </p>
          </HelpMeFillThisIn>
        </WizardStepCard>
      ) : null}

      {step === 1 ? (
        <WizardStepCard
          eyebrow="Step 2 · Confirm your details"
          title="Are these your details?"
          intro={`Check that ${company.name} has the right name and contact info for this contract.`}
          footer={
            <WizardNav
              onBack={() => goTo(0)}
              onNext={() => {
                markSkipped("details", false);
                goTo(2);
              }}
              onSkip={skipDetails}
            />
          }
        >
          <div className="space-y-1">
            <Label htmlFor="quote-confirm-name">Your name</Label>
            <Input
              id="quote-confirm-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="quote-confirm-email">Email</Label>
              <Input
                id="quote-confirm-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="quote-confirm-phone">Phone (optional)</Label>
              <Input
                id="quote-confirm-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="tel"
              />
            </div>
          </div>
          {fullAddress ? (
            <p className="text-sm text-muted-foreground">
              Property: <span className="text-foreground">{fullAddress}</span>
            </p>
          ) : null}
          <HelpMeFillThisIn>
            <p>
              These are the details {company.name} put on your {docWord}. They're only here so you
              can check them. If something is wrong, send a note with{" "}
              <span className="font-medium">Ask for a change</span> so the shop can fix it.
            </p>
            <button
              type="button"
              onClick={useRecordDetails}
              className="min-h-9 rounded-md bg-card px-3 text-sm shadow-[var(--shadow-border)]"
            >
              Use the details on this {docWord}
            </button>
          </HelpMeFillThisIn>
        </WizardStepCard>
      ) : null}

      {step === 2 ? (
        <WizardStepCard
          eyebrow="Step 3 · Agree & sign contract"
          title="Agree and sign your contract"
          intro="Check the summary, tick the box, then tap Agree & Sign Contract."
          footer={
            <WizardNav
              onBack={() => goTo(1)}
              onNext={() => void accept()}
              onSkip={showFullQuote}
              nextDisabled={busy || notesOpen}
              nextLabel={
                busy ? "Agreeing…" : notesOpen ? "Notes still open" : "Agree & Sign Contract"
              }
            />
          }
        >
          <dl className="divide-y divide-border rounded-lg bg-background shadow-[var(--shadow-border)]">
            <SummaryRow label={invoice ? "Invoice" : "Quote"} onEdit={() => goTo(0)}>
              {proposal.title} from {company.name}
              {skipped.review ? <SkippedTag /> : null}
            </SummaryRow>
            <SummaryRow label="Total" onEdit={() => goTo(0)}>
              {money(includedTotal)}
            </SummaryRow>
            <SummaryRow label="Your details" onEdit={() => goTo(1)}>
              {[name.trim(), email.trim(), phone.trim()].filter(Boolean).join(" · ") ||
                "No details on file"}
              {skipped.details ? <SkippedTag /> : null}
            </SummaryRow>
            {fullAddress ? <SummaryRow label="Property">{fullAddress}</SummaryRow> : null}
          </dl>

          {anySkipped ? (
            <p className="text-sm text-muted-foreground">
              You skipped a step. Tap Edit to go back and check it before you agree.
            </p>
          ) : null}

          {notesOpen ? (
            <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm font-medium text-warning">
              Notes are still open. The estimate stays in review until they are accepted.
            </p>
          ) : null}

          <label className="flex min-h-11 items-start gap-2 rounded-lg bg-card px-3 py-2 text-sm shadow-[var(--shadow-border)]">
            <input
              type="checkbox"
              className="mt-1 size-4"
              checked={agree}
              onChange={(e) => setAgree(e.target.checked)}
              data-quote-wizard-agree
            />
            <span>
              I agree to this contract with {company.name} for {money(includedTotal)}.
              <span className="mt-0.5 block text-muted-foreground">
                Ticking this box and tapping Agree &amp; Sign Contract is your signature.
              </span>
            </span>
          </label>

          <HelpMeFillThisIn>
            <p>
              <span className="font-medium">Agree &amp; Sign Contract</span> means you accept this{" "}
              {docWord} and the work in it. {company.name} is told you accepted, and the job can be
              scheduled. It does the same thing as the{" "}
              <span className="font-medium">Accept proposal</span> button in the Agreement box at
              the bottom of the full {docWord}.
            </p>
            <p className="text-muted-foreground">
              Not ready? Tap <span className="font-medium">Skip for now</span> to see the full{" "}
              {docWord}; you can come back to this guide anytime.
            </p>
          </HelpMeFillThisIn>
        </WizardStepCard>
      ) : null}
    </section>
  );
}

function SkippedTag() {
  return (
    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
      Skipped
    </span>
  );
}

function SummaryRow({
  label,
  onEdit,
  children,
}: {
  label: string;
  onEdit?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
      <div className="min-w-0">
        <dt className="text-xs tracking-wide text-muted-foreground uppercase">{label}</dt>
        <dd className="mt-0.5 break-words">{children}</dd>
      </div>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit ${label}`}
          className="shrink-0 text-sm text-secondary underline-offset-2 hover:underline"
        >
          Edit
        </button>
      ) : null}
    </div>
  );
}
