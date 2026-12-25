import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { TermsAgree } from "@/components/legal-doc";
import { PaidLanding } from "@/components/paid-landing";
import { Mark } from "@/components/logo";
import { ProductPreview } from "@/components/product-preview";
import { HomeownerCopyright, PublicHeader, AuthSlot, SignInCta } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient, clearSignedOutFlag } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import {
  PROPERTY_ANNUAL,
  PROPERTY_MONTHLY,
  PRO_ANNUAL,
  PRO_MONTHLY,
  dollars,
} from "@/lib/housefile/pricing";
import { pageHead } from "@/lib/seo";
import { trackCta } from "@/lib/track-cta";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  tier: z.enum(["standard", "pro"]).optional(),
  type: z.preprocess((v) => (v === "commercial" ? "commercial" : undefined), z.literal("commercial").optional()),
});

export const Route = createFileRoute("/homeowner")({
  validateSearch: (s) => searchSchema.parse(s),
  head: () =>
    pageHead({
      title: "For homeowners",
      description:
        "Start a Property Record for your home or commercial property. Keep photos, jobs, warranties, and request estimates for free as a homeowner. From $2.99 a month or $25 a year.",
      path: "/homeowner",
    }),
  component: StartHouseRecord,
});

function StartHouseRecord() {
  const search = Route.useSearch();
  const { user } = useCurrentUserState();
  // Homeowner | Commercial Property: Commercial properties use a Pro account.
  const [propertyKind, setPropertyKind] = useState<"homeowner" | "commercial">(
    search.type === "commercial" ? "commercial" : "homeowner",
  );
  const [tier, setTier] = useState<"standard" | "pro">(
    search.type === "commercial" ? "pro" : (search.tier ?? "standard"),
  );
  const [organizationName, setOrganizationName] = useState("");
  const commercial = propertyKind === "commercial";
  const effectiveTier: "standard" | "pro" = commercial ? "pro" : tier;
  const [cadence, setCadence] = useState<"monthly" | "annual">("monthly");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Counts skipped-name submits so each one restarts the Name field blink.
  const [nameBlink, setNameBlink] = useState(0);

  const commercialQuery = commercial
    ? `&type=commercial${organizationName.trim() ? `&org=${encodeURIComponent(organizationName.trim())}` : ""}`
    : "";
  const next = `/home/add?tier=${effectiveTier}&cadence=${cadence}${commercialQuery}`;
  const monthly = effectiveTier === "pro" ? PRO_MONTHLY : PROPERTY_MONTHLY;
  const annual = effectiveTier === "pro" ? PRO_ANNUAL : PROPERTY_ANNUAL;

  function selectPropertyKind(kind: "homeowner" | "commercial") {
    setPropertyKind(kind);
    if (kind === "commercial") {
      setTier("pro");
    } else if (tier === "pro" && search.tier !== "pro") {
      setTier("standard");
    }
    setError(null);
  }

  function blinkNameField() {
    setNameBlink((n) => n + 1);
  }

  // After a skipped-name submit renders, restart the blink and put the cursor in Name.
  useEffect(() => {
    if (!nameBlink) return;
    const el = document.getElementById("start-name");
    if (!el) return;
    el.classList.remove("signup-name-blink");
    void el.offsetWidth;
    el.classList.add("signup-name-blink");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  }, [nameBlink]);

  function focusField(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus();
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (user) {
      window.location.href = next;
      return;
    }

    if (!name.trim()) {
      setError("Please enter your name.");
      blinkNameField();
      return;
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Please enter your email address below to create your account.");
      focusField("start-email");
      return;
    }
    if (password.length < 8) {
      setError("Please enter a password of at least 8 characters.");
      focusField("start-password");
      return;
    }
    const termsBox = document.getElementById("home-agree-terms") as HTMLInputElement | null;
    if (termsBox && !termsBox.checked) {
      setError("Please check the Terms of Service and Privacy Policy box to continue.");
      focusField("home-agree-terms");
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const res = await authClient.signUp.email({
        email: trimmedEmail,
        password,
        name: name.trim(),
      });
      if (res.error) throw new Error(res.error.message || "Could not create the account");
      clearSignedOutFlag();
      window.location.href = next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the account");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <PaidLanding prefer="homeowner" />
      <PublicHeader path="homeowner">
        <AuthSlot signedInTo="/home" />
      </PublicHeader>

      <main>
        <section className="relative isolate overflow-hidden bg-ink text-primary-foreground">
          <img
            src="/houses/homeowner-hero.jpg"
            alt="Homeowners reviewing house photos on the porch"
            className="absolute inset-0 size-full object-cover outline-none"
          />
          <div className="absolute inset-0 bg-ink/60" />
          <div className="relative mx-auto grid max-w-5xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.05fr_0.95fr] md:items-start md:py-16">
            <div className="space-y-5 md:pt-4">
              <div className="flex items-center gap-3">
                <Mark className="size-14 rounded-lg bg-secondary shadow-[var(--shadow-border)]" />
                <p className="text-sm font-medium tracking-wide text-primary">
                  For homeowners &amp; property owners
                </p>
              </div>
              <h1 className="font-display text-4xl font-semibold tracking-tight text-balance text-white md:text-5xl">
                The file stays with the property.
              </h1>
              <p className="max-w-xl text-lg leading-relaxed text-white/90">
                Photos, jobs, warranties, and who already did the work. You do not wait on a shop
                to start the file. Requesting estimates is free for homeowners. Commercial
                properties use a Pro account — built for sites with multiple buildings or HOAs.
              </p>
              <SignInCta
                signedInTo="/home"
                className="border-white/50 bg-transparent text-white hover:bg-white/10 hover:text-white"
              />
            </div>

            <div
              id="signup"
              className="space-y-5 rounded-xl bg-card p-5 text-foreground shadow-[var(--shadow-border)] sm:p-6"
            >
              {/* Box 1: Choose Account Type & Billing */}
              <div className="rounded-lg border border-border bg-muted/45 p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold tracking-wider text-secondary uppercase">
                    Step 1 · Choose your plan
                  </p>
                  <span className="rounded-full bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground border border-border">
                    {commercial ? "Pro" : effectiveTier === "pro" ? "Pro" : "Standard"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Property type">
                  {(
                    [
                      { id: "homeowner", label: "Homeowner" },
                      { id: "commercial", label: "Commercial Property" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={propertyKind === opt.id}
                      className={cn(
                        "min-h-11 rounded-md px-3 text-sm font-medium border transition-colors",
                        propertyKind === opt.id
                          ? "border-secondary bg-secondary text-secondary-foreground"
                          : "border-border bg-card text-foreground hover:bg-muted",
                      )}
                      onClick={() => selectPropertyKind(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div>
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {commercial ? "Commercial Property · Pro Account" : "Homeowner Property Record"}
                  </p>
                  <p className="mt-1 font-display text-3xl font-semibold tracking-tight">
                    ${dollars(cadence === "annual" ? annual : monthly)}
                    <span className="ml-2 text-lg font-sans font-normal text-muted-foreground">
                      / {cadence === "annual" ? "year" : "month"}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Per property. Cancel anytime.</p>
                </div>

                {!commercial ? (
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Plan tier">
                    <button
                      type="button"
                      aria-pressed={effectiveTier === "standard"}
                      className={cn(
                        "min-h-10 rounded-md px-3 text-sm font-medium border transition-colors",
                        effectiveTier === "standard"
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:bg-muted",
                      )}
                      onClick={() => setTier("standard")}
                    >
                      Standard
                    </button>
                    <button
                      type="button"
                      aria-pressed={effectiveTier === "pro"}
                      className={cn(
                        "min-h-10 rounded-md px-3 text-sm font-medium border transition-colors",
                        effectiveTier === "pro"
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:bg-muted",
                      )}
                      onClick={() => setTier("pro")}
                    >
                      Pro
                    </button>
                  </div>
                ) : (
                  <p className="rounded-md border border-border bg-card px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                    Commercial properties use a <span className="font-semibold text-foreground">Pro account</span>{" "}
                    (${dollars(PRO_MONTHLY)}/mo or ${dollars(PRO_ANNUAL)}/yr) — one commercial
                    property can have 6, 7, or 15 buildings, or be an HOA.
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Billing cadence">
                  <button
                    type="button"
                    aria-pressed={cadence === "monthly"}
                    className={cn(
                      "min-h-10 rounded-md px-3 text-sm font-medium border transition-colors",
                      cadence === "monthly"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:bg-muted",
                    )}
                    onClick={() => setCadence("monthly")}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    aria-pressed={cadence === "annual"}
                    className={cn(
                      "min-h-10 rounded-md px-3 text-sm font-medium border transition-colors",
                      cadence === "annual"
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:bg-muted",
                    )}
                    onClick={() => setCadence("annual")}
                  >
                    Annual
                  </button>
                </div>

                <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                  {commercial ? (
                    <>
                      <li>• Pro Property Record for multi-building sites, facilities, and HOAs</li>
                      <li>• Photos, jobs, products, warranties, and known shops</li>
                      <li>• Request Estimates from shops that service your property</li>
                      <li>• Maintenance due dates, share, and transfer</li>
                    </>
                  ) : (
                    <>
                      <li>• Property Record — photos, jobs, products, warranties</li>
                      <li>• Request Estimates from local shops — free for homeowners</li>
                      <li>• Known shops who already worked the house</li>
                      <li>• Maintenance due dates, share, and transfer</li>
                    </>
                  )}
                </ul>
              </div>

              {/* Box 2: Create Your Account */}
              <form
                noValidate
                className="rounded-lg border-2 border-secondary/35 bg-background p-4 space-y-3"
                onSubmit={(e) => void onSubmit(e)}
              >
                <div>
                  <p className="text-xs font-semibold tracking-wider text-secondary uppercase">
                    Step 2 · {user ? "Continue to setup" : "Create your account"}
                  </p>
                  {!user ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Enter your name, email, and a password below, then click Create account.
                    </p>
                  ) : null}
                </div>

                {commercial ? (
                  <div className="space-y-1">
                    <Label htmlFor="start-organization" className="text-sm font-medium text-foreground">
                      Company / Property Name (optional)
                    </Label>
                    <Input
                      id="start-organization"
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder="Atlanta Country Club"
                      autoComplete="organization"
                      maxLength={160}
                      className="min-h-11 border border-border bg-card text-foreground shadow-xs"
                    />
                  </div>
                ) : null}

                {!user && (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <Label htmlFor="start-name" className="text-sm font-medium text-foreground">
                        {commercial ? "Contact name" : "Name"}
                      </Label>
                      <Input
                        id="start-name"
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (nameBlink) setNameBlink(0);
                          if (error) setError(null);
                        }}
                        placeholder={commercial ? "Facilities manager" : "Your full name"}
                        autoComplete="name"
                        aria-invalid={nameBlink > 0 ? true : undefined}
                        data-blink={nameBlink > 0 ? "true" : undefined}
                        className={cn(
                          "min-h-11 border border-border bg-card text-foreground shadow-xs",
                          nameBlink > 0 && "signup-name-blink",
                        )}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="start-email" className="text-sm font-medium text-foreground">
                        Email <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="start-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="you@example.com"
                        autoComplete="email"
                        className="min-h-11 border border-border bg-card text-foreground shadow-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="start-password" className="text-sm font-medium text-foreground">
                        Password <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="start-password"
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="At least 8 characters"
                        autoComplete="new-password"
                        className="min-h-11 border border-border bg-card text-foreground shadow-xs"
                      />
                    </div>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive"
                  >
                    {error}
                  </div>
                )}

                {!user && <TermsAgree id="home-agree-terms" />}

                <Button
                  type="submit"
                  className="min-h-12 w-full text-base font-semibold"
                  disabled={busy}
                  onClick={() =>
                    trackCta(commercial ? "commercial_signup" : "homeowner_signup", {
                      tier: effectiveTier,
                    })
                  }
                >
                  {busy
                    ? "Creating account…"
                    : user
                      ? `Continue with ${effectiveTier === "pro" ? "Pro" : "Standard"}`
                      : `Create account — ${effectiveTier === "pro" ? "Pro" : "Standard"}`}
                </Button>

                {!user && (
                  <p className="text-center text-sm text-muted-foreground">
                    Already have an account?{" "}
                    <Link
                      to="/login"
                      search={{ role: "homeowner", next }}
                      className="font-medium text-foreground underline underline-offset-2"
                    >
                      Sign in
                    </Link>
                  </p>
                )}
              </form>
            </div>
          </div>
        </section>

        <section className="border-t border-border">
          <div className="mx-auto grid max-w-5xl gap-8 px-4 py-16 sm:px-5 md:grid-cols-3">
            <ProductPreview />
            <Proof
              photo="/houses/maple-siding.jpg"
              kicker="Request Estimates"
              title="Free for homeowners. Ask shops that service your street."
              body="One job, one address. Requesting estimates is free for homeowners. Commercial properties with multiple buildings or HOAs use a Pro account."
            />
            <Proof
              photo="/houses/maple-roof.jpg"
              kicker="Hand it on"
              title="The next owner starts with history."
              body="Share a link. Transfer the record at sale. The Property Record stays with the address."
            />
          </div>
        </section>

        <section className="border-t border-border bg-card/40">
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 px-4 py-16 text-center sm:px-5">
            <h2 className="font-display text-3xl font-semibold tracking-tight">
              Stop hunting for the last receipt.
            </h2>
            <p className="max-w-xl text-muted-foreground leading-relaxed">
              Who did the gutters, when the roof is due, what paint is on the trim — that lives at
              the address. Request Estimates for free when you need new bids.
            </p>
            <Button asChild size="lg" className="min-h-12 bg-go text-go-foreground hover:opacity-90">
              <a href="#signup">Create the account</a>
            </Button>
          </div>
        </section>
      </main>
      <HomeownerCopyright />
    </div>
  );
}

function Proof({
  photo,
  kicker,
  title,
  body,
}: {
  photo: string;
  kicker: string;
  title: string;
  body: string;
}) {
  return (
    <article className="overflow-hidden rounded-xl bg-card shadow-[var(--shadow-border)]">
      <img src={photo} alt="" className="aspect-[16/9] w-full object-cover" aria-hidden />
      <div className="space-y-2 p-5">
        <p className="text-sm tracking-wide text-muted-foreground uppercase">{kicker}</p>
        <h2 className="font-display text-xl font-bold tracking-tight">{title}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
      </div>
    </article>
  );
}
