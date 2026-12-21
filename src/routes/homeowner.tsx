import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { AddressClaimNote } from "@/components/address-claim-note";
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
  proUpgradeFee,
} from "@/lib/housefile/pricing";
import { useAddressClaimed } from "@/lib/housefile/use-address-claim";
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
        "Start a Property Record at your address. Keep photos, jobs, warranties, and the shops who already worked the house. From $2.99 a month or $25 a year.",
      path: "/homeowner",
    }),
  component: StartHouseRecord,
});

function StartHouseRecord() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { user } = useCurrentUserState();
  const [tier, setTier] = useState<"standard" | "pro">(search.tier ?? "standard");
  // Homeowner | Commercial Property: same account and Property Record, tagged commercial.
  const [propertyKind, setPropertyKind] = useState<"homeowner" | "commercial">(
    search.type === "commercial" ? "commercial" : "homeowner",
  );
  const [organizationName, setOrganizationName] = useState("");
  const commercial = propertyKind === "commercial";
  const [cadence, setCadence] = useState<"monthly" | "annual">("monthly");
  const [street, setStreet] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const claimed = useAddressClaimed(street);
  const commercialQuery = commercial
    ? `&type=commercial${organizationName.trim() ? `&org=${encodeURIComponent(organizationName.trim())}` : ""}`
    : "";
  const next = `${
    street.trim()
      ? `/home/add?tier=${tier}&address=${encodeURIComponent(street.trim())}`
      : `/home/add?tier=${tier}`
  }${commercialQuery}`;
  const monthly = tier === "pro" ? PRO_MONTHLY : PROPERTY_MONTHLY;
  const annual = tier === "pro" ? PRO_ANNUAL : PROPERTY_ANNUAL;
  const upgradeFee = proUpgradeFee(cadence);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (user) {
      if (commercial) {
        window.location.href = next;
      } else {
        void navigate({ to: "/home" });
      }
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await authClient.signUp.email({
        email,
        password,
        name: name.trim() || email.split("@")[0],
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
          <div className="absolute inset-0 bg-ink/55" />
          <div className="relative mx-auto grid max-w-5xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.1fr_0.9fr] md:items-center md:py-16">
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <Mark className="size-14 rounded-lg bg-secondary shadow-[var(--shadow-border)]" />
                <p className="text-sm font-medium tracking-wide text-primary">
                  For the homeowner
                </p>
              </div>
              <h1 className="font-display text-4xl font-semibold tracking-tight text-balance text-white md:text-5xl">
                Start with the address. The file stays with the house.
              </h1>
              <p className="max-w-xl text-lg leading-relaxed text-primary-foreground/80">
                Photos, jobs, warranties, and who already did the work. You do not wait on a shop
                to start the file. A named shop you know stays on Standard. Request Estimates is
                Pro, and only asks shops that already service this street.
              </p>
              <form
                className="flex max-w-xl flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  trackCta("homeowner_address");
                  document.getElementById("signup")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                <Label htmlFor="start-street" className="sr-only">
                  Street address
                </Label>
                <Input
                  id="start-street"
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  placeholder="Street address"
                  className="min-h-12 bg-card text-foreground"
                />
                <Button type="submit" className="min-h-12 bg-go text-go-foreground hover:opacity-90">
                  Keep this file
                </Button>
              </form>
              {claimed ? (
                <div className="max-w-xl">
                  <AddressClaimNote claimed tone="on-photo" />
                </div>
              ) : null}
              <SignInCta
                signedInTo="/home"
                className="border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
              />
            </div>

            <div id="signup" className="rounded-xl bg-card p-5 text-foreground shadow-[var(--shadow-border)] sm:p-6">
              <div className="mb-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Property type">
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
                      "min-h-11 rounded-md px-3 text-sm shadow-[var(--shadow-border)]",
                      propertyKind === opt.id ? "bg-secondary text-secondary-foreground" : "bg-muted",
                    )}
                    onClick={() => setPropertyKind(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-sm tracking-wide text-muted-foreground uppercase">
                {commercial ? "Start a Commercial Property Record" : "Start a Property Record"}
              </p>
              <p className="mt-2 font-display text-3xl font-semibold tracking-tight">
                ${dollars(cadence === "annual" ? annual : monthly)}
                <span className="ml-2 text-lg font-sans font-normal text-muted-foreground">
                  / {cadence === "annual" ? "year" : "month"}
                </span>
              </p>
              <p className="mt-1 text-sm text-muted-foreground">Per property. Cancel anytime.</p>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={cn(
                    "min-h-11 rounded-md px-3 text-sm shadow-[var(--shadow-border)]",
                    tier === "standard" ? "bg-primary text-primary-foreground" : "bg-muted",
                  )}
                  onClick={() => setTier("standard")}
                >
                  Standard
                </button>
                <button
                  type="button"
                  className={cn(
                    "min-h-11 rounded-md px-3 text-sm shadow-[var(--shadow-border)]",
                    tier === "pro" ? "bg-primary text-primary-foreground" : "bg-muted",
                  )}
                  onClick={() => setTier("pro")}
                >
                  Pro
                </button>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={cn(
                    "min-h-11 rounded-md px-3 text-sm shadow-[var(--shadow-border)]",
                    cadence === "monthly" ? "bg-primary text-primary-foreground" : "bg-muted",
                  )}
                  onClick={() => setCadence("monthly")}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  className={cn(
                    "min-h-11 rounded-md px-3 text-sm shadow-[var(--shadow-border)]",
                    cadence === "annual" ? "bg-primary text-primary-foreground" : "bg-muted",
                  )}
                  onClick={() => setCadence("annual")}
                >
                  Annual
                </button>
              </div>
              <ul className="mt-4 space-y-1 text-sm text-muted-foreground">
                {tier === "pro" ? (
                  <>
                    <li>Everything in Standard</li>
                    <li>Request Estimates from shops that service this address</li>
                    <li>Named shop you already know stays available on Standard</li>
                  </>
                ) : (
                  <>
                    <li>Property Record — photos, jobs, products, warranties</li>
                    <li>Known shops who already worked the house</li>
                    <li>Maintenance due dates, share, and transfer</li>
                    <li>
                      Request Estimates is Pro — ${upgradeFee.amount} extra a {upgradeFee.period}
                    </li>
                  </>
                )}
              </ul>
              {tier === "standard" ? (
                <div className="mt-3 space-y-2 rounded-lg bg-muted/70 p-3">
                  <p className="text-sm font-medium text-foreground">
                    Request Estimates is Pro — ${upgradeFee.amount} extra a {upgradeFee.period}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    ${upgradeFee.from} Standard becomes ${upgradeFee.to} Pro. The
                    account you create keeps the Property Record either way.
                  </p>
                  <button
                    type="button"
                    className="min-h-11 w-full rounded-md bg-go px-3 text-sm font-semibold text-go-foreground hover:opacity-90"
                    onClick={() => setTier("pro")}
                  >
                    Upgrade to Pro · Accept +${upgradeFee.amount}/{upgradeFee.period}
                  </button>
                </div>
              ) : null}

              <form className="mt-4 space-y-2" onSubmit={(e) => void onSubmit(e)}>
                {commercial ? (
                  <div className="space-y-1">
                    <Label htmlFor="start-organization">Company / Property Name (optional)</Label>
                    <Input
                      id="start-organization"
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder="Atlanta Country Club"
                      autoComplete="organization"
                      maxLength={160}
                    />
                  </div>
                ) : null}
                {!user && (
                  <>
                    <div className="space-y-1">
                      <Label htmlFor="start-name">{commercial ? "Contact name" : "Name"}</Label>
                      <Input
                        id="start-name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        autoComplete="name"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="start-email">Email</Label>
                      <Input
                        id="start-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        autoComplete="email"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="start-password">Password</Label>
                      <Input
                        id="start-password"
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="new-password"
                      />
                    </div>
                  </>
                )}
                {error && <p className="text-sm text-destructive">{error}</p>}
                {!user && <TermsAgree id="home-agree-terms" />}
                <Button
                  type="submit"
                  className="min-h-12 w-full"
                  disabled={busy}
                  onClick={() => trackCta(commercial ? "commercial_signup" : "homeowner_signup", { tier })}
                >
                  {busy
                    ? "Working…"
                    : user
                      ? `Continue with ${tier === "pro" ? "Pro" : "Standard"}`
                      : `Create account — ${tier === "pro" ? "Pro" : "Standard"}`}
                </Button>
                {!user && (
                  <p className="text-center text-sm text-muted-foreground">
                    Already have an account?{" "}
                    <Link
                      to="/login"
                      search={{ role: "homeowner", next }}
                      className="underline underline-offset-2"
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
              title="Pro asks shops that can service this street."
              body="One job, one address. If no shop on PlanitService covers that trade here yet, the request stays open. A named shop you already know still works on Standard."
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
              the address. Request Estimates when you need new bids.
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
