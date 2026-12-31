import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { AuthSlot, PageFooter, PublicHeader } from "@/components/site-chrome";
import { PaidLanding } from "@/components/paid-landing";
import { AddressLookup, TeaseCard } from "@/components/address-lookup";
import { TradeCarousel } from "@/components/trade-carousel";
import { Button } from "@/components/ui/button";
import { justSignedOut } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useAudience } from "@/lib/housefile/use-audience";
import {
  PROPERTY_MONTHLY,
  SEAT_ANNUAL,
  SEAT_MONTHLY,
  SHOP_ANNUAL,
  SHOP_MONTHLY,
  dollars,
} from "@/lib/housefile/pricing";
import type { AddressTease } from "@/lib/housefile/types";
import {
  calendar as calendarImg,
  phone as phoneImg,
  quote as quoteImg,
  record as recordImg,
  workOrder as workOrderImg,
} from "@/lib/contractor-refresh-images";
import { pageHead } from "@/lib/seo";
import { trackCta } from "@/lib/track-cta";

export const Route = createFileRoute("/shop")({
  head: () =>
    pageHead({
      title: "For contractors",
      description:
        "The address is the file. Quote from the last job, confirm by phone, and send the work order to your crew. $" +
        SHOP_MONTHLY +
        " a month per category you offer.",
      path: "/shop",
    }),
  component: ShopFrame,
});

function ShopFrame() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (pathname !== "/shop") return <Outlet />;
  return <HomePage />;
}

function OpenShopButton({
  className = "",
  cta = "shop_open",
}: {
  className?: string;
  cta?: string;
}) {
  return (
    <Button
      asChild
      size="lg"
      className={"min-h-12 bg-go px-6 text-base text-go-foreground hover:opacity-90 " + className}
    >
      <Link to="/shop/open" search={{ intent: "up" }} onClick={() => trackCta(cta)}>
        Open a Shop
      </Link>
    </Button>
  );
}

