import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { z } from "zod";
import { toast } from "sonner";
import {
  OrganizationNameField,
  PropertyTypeToggle,
  type PropertyType,
} from "@/components/property-type";
import {
  HelpMeFillThisIn,
  WizardNav,
  WizardProgress,
  WizardStepCard,
  type WizardStep,
} from "@/components/guided-wizard";
import { parsePastedAddress } from "@/lib/housefile/pasted-address";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { AddressClaimNote } from "@/components/address-claim-note";
import { createHomeProperty, getHousehold } from "@/lib/housefile/server";
import { useAddressClaimed } from "@/lib/housefile/use-address-claim";
import { startCheckout } from "@/lib/housefile/stripe-billing";
import {
  PROPERTY_ANNUAL,
  PROPERTY_MONTHLY,
  PRO_ANNUAL,
  PRO_MONTHLY,
  dollars,
} from "@/lib/housefile/pricing";
import { homeownerKind } from "@/lib/housefile/stripe";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  tier: z.enum(["standard", "pro"]).optional(),
  cadence: z.enum(["monthly", "annual"]).optional(),
  address: z.string().optional(),
  type: z.preprocess(
    (v) => (v === "commercial" ? "commercial" : undefined),
    z.literal("commercial").optional(),
  ),
  org: z.string().optional(),
});

export const Route = createFileRoute("/home/add")({
  validateSearch: (s) => searchSchema.parse(s),
  component: AddProperty,
});

const STEPS: WizardStep[] = [
  { id: "type", label: "Property" },
  { id: "address", label: "Address" },
  { id: "contact", label: "Contact" },
  { id: "review", label: "Review" },
];

type Skipped = { type: boolean; address: boolean; contact: boolean };

/**
 * Property Record setup wizard: one clear step at a time, with "Skip for now"
 * and "Help me fill this in" on every step. Every field and query param of the
 * old single-page "Add a property" form is kept (tier, ?address, ?type=commercial,
 * ?org, use-account-email, claimed-address check, checkout redirect).
 */