function HomePage() {
  const [tease, setTease] = useState<AddressTease | null>(null);
  return (
    <div className="min-h-screen bg-background text-foreground">
      {justSignedOut() ? null : <PaidLanding prefer="contractor" />}
      <PublicHeader path="contractor">
        <AuthSlot />
      </PublicHeader>

      <main>
        <section className="relative isolate overflow-hidden bg-ink text-white">
          <div
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(50,215,75,0.18),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(255,255,255,0.08),transparent_50%)]"
          />
          <div className="relative mx-auto grid max-w-6xl gap-10 px-5 pb-14 pt-10 md:grid-cols-[1fr_1.05fr] md:items-center md:gap-12 md:pb-20 md:pt-16">
            <div className="space-y-6">
              <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm font-medium tracking-wide text-white">
                <span className="size-2 rounded-full bg-go" aria-hidden />
                For contractors
              </p>
              <h1 className="font-display text-4xl font-semibold leading-[1.05] tracking-tight text-balance sm:text-5xl lg:text-6xl">
                The address is the file.
              </h1>
              <p className="max-w-xl text-lg leading-relaxed text-pretty text-white/85">
                Look up the house, see the last job on its Property Record, and quote the next visit
                from what is already written down. Then confirm by phone, schedule the work order,
                and send it to your crew.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <OpenShopButton cta="shop_hero_open" />
                <a
                  href="#pricing"
                  className="inline-flex min-h-12 items-center justify-center rounded-md border border-white/35 px-6 text-base font-medium text-white hover:bg-white/10"
                >
                  See pricing
                </a>
              </div>
              <p className="text-sm text-white/75">
                ${dollars(SHOP_MONTHLY)}/month per work category, owner seat included.{" "}
                <Link
                  to="/login"
                  search={{ role: "contractor", next: "/app" }}
                  className="whitespace-nowrap font-medium text-white underline underline-offset-4 hover:text-go"
                >
                  Already have a shop? Sign in
                </Link>
              </p>
              <SignedInOpenShop />
            </div>
            <figure className="relative">
              <Screen
                src={recordImg}
                alt="Sample Property Record for 100 Sample Ave showing quotes at the house and the job history"
                priority
              />
              <figcaption className="mt-3 text-center text-xs text-white/70">
                The Property Record in PlanitService. Sample data.
              </figcaption>
            </figure>
          </div>
        </section>

        <section id="how-it-works" className="border-b border-border">
          <div className="mx-auto max-w-6xl px-5 py-16 md:py-20">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-semibold tracking-wide text-secondary uppercase">
                How it works
              </p>
              <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-balance md:text-4xl">
                From the address to the crew in four steps.
              </h2>
            </div>
            <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Step
                n={1}
                title="Look up the address"
                body="Start a Quote with the street address. If the house already has a file, its details come with it."
              />
              <Step
                n={2}
                title="Quote from the last job"
                body="The Property Record keeps earlier quotes, job history, materials, and measurements, so you price the next visit from what was done before."
              />
              <Step
                n={3}
                title="Confirm and create the work order"
                body="The customer accepts online, or you record a phone confirmation with Confirm & Create Work Order."
              />
              <Step
                n={4}
                title="Schedule it and send it to the crew"
                body="Set the worker, start date, and start time. The job shows on your calendar, and the worker gets the work order by email."
              />
            </ol>
          </div>
        </section>

        <section id="features" className="bg-card/40">
          <div className="mx-auto max-w-6xl space-y-16 px-5 py-16 md:space-y-24 md:py-20">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-semibold tracking-wide text-secondary uppercase">
                Built for the shop
              </p>
              <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-balance md:text-4xl">
                Quote, confirm, schedule, and keep the record.
              </h2>
            </div>

            <Feature
              kicker="Property Record"
              title="Own the record of every house you work on."
              body="Each address keeps its quotes, completed jobs, photos, materials, and warranties. When the homeowner calls back, you open the file instead of starting over."
              points={[
                "Quotes at this house, with their status",
                "Job history in the order the work was done",
                "Materials and measurements agreed when the work was sold",
              ]}
              src={recordImg}
              alt="Sample Property Record with quotes at the house and job history"
            />
            <Feature
              reverse
              kicker="Quote from the last job"
              title="Start the next quote from the same address."
              body="Start a Quote walks through the address, the job, and the quote. Saved clients fill in as you type, and pre-saved templates and your Materials price book fill in the lines."
              points={[
                "Address, job, then quote",
                "Pre-saved templates by work category",
                "Line items from your Materials price book",
              ]}
              src={quoteImg}
              alt="Sample Start a Quote screen for 100 Sample Ave with the address, job, and quote steps"
            />
            <Feature
              kicker="Phone confirmation"
              title="They said yes on the phone? Record it."
              body="Accept by phone records that the client accepted verbally, marks the estimate accepted, creates the work order, and logs who recorded it."
              points={[
                "Confirm & Create Work Order in one click",
                "Optional note of who confirmed",
                "Open customer notes stay on the work order to settle as the job goes",
              ]}
              src={phoneImg}
              alt="Sample estimate with the Accept by phone panel open and the Confirm and Create Work Order button"
            />
            <Feature
              reverse
              kicker="Work orders and calendar"
              title="Set the start date and time. See it on the calendar."
              body="Pick the worker and the start date and time. The end fills in one hour later, and you can change it to the actual time when the job is done. Dated work orders show on the shop calendar with their time and worker."
              points={[
                "Worker, start date, start time, and end time",
                "Month calendar of scheduled work",
                "The assigned worker gets one email with the job details",
              ]}
              src={workOrderImg}
              alt="Sample work order WO-0001 with worker, start date, start time, and end time"
            />
            <div className="mx-auto max-w-4xl">
              <Screen
                src={calendarImg}
                alt="Sample shop calendar for January 2027 with two scheduled work orders"
              />
              <p className="mt-3 text-center text-xs text-muted-foreground">
                The shop calendar. Sample data.
              </p>
            </div>
          </div>
        </section>

        <section id="lookup" className="border-y border-border">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-14 md:grid-cols-[1fr_1fr] md:items-center">
            <div className="space-y-3">
              <p className="text-sm font-semibold tracking-wide text-secondary uppercase">
                Look up a house
              </p>
              <h2 className="font-display text-3xl font-semibold tracking-tight text-balance">
                See what is already on file for an address.
              </h2>
              <p className="leading-relaxed text-muted-foreground">
                Enter a street address to check the Property Record before you quote.
              </p>
            </div>
            <div>
              <div className="rounded-xl bg-card p-2 shadow-[var(--shadow-border)]">
                <AddressLookup
                  onTease={(next) => {
                    trackCta("shop_lookup");
                    setTease(next);
                  }}
                />
              </div>
              {tease && (
                <div className="mt-4">
                  <TeaseCard tease={tease} />
                </div>
              )}
            </div>
          </div>
        </section>

        <TradeCarousel />

        <section id="pricing" className="border-t border-border bg-card/40">
          <div className="mx-auto max-w-6xl px-5 py-16 md:py-20">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-semibold tracking-wide text-secondary uppercase">
                Pricing
              </p>
              <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-balance md:text-4xl">
                Pay for the work you offer.
              </h2>
              <p className="mt-3 leading-relaxed text-muted-foreground">
                One price per work category. The owner seat is included.
              </p>
            </div>
            <div className="mt-10 grid gap-6 md:grid-cols-[1.1fr_0.9fr]">
              <div className="rounded-2xl bg-secondary p-6 text-white shadow-[var(--shadow-border)] sm:p-8">
                <p className="text-sm tracking-wide text-white/75 uppercase">The shop</p>
                <p className="mt-3 font-display text-5xl font-semibold tracking-tight sm:text-6xl">
                  ${dollars(SHOP_MONTHLY)}
                  <span className="ml-2 font-sans text-lg font-normal text-white/80">
                    / category / month
                  </span>
                </p>
                <p className="mt-2 text-white/80">
                  or ${dollars(SHOP_ANNUAL)} a year per category.
                </p>
                <ul className="mt-6 grid gap-2 text-sm sm:grid-cols-2">
                  {[
                    "Owner seat included",
                    "Extra seats $" +
                      dollars(SEAT_MONTHLY) +
                      "/month or $" +
                      dollars(SEAT_ANNUAL) +
                      "/year",
                    "You pick the categories you offer",
                    "Unlimited quotes and Property Records",
                    "Request Estimates match the work you offer",
                    "Quote onto the file and stay the known shop",
                  ].map((t) => (
                    <li key={t} className="flex gap-2">
                      <span aria-hidden className="mt-0.5 text-go">
                        ✓
                      </span>
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-8">
                  <OpenShopButton className="w-full sm:w-auto" cta="shop_pricing_open" />
                </div>
                <p className="mt-4 text-xs text-white/70">
                  The Property Record you open is the homeowner's. They keep it for $
                  {dollars(PROPERTY_MONTHLY)} a month.
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
                <p className="text-sm font-semibold tracking-wide text-secondary uppercase">
                  How it compares
                </p>
                <h3 className="mt-2 font-display text-2xl font-semibold tracking-tight">
                  Simple pricing, by category.
                </h3>
                <dl className="mt-6 space-y-5 text-sm">
                  <div>
                    <dt className="font-semibold">PlanitService</dt>
                    <dd className="mt-1 leading-relaxed text-muted-foreground">
                      ${dollars(SHOP_MONTHLY)} a month or ${dollars(SHOP_ANNUAL)} a year for each
                      work category you offer. The owner seat is included. Extra seats are $
                      {dollars(SEAT_MONTHLY)} a month or ${dollars(SEAT_ANNUAL)} a year.
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Typical field-service CRMs</dt>
                    <dd className="mt-1 leading-relaxed text-muted-foreground">
                      Usually priced by plan or by user, with features bundled into tiers. Check
                      each provider's current pricing page for their rates.
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">What you get here</dt>
                    <dd className="mt-1 leading-relaxed text-muted-foreground">
                      The Property Record for each address, quotes from the last job, phone
                      confirmation, work orders, and the calendar, priced only for the trades you
                      actually sell.
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </section>

        <section className="bg-ink text-white">
          <div className="mx-auto flex max-w-3xl flex-col items-center gap-5 px-5 py-16 text-center">
            <h2 className="font-display text-3xl font-semibold tracking-tight text-balance md:text-4xl">
              Ready when the phone rings.
            </h2>
            <p className="max-w-xl leading-relaxed text-white/80">
              Open a shop, look up the house, and quote onto the file.
            </p>
            <OpenShopButton cta="shop_footer_open" />
            <Link
              to="/login"
              search={{ role: "contractor", next: "/app" }}
              className="text-sm text-white/80 underline underline-offset-4 hover:text-go"
            >
              Already have a shop? Sign in
            </Link>
          </div>
        </section>
      </main>

      <PageFooter shop />
    </div>
  );
}

function Screen({ src, alt, priority = false }: { src: string; alt: string; priority?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-2xl ring-1 ring-black/5">
      <img
        src={src}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        className="block h-auto w-full"
      />
    </div>
  );
}

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <li className="rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-border)]">
      <span className="inline-flex size-9 items-center justify-center rounded-full bg-secondary font-semibold text-white">
        {n}
      </span>
      <h3 className="mt-4 font-display text-xl font-semibold tracking-tight">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
    </li>
  );
}