function AddProperty() {
  const search = Route.useSearch();
  const { user } = useCurrentUserState();
  const houses = useQuery({ queryKey: ["household"], queryFn: () => getHousehold() });
  const accountEmail = user?.primaryEmail?.trim() || houses.data?.profile?.email?.trim() || "";
  const accountName = user?.displayName?.trim() || "";
  const firstName = accountName.split(/\s+/)[0] || "";

  const [step, setStep] = useState(0);
  const [skipped, setSkipped] = useState<Skipped>({ type: false, address: false, contact: false });

  const [address, setAddress] = useState(search.address ?? "");
  const [city, setCity] = useState("");
  const [state, setState] = useState("GA");
  const [zip, setZip] = useState("");
  const [useAccountEmail, setUseAccountEmail] = useState(true);
  const [email, setEmail] = useState("");
  const [contactName, setContactName] = useState("");
  const claimed = useAddressClaimed(address, zip);
  const [cadence, setCadence] = useState<"monthly" | "annual">(search.cadence ?? "monthly");
  const [tier, setTier] = useState<"standard" | "pro">(search.tier ?? "standard");
  // Commercial Property sign-up arrives with ?type=commercial and lands pre-selected.
  const [propertyType, setPropertyType] = useState<PropertyType>(
    search.type === "commercial" ? "commercial" : "residential",
  );
  const [organizationName, setOrganizationName] = useState(search.org ?? "");

  const [paste, setPaste] = useState("");
  const [pasteNote, setPasteNote] = useState<string | null>(null);

  const isCommercial = propertyType === "commercial";
  const effectiveTier: "standard" | "pro" = isCommercial ? "pro" : tier;
  const price =
    effectiveTier === "pro"
      ? cadence === "annual"
        ? PRO_ANNUAL
        : PRO_MONTHLY
      : cadence === "annual"
        ? PROPERTY_ANNUAL
        : PROPERTY_MONTHLY;

  const monthlyPrice = effectiveTier === "pro" ? PRO_MONTHLY : PROPERTY_MONTHLY;
  const annualPrice = effectiveTier === "pro" ? PRO_ANNUAL : PROPERTY_ANNUAL;
  const savePct = Math.round((1 - annualPrice / (monthlyPrice * 12)) * 100);

  const addressReady = address.trim().length >= 3;
  const emailReady = useAccountEmail || email.trim().includes("@");
  const recordEmail = useAccountEmail ? accountEmail : email.trim();

  const save = useMutation({
    mutationFn: async () => {
      const tier = effectiveTier;
      const created = await createHomeProperty({
        data: {
          addressLine: address,
          city,
          state,
          zip,
          cadence,
          tier,
          name: contactName.trim() || undefined,
          useAccountEmail,
          email: useAccountEmail ? accountEmail : email,
          propertyType,
          organizationName: propertyType === "commercial" ? organizationName : undefined,
        },
      });
      const checkout = await startCheckout({
        data: {
          kind: homeownerKind(effectiveTier, cadence),
          propertyId: created.propertyId,
          successPath: "/home",
          cancelPath: "/home/add",
        },
      });
      return checkout;
    },
    onSuccess: ({ url }) => {
      toast.success("Property Record opened. Continue to secure checkout.");
      window.location.href = url;
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not start checkout"),
  });

  if ((houses.data?.houses.length ?? 0) > 0 && search.tier) {
    return <Navigate to="/home" />;
  }

  function goTo(next: number) {
    setStep(Math.min(Math.max(next, 0), STEPS.length - 1));
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function markSkipped(key: keyof Skipped, value: boolean) {
    setSkipped((s) => ({ ...s, [key]: value }));
  }

  function next() {
    goTo(step + 1);
  }

  function skipType() {
    // Skip keeps a Commercial sign-up commercial; otherwise it defaults to Residential.
    if (search.type !== "commercial") setPropertyType("residential");
    markSkipped("type", true);
    goTo(1);
  }

  function skipAddress() {
    markSkipped("address", !addressReady);
    goTo(2);
  }

  function skipContact() {
    setUseAccountEmail(true);
    markSkipped("contact", true);
    goTo(3);
  }

  function fillFromPaste() {
    const parsed = parsePastedAddress(paste);
    if (!parsed.addressLine && !parsed.city && !parsed.zip) {
      setPasteNote(
        "We couldn't find an address in that text. Try pasting the street, city, state, and ZIP.",
      );
      return;
    }
    if (parsed.addressLine) setAddress(parsed.addressLine);
    if (parsed.city) setCity(parsed.city);
    if (parsed.state) setState(parsed.state);
    if (parsed.zip) setZip(parsed.zip);
    if (parsed.addressLine) markSkipped("address", false);
    const missing = [
      !parsed.addressLine && "street",
      !parsed.city && "city",
      !parsed.state && "state",
      !parsed.zip && "ZIP",
    ].filter(Boolean);
    setPasteNote(
      missing.length
        ? `Filled what we could. Please add the ${missing.join(", ")} below.`
        : "Filled in the street, city, state, and ZIP. Check them, then tap Next.",
    );
  }

  function useAccountInfo() {
    setUseAccountEmail(true);
    if (accountName && !contactName.trim()) setContactName(accountName);
    markSkipped("contact", false);
  }

  function create() {
    if (!addressReady) {
      toast.error("Add the street address to create your Property Record.");
      goTo(1);
      return;
    }
    if (claimed) {
      toast.error(
        "This address is already claimed. Check the street, or ask the owner to share it.",
      );
      goTo(1);
      return;
    }
    if (!emailReady) {
      toast.error("Add an email for this Property Record.");
      goTo(2);
      return;
    }
    save.mutate();
  }

  const fullAddress = [
    address.trim(),
    [city.trim(), [state.trim(), zip.trim()].filter(Boolean).join(" ")].filter(Boolean).join(", "),
  ]
    .filter(Boolean)
    .join(", ");
  const anySkipped = skipped.type || skipped.address || skipped.contact;

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div>
        <h1 className="font-display text-3xl font-medium tracking-tight">
          {firstName
            ? `Hello ${firstName}, let's set up your Property Record`
            : "Let's set up your Property Record"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          Four short steps. Skip anything you're not sure about, or tap{" "}
          <span className="font-medium text-foreground">Help me fill this in</span> on any step.
        </p>
      </div>

      <WizardProgress steps={STEPS} current={step} onJump={goTo} />

      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step < STEPS.length - 1) {
            if (step === 0) markSkipped("type", false);
            if (step === 1 && addressReady) markSkipped("address", false);
            if (step === 2) markSkipped("contact", false);
            next();
          } else {
            create();
          }
        }}
      >
        {step === 0 ? (
          <WizardStepCard
            eyebrow="Step 1 · Your property"
            title="What kind of property is this?"
            intro="Pick Residential for a home, or Commercial for a club, office, church, or other business property."
            footer={<WizardNav onNext={next} onSkip={skipType} nextType="submit" />}
          >
            <PropertyTypeToggle
              value={propertyType}
              onChange={(t) => {
                setPropertyType(t);
                markSkipped("type", false);
              }}
            />
            {isCommercial ? (
              <OrganizationNameField
                id="add-organization"
                value={organizationName}
                onChange={setOrganizationName}
              />
            ) : null}
            <HelpMeFillThisIn>
              <p>
                <span className="font-medium">Residential</span> is a house, condo, or townhome
                where people live. <span className="font-medium">Commercial</span> is a property run
                by a business or organization, like a country club, office, church, or apartment
                complex.
              </p>
              <p className="text-muted-foreground">
                Not sure? Pick Residential. You can switch anytime from your Property Record.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPropertyType("residential");
                    markSkipped("type", false);
                  }}
                  className="min-h-9 rounded-md bg-card px-3 text-sm shadow-[var(--shadow-border)]"
                >
                  Example: my home
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPropertyType("commercial");
                    if (!organizationName.trim()) setOrganizationName("Atlanta Country Club");
                    markSkipped("type", false);
                  }}
                  className="min-h-9 rounded-md bg-card px-3 text-sm shadow-[var(--shadow-border)]"
                >
                  Example: Atlanta Country Club
                </button>
              </div>
            </HelpMeFillThisIn>
          </WizardStepCard>
        ) : null}

        {step === 1 ? (
          <WizardStepCard
            eyebrow="Step 2 · The address is the file"
            title="Where is the property?"
            intro="Your Property Record lives at this address, so every job, photo, and warranty stays in one place."
            footer={
              <WizardNav
                onBack={() => goTo(0)}
                onNext={next}
                onSkip={skipAddress}
                nextType="submit"
              />
            }
          >
            <div className="space-y-1">
              <Label htmlFor="ad">Street</Label>
              <Input
                id="ad"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  if (e.target.value.trim().length >= 3) markSkipped("address", false);
                }}
                autoComplete="address-line1"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1 col-span-2">
                <Label htmlFor="ct">City</Label>
                <Input
                  id="ct"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  autoComplete="address-level2"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="st">State</Label>
                <Input
                  id="st"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  autoComplete="address-level1"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="zp">ZIP</Label>
                <Input
                  id="zp"
                  value={zip}
                  onChange={(e) => setZip(e.target.value)}
                  autoComplete="postal-code"
                  inputMode="numeric"
                />
              </div>
            </div>
            <AddressClaimNote claimed={claimed} />
            <HelpMeFillThisIn>
              <p>
                The address is the file: everything about this property is saved under it. Paste the
                whole address on one line, even copied from Google Maps, and we'll split it into the
                fields for you.
              </p>
              <Label htmlFor="paste-address" className="sr-only">
                Paste the full address
              </Label>
              <textarea
                id="paste-address"
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                rows={2}
                placeholder="500 Atlanta Country Club Dr, Marietta, GA 30067"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={fillFromPaste}
                  disabled={!paste.trim()}
                  className="min-h-9 rounded-md bg-primary px-3 text-sm text-primary-foreground disabled:opacity-50"
                >
                  Fill fields from this
                </button>
                <button
                  type="button"
                  onClick={() => setPaste("500 Atlanta Country Club Dr, Marietta, GA 30067")}
                  className="min-h-9 rounded-md px-2 text-sm text-secondary underline-offset-2 hover:underline"
                >
                  Try an example
                </button>
              </div>
              {pasteNote ? (
                <p role="status" className="text-muted-foreground">
                  {pasteNote}
                </p>
              ) : null}
              <p className="text-muted-foreground">
                Don't have it handy? Tap <span className="font-medium">Skip for now</span> and add
                it before you create the record.
              </p>
            </HelpMeFillThisIn>
          </WizardStepCard>
        ) : null}

        {step === 2 ? (
          <WizardStepCard
            eyebrow="Step 3 · Who owns this file"
            title="Who should this Property Record belong to?"
            intro="We'll use this name and email for updates about this property."
            footer={
              <WizardNav
                onBack={() => goTo(1)}
                onNext={next}
                onSkip={skipContact}
                nextType="submit"
              />
            }
          >
            <div className="space-y-1">
              <Label htmlFor="contact-name">
                {isCommercial ? "Contact name (optional)" : "Your name or a nickname (optional)"}
              </Label>
              <Input
                id="contact-name"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder={isCommercial ? "Facilities manager" : accountName || "Bill"}
                autoComplete="name"
              />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Email for this Property Record</legend>
              <label className="flex min-h-11 items-start gap-2 rounded-lg bg-card px-3 py-2 text-sm shadow-[var(--shadow-border)]">
                <input
                  type="checkbox"
                  className="mt-1 size-4"
                  checked={useAccountEmail}
                  onChange={(e) => setUseAccountEmail(e.target.checked)}
                />
                <span>
                  Use the email I signed up with
                  {accountEmail ? (
                    <span className="mt-0.5 block text-muted-foreground">{accountEmail}</span>
                  ) : null}
                </span>
              </label>
              {!useAccountEmail ? (
                <div className="space-y-1">
                  <Label htmlFor="em">Different email</Label>
                  <Input
                    id="em"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              ) : null}
            </fieldset>
            <HelpMeFillThisIn>
              <p>
                Most people use the email they signed up with. If someone else manages this
                property, like a spouse, office manager, or facilities contact, uncheck the box and
                enter their email.
              </p>
              <button
                type="button"
                onClick={useAccountInfo}
                className="min-h-9 rounded-md bg-card px-3 text-sm shadow-[var(--shadow-border)]"
              >
                Use my signed-in account info
              </button>
            </HelpMeFillThisIn>
          </WizardStepCard>
        ) : null}

        {step === 3 ? (
          <WizardStepCard
            eyebrow="Step 4 · Almost done"
            title="Review and create your Property Record"
            intro="Check the details below. Tap Edit to change anything."
            footer={
              <WizardNav
                onBack={() => goTo(2)}
                nextType="submit"
                nextDisabled={save.isPending || claimed || !addressReady}
                nextLabel={
                  save.isPending
                    ? "Starting checkout…"
                    : `Create Property Record · $${dollars(price)}`
                }
              />
            }
          >
            <dl className="divide-y divide-border rounded-lg bg-background shadow-[var(--shadow-border)]">
              <ReviewRow label="Property type" onEdit={() => goTo(0)}>
                {isCommercial ? "Commercial Property" : "Residential"}
                {skipped.type ? <SkippedTag /> : null}
              </ReviewRow>
              {isCommercial ? (
                <ReviewRow label="Company / Property Name" onEdit={() => goTo(0)}>
                  {organizationName.trim() || (
                    <span className="text-muted-foreground">Not added</span>
                  )}
                </ReviewRow>
              ) : null}
              <ReviewRow label="Address" onEdit={() => goTo(1)}>
                {addressReady ? (
                  fullAddress
                ) : (
                  <span className="text-destructive">Address needed</span>
                )}
              </ReviewRow>
              <ReviewRow label="Contact" onEdit={() => goTo(2)}>
                {contactName.trim() ? <span className="block">{contactName.trim()}</span> : null}
                <span className={contactName.trim() ? "text-muted-foreground" : undefined}>
                  {recordEmail || "Your account email"}
                  {useAccountEmail ? " (account email)" : ""}
                </span>
                {skipped.contact ? <SkippedTag /> : null}
              </ReviewRow>
            </dl>

            {!addressReady ? (
              <div
                className="rounded-lg bg-card px-3 py-2 text-sm shadow-[var(--shadow-border)]"
                role="alert"
              >
                <p className="font-medium">We still need the street address.</p>
                <p className="text-muted-foreground">
                  The address is the file, so the Property Record can't be created without it.
                </p>
                <button
                  type="button"
                  onClick={() => goTo(1)}
                  className="mt-1 text-sm text-secondary underline underline-offset-2"
                >
                  Go back to add address
                </button>
              </div>
            ) : (
              <AddressClaimNote claimed={claimed} />
            )}

            {anySkipped ? (
              <p className="text-sm text-muted-foreground">
                You can finish skipped details anytime from your Property Record.
              </p>
            ) : null}

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Plan</legend>
              {isCommercial ? (
                <div className="rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-sm">
                  <p className="font-medium">Pro · Commercial Property</p>
                  <p className="text-xs text-muted-foreground">
                    Commercial properties use a Pro account — one commercial property can have 6, 7, or 15 buildings, or be an HOA.
                  </p>
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Choice
                    on={tier === "standard"}
                    title="Standard"
                    body="Property Record, known shops, free Request Estimates"
                    onClick={() => setTier("standard")}
                  />
                  <Choice
                    on={tier === "pro"}
                    title="Pro"
                    body="For commercial properties, multi-building sites, or HOAs"
                    onClick={() => setTier("pro")}
                  />
                </div>
              )}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Billing</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice
                  on={cadence === "monthly"}
                  title={`${dollars(effectiveTier === "pro" ? PRO_MONTHLY : PROPERTY_MONTHLY)} / month`}
                  body="Per property"
                  onClick={() => setCadence("monthly")}
                />
                <Choice
                  on={cadence === "annual"}
                  title={`${dollars(effectiveTier === "pro" ? PRO_ANNUAL : PROPERTY_ANNUAL)} / year`}
                  body={`Save about ${savePct}%`}
                  onClick={() => setCadence("annual")}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {isCommercial
                  ? "Commercial properties use a Pro account."
                  : "Request Estimates is free for homeowners."}{" "}
                ${dollars(price)} {cadence === "annual" ? "this year" : "per month"}. You'll finish
                on secure checkout.
              </p>
            </fieldset>

            <HelpMeFillThisIn>
              <p>
                When you tap <span className="font-medium">Create Property Record</span>, we open
                your Property Record at this address and take you to secure checkout. After that you
                can add photos, jobs, warranties, and maintenance reminders, all saved under this
                address.
              </p>
            </HelpMeFillThisIn>
          </WizardStepCard>
        ) : null}
      </form>
    </div>
  );
}

function SkippedTag() {
  return (
    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
      Skipped
    </span>
  );
}

function ReviewRow({
  label,
  onEdit,
  children,
}: {
  label: string;
  onEdit: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
      <div className="min-w-0">
        <dt className="text-xs tracking-wide text-muted-foreground uppercase">{label}</dt>
        <dd className="mt-0.5 break-words">{children}</dd>
      </div>
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Edit ${label}`}
        className="shrink-0 text-sm text-secondary underline-offset-2 hover:underline"
      >
        Edit
      </button>
    </div>
  );
}

function Choice({
  on,
  title,
  body,
  onClick,
}: {
  on: boolean;
  title: string;
  body: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "rounded-lg p-3 text-left shadow-[var(--shadow-border)]",
        on ? "bg-primary text-primary-foreground" : "bg-card",
      )}
    >
      <p className="font-medium">{title}</p>
      <p className={cn("mt-1 text-sm", on ? "opacity-80" : "text-muted-foreground")}>{body}</p>
    </button>
  );
}