function Feature({
  kicker,
  title,
  body,
  points,
  src,
  alt,
  reverse = false,
}: {
  kicker: string;
  title: string;
  body: string;
  points: string[];
  src: string;
  alt: string;
  reverse?: boolean;
}) {
  return (
    <article className="grid gap-8 md:grid-cols-2 md:items-center md:gap-12">
      <div className={reverse ? "md:order-2" : ""}>
        <p className="text-sm font-semibold tracking-wide text-secondary uppercase">{kicker}</p>
        <h3 className="mt-2 font-display text-2xl font-semibold tracking-tight text-balance md:text-3xl">
          {title}
        </h3>
        <p className="mt-3 leading-relaxed text-muted-foreground">{body}</p>
        <ul className="mt-5 space-y-2 text-sm">
          {points.map((t) => (
            <li key={t} className="flex gap-2">
              <span aria-hidden className="mt-0.5 font-semibold text-secondary">
                ✓
              </span>
              <span>{t}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className={reverse ? "md:order-1" : ""}>
        <Screen src={src} alt={alt} />
        <p className="mt-2 text-center text-xs text-muted-foreground">Sample data.</p>
      </div>
    </article>
  );
}

function SignedInOpenShop() {
  const { user } = useCurrentUserState();
  const { audience } = useAudience();
  if (!user) return null;
  if (audience.hats.contractor) return null;
  if (audience.hats.manager || audience.hats.homeowner) return null;
  return (
    <div className="rounded-xl bg-card p-4 text-foreground shadow-[var(--shadow-border)]">
      <p className="font-medium">Open a Shop on this login</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Pay for the shop, then quote from the Property Record. Card details stay on Stripe.
      </p>
      <Button asChild className="mt-3 min-h-11">
        <Link to="/shop/open" search={{ intent: "up" }}>
          Continue to Stripe
        </Link>
      </Button>
    </div>
  );
}
